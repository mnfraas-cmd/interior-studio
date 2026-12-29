import { useState } from 'react';
import { ChevronDown, ChevronRight, Download, Image as ImageIcon, ImagePlus, Sparkles, X } from 'lucide-react';
import { useVisualiseStore } from '../ai/VisualiseDialog';
import { createId } from '../../core/ids';
import { storeAsset } from '../../persistence/assetCache';
import { CAMERA_ASPECTS, autoWhiteBalance } from '../../model/lighting';
import { daylightFactor } from '../../core/daylight';
import { sunPosition } from '../../core/sun';
import { safeFileName } from '../../persistence/fileExport';
import { useProjectStore } from '../../store/projectStore';
import { DEFAULT_POST, useRenderStore, type PostSettings, type RenderJob, type ToneMap } from '../../store/renderStore';
import { useUiStore } from '../../store/uiStore';
import { PERF_SETTINGS, useVisualStore } from '../../store/visualStore';
import { Dialog } from '../Dialog';

type Orientation = 'landscape' | 'square' | 'portrait';
const SIZES: Record<Orientation, { label: string; sizes: [number, number][] }> = {
  landscape: { label: 'Liggend 16:9', sizes: [[1280, 720], [1920, 1080], [2560, 1440], [3840, 2160]] },
  square: { label: 'Vierkant', sizes: [[1080, 1080], [2048, 2048], [3000, 3000]] },
  portrait: { label: 'Staand 4:5', sizes: [[1080, 1350], [1600, 2000], [2400, 3000]] },
};
const QUALITIES = [
  { id: 'concept', label: 'Concept', samples: 16, traced: 64 },
  { id: 'hoog', label: 'Hoog', samples: 64, traced: 160 },
  { id: 'max', label: 'Maximaal', samples: 256, traced: 600 },
] as const;

export function RenderDialog() {
  const open = useUiStore((s) => s.dialog === 'render');
  return open ? <Panel /> : null;
}

