import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { Download, ImagePlus, Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import { Dialog } from '../Dialog';
import { createId } from '../../core/ids';
import { getAssetUrl, storeAsset } from '../../persistence/assetCache';
import { useProjectStore } from '../../store/projectStore';
import { useStatusStore } from '../../store/projectActions';
import { useAiSettings } from '../../integrations/aiSettings';
import { recipeById } from '../../integrations/recipes';
import { AiError } from '../../integrations/aiClient';
import { edgeMap, generateVisualisation, VISUAL_MODES, type VisualMode, type VisualiseResult } from '../../integrations/visualiseAi';
import type { GenerateProgress } from '../../integrations/productAi';
import { captureImage } from '../../viewport/RenderEngine';
import { DEFAULT_POST } from '../../store/renderStore';
import { useUiStore } from '../../store/uiStore';

/**
 * AI-fotorealistische visualisatie (fase 8.3B). Werkt altijd vanuit een render van het project.
 * Voor/na-weergave; beide beelden worden bewaard; het AI-beeld is altijd gelabeld als
 * "AI-bewerkt". Het 3D-project wordt nooit aangepast.
 */

export interface VisualiseSource {
  blob: Blob;
  name: string;
  width: number;
  height: number;
  cameraId: string | null;
  renderId: string | null;
  engine?: 'raster' | 'pathtrace';
}

export const useVisualiseStore = create<{ source: VisualiseSource | null; open: (s: VisualiseSource) => void; close: () => void }>((set) => ({
  source: null,
  open: (source) => set({ source }),
  close: () => set({ source: null }),
}));

export function VisualiseDialog() {
  const source = useVisualiseStore((s) => s.source);
  return source ? <Panel source={source} /> : null;
}

function BeforeAfter({ before, after }: { before: string; after: string }) {
  const [pos, setPos] = useState(50);
  return (
    <div className="before-after" data-testid="before-after">
      <img src={before} alt="Render (origineel)" />
      <div className="ba-after" style={{ clipPath: `inset(0 0 0 ${pos}%)` }}>
        <img src={after} alt="AI-bewerkt" />
      </div>
      <div className="ba-line" style={{ left: `${pos}%` }} />
      <span className="ba-tag left">Render</span>
      <span className="ba-tag right ai">AI-bewerkt</span>
      <input type="range" min={0} max={100} value={pos} onChange={(e) => setPos(Number(e.target.value))} aria-label="Voor en na vergelijken" />
    </div>
  );
}

function Panel({ source }: { source: VisualiseSource }) {
  const close = () => !busy && useVisualiseStore.getState().close();
  const recipeId = useAiSettings((s) => s.visualise.recipeId);
  const recipe = recipeById(recipeId);
  const uses = recipe?.uses ?? [];
  const [mode, setMode] = useState<VisualMode>('strikt');
  const [extra, setExtra] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<GenerateProgress | null>(null);
  const [error, setError] = useState('');
  const [result, setResult] = useState<VisualiseResult | null>(null);
  const [savedIds, setSavedIds] = useState<{ source: string | null; ai: string | null }>({ source: source.renderId, ai: null });
  const [refIds, setRefIds] = useState<string[]>([]);
  const abort = useRef<AbortController | null>(null);
  const beforeUrl = useMemo(() => URL.createObjectURL(source.blob), [source.blob]);
  const afterUrl = useMemo(() => (result ? URL.createObjectURL(result.blob) : null), [result]);
  const project = useProjectStore((s) => s.project);

  // Referenties: productfoto's en materiaaltexturen uit het project.
  const refOptions = useMemo(() => {
    const out: { id: string; label: string }[] = [];
    for (const p of project.products) if (p.photos[0]) out.push({ id: p.photos[0].assetId, label: p.name });
    for (const m of project.materials) if (m.texture) out.push({ id: m.texture.assetId, label: m.name });
    return out.slice(0, 24);
  }, [project.products, project.materials]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!uses.includes('refs')) return;
    void Promise.all(refOptions.map(async (o) => [o.id, await getAssetUrl(o.id)] as const)).then((r) => setThumbs(Object.fromEntries(r.filter((x) => x[1]) as [string, string][])));
  }, [refOptions, uses]);

  const run = async () => {
    setBusy(true);
    setError('');
    const ctl = new AbortController();
    abort.current = ctl;
    try {
      let depth: Blob | null = null;
      let edges: Blob | null = null;
      if (uses.includes('depth')) {
        setProgress({ phase: 'voorbereiden', progress: null, seconds: 0, message: 'Dieptekaart maken…' });
        const canvas = await captureImage({ cameraId: source.cameraId, width: source.width, height: source.height, samples: 1, format: 'png', post: { ...DEFAULT_POST, toneMapping: 'none', sharpness: 0, contrast: 0, exposure: 1, whiteBalance: 6500, bloom: 0 }, softShadows: false, ao: false, dof: { enabled: false, focusDistance: 3, fStop: 4 }, preview: true, pass: 'depth' });
        if (canvas) depth = await new Promise<Blob | null>((r) => canvas.toBlob((b) => r(b), 'image/png'));
      }
      if (uses.includes('edges')) edges = await edgeMap(source.blob);
      const refs: Blob[] = [];
      for (const id of refIds) {
        const url = await getAssetUrl(id);
        if (url) refs.push(await (await fetch(url)).blob());
      }
      const r = await generateVisualisation({ render: source.blob, depth, edges, refs }, { mode, extra, seed: Math.floor(Math.random() * 1e6) }, setProgress, ctl.signal);
      setResult(r);
      setSavedIds((s) => ({ ...s, ai: null }));
    } catch (e) {
      if (!(e instanceof AiError && (e.status === 499 || e.status === 0))) setError(e instanceof Error ? e.message : 'Visualiseren mislukt.');
    } finally {
      setBusy(false);
      setProgress(null);
      abort.current = null;
    }
  };

  const save = async () => {
    if (!result) return;
    const store = useProjectStore.getState();
    const pj = store.project;
    const now = new Date().toISOString();
    let sourceId = savedIds.source;
    if (!sourceId) {
      // Origineel eerst bewaren: het AI-beeld verwijst er altijd naar.
      const assetId = createId('asset');
      const fname = `${source.name} ${source.width}x${source.height}.png`;
      await storeAsset({ id: assetId, projectId: pj.id, kind: 'image', mimeType: source.blob.type || 'image/png', name: fname, blob: source.blob, createdAt: now });
      sourceId = createId('render');
      store.addRender({ id: sourceId, name: source.name, variantId: pj.activeVariantId, cameraId: source.cameraId, assetId, width: source.width, height: source.height, createdAt: now, engine: source.engine }, { id: assetId, kind: 'image', name: fname, mimeType: source.blob.type || 'image/png', bytes: source.blob.size });
    }
    const bmp = await createImageBitmap(result.blob);
    const assetId = createId('asset');
    const modeLabel = VISUAL_MODES.find((m) => m.id === mode)?.label ?? mode;
    const fname = `${source.name} AI-bewerkt ${bmp.width}x${bmp.height}.${result.blob.type.includes('jpeg') ? 'jpg' : 'png'}`;
    await storeAsset({ id: assetId, projectId: pj.id, kind: 'image', mimeType: result.blob.type, name: fname, blob: result.blob, createdAt: now });
    const aiId = createId('render');
    store.addRender(
      { id: aiId, name: `${source.name} · AI-bewerkt (${modeLabel})`, variantId: pj.activeVariantId, cameraId: source.cameraId, assetId, width: bmp.width, height: bmp.height, createdAt: now, ai: { provider: result.recipe.provider, model: result.recipe.model, mode, prompt: result.prompt, sourceRenderId: sourceId } },
      { id: assetId, kind: 'image', name: fname, mimeType: result.blob.type, bytes: result.blob.size },
    );
    setSavedIds({ source: sourceId, ai: aiId });
    useStatusStore.getState().setMessage('Render en AI-beeld staan in het project (renders). Het 3D-ontwerp is niet veranderd.');
  };

  const download = () => {
    if (!afterUrl || !result) return;
    const a = document.createElement('a');
    a.href = afterUrl;
    a.download = `${source.name} AI-bewerkt.${result.blob.type.includes('jpeg') ? 'jpg' : 'png'}`;
    a.click();
  };

  return (
    <Dialog
      title="Fotorealistisch maken met AI"
      onClose={close}
      wide
      footer={
        <>
          {busy ? (
            <>
              <Loader2 size={14} className="spin" />
              <span className="muted">
                {progress?.message ?? 'Bezig…'}
                {progress?.seconds ? ` · ${Math.round(progress.seconds)} s` : ''}
              </span>
              <span className="spacer" />
              <button type="button" className="btn" onClick={() => abort.current?.abort()}>
                <X size={13} /> Annuleren
              </button>
            </>
          ) : (
            <>
              <span className="muted small">{recipe ? `${recipe.label}` : 'Geen dienst gekozen'}</span>
              <span className="spacer" />
              {!recipe && (
                <button type="button" className="btn" onClick={() => useUiStore.getState().setDialog('ai')}>
                  AI-instellingen
                </button>
              )}
              <button type="button" className="btn primary" disabled={!recipe} onClick={() => void run()} data-testid="visualise-run">
                {result ? <RefreshCw size={13} /> : <Sparkles size={13} />} {result ? 'Opnieuw genereren' : 'Genereren'}
              </button>
            </>
          )}
        </>
      }
    >
      <div className="render-dialog">
        <div className="render-settings">
          <p className="small">Uitgangspunt: <strong>{source.name}</strong> ({source.width} × {source.height}{source.engine === 'pathtrace' ? ', path tracing' : ''}). Het 3D-project verandert niet.</p>
          <fieldset className="radio-list">
            <legend>Sfeer</legend>
            {VISUAL_MODES.map((m) => (
              <label key={m.id} className="check block">
                <input type="radio" name="vmode" checked={mode === m.id} onChange={() => setMode(m.id)} /> <strong>{m.label}</strong>
                <span className="muted small"> {m.note}</span>
              </label>
            ))}
          </fieldset>
          <div className="field-row">
            <label>Extra wens</label>
            <input value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="optioneel, bijv. iets zachter licht" aria-label="Extra wens" maxLength={400} />
          </div>
          {uses.includes('refs') && refOptions.length > 0 && (
            <>
              <p className="small">Referenties (max. 3): echte productfoto's en materiaalstalen uit dit project.</p>
              <div className="wiz-thumbs">
                {refOptions.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className={`thumb-pick${refIds.includes(o.id) ? ' on' : ''}`}
                    aria-pressed={refIds.includes(o.id)}
                    aria-label={o.label}
                    onClick={() => setRefIds((r) => (r.includes(o.id) ? r.filter((x) => x !== o.id) : r.length < 3 ? [...r, o.id] : r))}
                  >
                    {thumbs[o.id] && <img src={thumbs[o.id]} alt="" />}
                  </button>
                ))}
              </div>
            </>
          )}
          {uses.includes('depth') && <p className="muted small">Dit model krijgt een dieptekaart van dezelfde camera (zonder kleuren). Materialen en kleuren volgen dan de beschrijving: minder ontwerpbehoud.</p>}
          {uses.includes('edges') && <p className="muted small">Dit model krijgt een randenkaart van de render (lokaal gemaakt).</p>}
          {error && <p className="warn-note small">{error}</p>}
          <p className="muted small honest">Een AI-beeld is een interpretatie, geen berekening. Controleer altijd of vorm, patroon en kleuren nog kloppen met het ontwerp; het beeld wordt altijd als “AI-bewerkt” bewaard en getoond.</p>
        </div>
        <div className="render-result">
          {afterUrl ? (
            <>
              <BeforeAfter before={beforeUrl} after={afterUrl} />
              <div className="mb-row">
                <button type="button" className="btn primary" onClick={() => void save()} disabled={!!savedIds.ai} data-testid="visualise-save">
                  <ImagePlus size={13} /> {savedIds.ai ? 'Beide opgeslagen in project' : 'Render en AI-beeld opslaan in project'}
                </button>
                <button type="button" className="btn" onClick={download}>
                  <Download size={13} /> AI-beeld downloaden
                </button>
              </div>
              {result && result.dropped.length > 0 && <p className="muted small">Niet meegestuurd (onbekend bij dit model): {result.dropped.join(', ')}.</p>}
            </>
          ) : (
            <figure className="wiz-img">
              <img src={beforeUrl} alt="Render" />
              <figcaption>Render (origineel)</figcaption>
            </figure>
          )}
        </div>
      </div>
    </Dialog>
  );
}