function Panel() {
  const close = () => useUiStore.getState().setDialog(null);
  const cameras = useProjectStore((s) => s.project.cameras);
  const projectName = useProjectStore((s) => s.project.name);
  const activeCam = useVisualStore((s) => (s.navigation === 'camera' ? s.activeCameraId : null));
  const perf = PERF_SETTINGS[useVisualStore((s) => s.perf)];
  const { status, progress, message, result } = useRenderStore();
  const [cameraId, setCameraId] = useState<string | null>(activeCam);
  const camera = cameras.find((c) => c.id === cameraId);
  const camAspect = CAMERA_ASPECTS.find((a) => a.id === camera?.aspect)?.ratio ?? null;
  const [orientation, setOrientation] = useState<Orientation>(camAspect && camAspect < 1 ? 'portrait' : camAspect === 1 ? 'square' : 'landscape');
  const [sizeIndex, setSizeIndex] = useState(1);
  const [quality, setQuality] = useState<(typeof QUALITIES)[number]['id']>('hoog');
  const [format, setFormat] = useState<'png' | 'jpg'>('png');
  const [softShadows, setSoftShadows] = useState(true);
  const [ao, setAo] = useState(perf.ao);
  const [dof, setDof] = useState({ enabled: false, focusDistance: 3, fStop: 4 });
  const [post, setPost] = useState<PostSettings>({ ...DEFAULT_POST, exposure: useVisualStore.getState().exposure });
  const [advanced, setAdvanced] = useState(false);
  // Fase 8C: methode.
  const [engine, setEngine] = useState<'raster' | 'pathtrace'>('raster');
  const [bounces, setBounces] = useState(5);
  const [denoise, setDenoise] = useState(true);
  const [hdri, setHdri] = useState<{ url: string; name: string } | null>(null);
  const [envIntensity, setEnvIntensity] = useState(1);
  const [autoWb, setAutoWb] = useState(true);
  const lights = useProjectStore((s) => s.project.lights);
  const sun = useProjectStore((s) => s.project.sun);
  const day = sun.enabled ? daylightFactor(sunPosition(sun.date, sun.time, sun.latitude, sun.longitude)) : 0;
  const wbAuto = autoWhiteBalance(lights, day);
  const sizes = SIZES[orientation].sizes;
  const [w, h] = sizes[Math.min(sizeIndex, sizes.length - 1)];
  const q = QUALITIES.find((x) => x.id === quality)!;
  const samples = engine === 'pathtrace' ? q.traced : q.samples;
  const rendering = status === 'rendering';
  const big = w * h > 6e6;

  const start = (preview: boolean) => {
    const job: RenderJob = {
      cameraId,
      width: preview ? Math.round((w / Math.max(w, h)) * 640) : w,
      height: preview ? Math.round((h / Math.max(w, h)) * 640) : h,
      samples: preview ? (engine === 'pathtrace' ? 16 : 8) : samples,
      format,
      post: { ...post, whiteBalance: autoWb ? wbAuto : post.whiteBalance },
      softShadows,
      ao,
      dof,
      preview,
      engine,
      ...(engine === 'pathtrace' ? { ao: false, softShadows: false, bounces, denoise, hdri, environmentIntensity: envIntensity } : {}),
    };
    if (cameraId) useVisualStore.getState().setNavigation('camera', cameraId);
    useRenderStore.getState().start(job);
  };

  const [savedId, setSavedId] = useState<string | null>(null);
  const variantName = useProjectStore((s) => s.project.variants.find((v) => v.id === s.project.activeVariantId)?.name ?? '');
  const saveToProject = async () => {
    if (!result) return;
    const project = useProjectStore.getState().project;
    const assetId = createId('asset');
    const fname = `${camera?.name ?? 'Render'} ${result.width}x${result.height}.${result.format}`;
    await storeAsset({ id: assetId, projectId: project.id, kind: 'image', mimeType: result.blob.type, name: fname, blob: result.blob, createdAt: new Date().toISOString() });
    useProjectStore.getState().addRender(
      { id: createId('render'), name: `${camera?.name ?? 'Huidige weergave'} · ${variantName}${result.engine === 'pathtrace' ? ' · path tracing' : ''}`, variantId: project.activeVariantId, cameraId: cameraId, assetId, width: result.width, height: result.height, createdAt: new Date().toISOString(), engine: result.engine },
      { id: assetId, kind: 'image', name: fname, mimeType: result.blob.type, bytes: result.blob.size },
    );
    setSavedId(result.url);
  };

  const download = () => {
    if (!result) return;
    const a = document.createElement('a');
    a.href = result.url;
    a.download = `${safeFileName(projectName)} ${camera?.name ?? 'render'} ${result.width}x${result.height}.${result.format}`;
    a.click();
  };

  return (
    <Dialog
      title="Renderen"
      onClose={() => !rendering && close()}
      wide
      footer={
        <>
          {rendering ? (
            <>
              <div className="render-progress" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
                <span style={{ width: `${progress * 100}%` }} />
              </div>
              <span className="muted">{message}</span>
              <span className="spacer" />
              <button type="button" className="btn" onClick={() => useRenderStore.getState().cancel()}>
                <X size={13} /> Annuleren
              </button>
            </>
          ) : (
            <>
              <span className="muted">{status === 'error' || status === 'cancelled' ? message : `${w} × ${h} px · ${samples} samples`}</span>
              <span className="spacer" />
              <button type="button" className="btn" onClick={() => start(true)}>
                Snel voorbeeld
              </button>
              <button type="button" className="btn primary" onClick={() => start(false)}>
                <ImageIcon size={13} /> Renderen
              </button>
            </>
          )}
        </>
      }
    >
      <div className="render-dialog">
        <div className="render-settings">
          <div className="field-row">
            <label>Camera</label>
            <select value={cameraId ?? ''} onChange={(e) => setCameraId(e.target.value || null)} aria-label="Camera" disabled={rendering}>
              <option value="">Huidige 3D-weergave</option>
              {cameras.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div className="field-row">
            <label>Methode</label>
            <div className="seg" role="group" aria-label="Rendermethode">
              <button type="button" className={engine === 'raster' ? 'on' : ''} onClick={() => setEngine('raster')} disabled={rendering}>
                Snel (raster)
              </button>
              <button type="button" className={engine === 'pathtrace' ? 'on' : ''} onClick={() => setEngine('pathtrace')} disabled={rendering} data-testid="engine-pathtrace">
                Fysiek (path tracing)
              </button>
            </div>
          </div>
          {engine === 'pathtrace' && (
            <div className="render-advanced">
              <div className="field-row">
                <label>Lichtbounces</label>
                <select value={bounces} onChange={(e) => setBounces(Number(e.target.value))} aria-label="Aantal lichtbounces" disabled={rendering}>
                  <option value={3}>3 (sneller)</option>
                  <option value={5}>5 (aanbevolen)</option>
                  <option value={8}>8 (veel glas en spiegels)</option>
                </select>
              </div>
              <label className="check">
                <input type="checkbox" checked={denoise} onChange={(e) => setDenoise(e.target.checked)} disabled={rendering} /> Ruisonderdrukking
              </label>
              <div className="field-row">
                <label>Hemel (HDRI)</label>
                <label className="btn small">
                  {hdri ? hdri.name : 'Neutrale hemel · eigen .hdr kiezen'}
                  <input
                    type="file"
                    accept=".hdr"
                    hidden
                    aria-label="HDRI-bestand kiezen"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) setHdri({ url: URL.createObjectURL(f), name: f.name });
                    }}
                  />
                </label>
                {hdri && (
                  <button type="button" className="btn small" onClick={() => setHdri(null)}>
                    Neutrale hemel
                  </button>
                )}
              </div>
              <PostSlider label="Hemelsterkte" min={0} max={3} step={0.1} value={envIntensity} onChange={setEnvIntensity} />
              <p className="muted small">Path tracing rekent indirect licht, zachte schaduwen, reflecties, glas en fluweel fysiek door. Het duurt langer; de Mac blijft bruikbaar en je kunt altijd annuleren. Een gratis HDRI vind je bijvoorbeeld op Poly Haven.</p>
            </div>
          )}
          <div className="field-row">
            <label>Beeld</label>
            <div className="seg">
              {(Object.keys(SIZES) as Orientation[]).map((o) => (
                <button key={o} type="button" className={orientation === o ? 'on' : ''} onClick={() => setOrientation(o)} disabled={rendering}>
                  {SIZES[o].label}
                </button>
              ))}
            </div>
          </div>
          {camAspect && Math.abs(camAspect - w / h) > 0.02 && <p className="muted small">Let op: de camera heeft een andere beeldverhouding ({camera?.aspect}). Het beeld volgt de hier gekozen verhouding.</p>}
          <div className="field-row">
            <label>Resolutie</label>
            <select value={Math.min(sizeIndex, sizes.length - 1)} onChange={(e) => setSizeIndex(Number(e.target.value))} aria-label="Resolutie" disabled={rendering}>
              {sizes.map(([sw, sh], i) => (
                <option key={`${sw}x${sh}`} value={i}>{sw} × {sh}</option>
              ))}
            </select>
          </div>
          {big && <p className="warn-note small">Groot beeld: dit vraagt veel GPU-geheugen en tijd. Op een oudere Mac kan een lagere resolutie nodig zijn.</p>}
          <div className="field-row">
            <label>Kwaliteit</label>
            <div className="seg">
              {QUALITIES.map((q) => (
                <button key={q.id} type="button" className={quality === q.id ? 'on' : ''} onClick={() => setQuality(q.id)} disabled={rendering}>
                  {q.label}
                </button>
              ))}
            </div>
          </div>
          <div className="field-row">
            <label>Bestand</label>
            <div className="seg">
              <button type="button" className={format === 'png' ? 'on' : ''} onClick={() => setFormat('png')}>PNG</button>
              <button type="button" className={format === 'jpg' ? 'on' : ''} onClick={() => setFormat('jpg')}>JPG</button>
            </div>
          </div>
          <p className="muted small">Licht: de huidige daglicht- en lampinstellingen van het project (zie Verlichting).</p>
          <button type="button" className="collapse-toggle" onClick={() => setAdvanced(!advanced)} aria-expanded={advanced}>
            {advanced ? <ChevronDown size={13} /> : <ChevronRight size={13} />} Geavanceerd
          </button>
          {advanced && (
            <div className="render-advanced">
              <label className="check">
                <input type="checkbox" checked={softShadows} onChange={(e) => setSoftShadows(e.target.checked)} /> Zachte schaduwranden van de zon
              </label>
              <label className="check">
                <input type="checkbox" checked={ao} onChange={(e) => setAo(e.target.checked)} /> Ambient occlusion
              </label>
              <label className="check">
                <input type="checkbox" checked={dof.enabled} onChange={(e) => setDof({ ...dof, enabled: e.target.checked })} /> Scherptediepte
              </label>
              {dof.enabled && (
                <>
                  <div className="field-row">
                    <label>Scherpstellen</label>
                    <input type="number" min={0.3} max={30} step={0.1} value={dof.focusDistance} onChange={(e) => setDof({ ...dof, focusDistance: Number(e.target.value) || 3 })} aria-label="Scherpstelafstand in meter" />
                    <span className="muted">m</span>
                  </div>
                  <div className="field-row">
                    <label>Diafragma</label>
                    <select value={dof.fStop} onChange={(e) => setDof({ ...dof, fStop: Number(e.target.value) })} aria-label="Diafragma">
                      {[1.4, 2, 2.8, 4, 5.6, 8, 11].map((f) => (
                        <option key={f} value={f}>f/{String(f).replace('.', ',')}</option>
                      ))}
                    </select>
                  </div>
                </>
              )}
              <h4>Nabewerking</h4>
              <PostSlider label="Belichting" min={0.25} max={4} step={0.05} value={post.exposure} onChange={(v) => setPost({ ...post, exposure: v })} />
              <label className="check">
                <input type="checkbox" checked={autoWb} onChange={(e) => setAutoWb(e.target.checked)} /> Automatische witbalans ({wbAuto} K)
              </label>
              {!autoWb && <PostSlider label="Witbalans" min={2700} max={9000} step={100} value={post.whiteBalance} onChange={(v) => setPost({ ...post, whiteBalance: v })} suffix=" K" />}
              <PostSlider label="Contrast" min={-0.5} max={0.5} step={0.05} value={post.contrast} onChange={(v) => setPost({ ...post, contrast: v })} />
              <PostSlider label="Verscherpen" min={0} max={1} step={0.05} value={post.sharpness} onChange={(v) => setPost({ ...post, sharpness: v })} />
              <PostSlider label="Gloed" min={0} max={1} step={0.05} value={post.bloom} onChange={(v) => setPost({ ...post, bloom: v })} />
              <div className="field-row">
                <label>Toonweergave</label>
                <select value={post.toneMapping} onChange={(e) => setPost({ ...post, toneMapping: e.target.value as ToneMap })} aria-label="Toonweergave">
                  <option value="aces">Filmisch (ACES)</option>
                  <option value="neutral">Neutraal (Khronos)</option>
                  <option value="none">Geen</option>
                </select>
              </div>
              <p className="muted small">Witbalans: de kleurtemperatuur die als neutraal wit wordt weergegeven. 6500 K = geen correctie; lager maakt warm licht minder oranje.</p>
            </div>
          )}
          {engine === 'raster' ? (
            <p className="muted small honest">Dit is rasterweergave met benaderingen: licht kaatst niet echt van wand naar wand en reflecties zijn een benadering. Kies “Fysiek (path tracing)” voor een fysiek berekend beeld.</p>
          ) : (
            <p className="muted small honest">Path tracing: licht, schaduw en reflecties worden fysiek berekend uit de 3D-scène. Kleuren en materialen komen uit het project; er wordt niets met AI toegevoegd.</p>
          )}
        </div>
        <div className="render-result">
          {result ? (
            <>
              <img src={result.url} alt="Gerenderd beeld" data-testid="render-result" />
              <div className="render-meta">
                {result.engine === 'pathtrace' ? 'Path tracing · ' : ''}{result.width} × {result.height} px · {result.samples} samples · {result.seconds.toFixed(1).replace('.', ',')} s · {(result.blob.size / 1024 / 1024).toFixed(1).replace('.', ',')} MB
              </div>
              {result.notes?.map((n) => (
                <p key={n} className="muted small">{n}</p>
              ))}
              <div className="mb-row">
                <button type="button" className="btn primary" onClick={download}>
                  <Download size={13} /> Opslaan als {result.format.toUpperCase()}
                </button>
                <button
                  type="button"
                  className="btn"
                  data-testid="open-visualise"
                  onClick={() => {
                    useVisualiseStore.getState().open({ blob: result.blob, name: `${camera?.name ?? 'Huidige weergave'} · ${variantName}`, width: result.width, height: result.height, cameraId, renderId: null, engine: result.engine });
                    close();
                  }}
                >
                  <Sparkles size={13} /> Fotorealistisch maken met AI…
                </button>
                <button type="button" className="btn" onClick={() => void saveToProject()} disabled={savedId === result.url}>
                  <ImagePlus size={13} /> {savedId === result.url ? 'Opgeslagen in project' : 'Opslaan in project'}
                </button>
              </div>
              <p className="muted small">In het project bewaarde renders gebruik je in moodboards, de vergelijkingsmodus en het interieurplan (bij variant “{variantName}”).</p>
            </>
          ) : (
            <div className="render-empty">{rendering ? 'Bezig met renderen…' : 'Nog geen beeld. Kies de instellingen en klik op Renderen.'}</div>
          )}
        </div>
      </div>
    </Dialog>
  );
}

function PostSlider({ label, min, max, step, value, onChange, suffix = '' }: { label: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void; suffix?: string }) {
  return (
    <div className="field-row">
      <label>{label}</label>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} />
      <span className="mono">
        {Number.isInteger(step) ? value : value.toFixed(2).replace('.', ',')}
        {suffix}
      </span>
    </div>
  );
}
