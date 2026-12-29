import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { unzipSync } from 'fflate';
import { AlertTriangle, Box, Camera, Check, CheckCircle2, Cuboid, FileBox, Globe, Image as ImageIcon, Link2, Loader2, MousePointerClick, Sparkles, Square, Upload, Wand2, X } from 'lucide-react';
import { Dialog } from '../Dialog';
import { ModelPreview } from '../product/ModelPreview';
import { useUiStore } from '../../store/uiStore';
import { newProduct, storeLibraryFile, useLibraryStore } from '../../store/libraryStore';
import { useStatusStore } from '../../store/projectActions';
import { fetchExternal } from '../../import/productLink';
import { emptyCandidate, extractFromHtml, extractShopifyProduct, mergeCandidates, type Field, type ProductCandidate, type ProductFields } from '../../import/productSources';
import { listMaterials, loadModelFiles, prepareModel, preparedSize, type InputFile, type LoadedModel } from '../../import/modelImport';
import { normalizeToDims, type Normalization } from '../../core/normalizeModel';
import { removeBackground } from '../../core/cutout';
import { defaultParams } from '../../model/parametric';
import { MODEL_ACCEPT, PRODUCT_CATEGORIES, type FileModel, type ModelSource, type ParametricShapeId, type Product, type ProductCategory } from '../../model/product';
import { emptyFinish } from '../../model/types';
import { useAiSettings } from '../../integrations/aiSettings';
import { recipeById } from '../../integrations/recipes';
import { AiError } from '../../integrations/aiClient';
import { generateModel, recognizeProduct, type GenerateProgress, type GeneratedModel } from '../../integrations/productAi';

/**
 * AI Product Studio (fase 8): een echt product toevoegen via link, foto's, screenshot en/of
 * 3D-bestand. Stappen: bron → controleren → 3D-model → opslaan en plaatsen.
 * Universeel: geen regels per merk of winkel. Niets wordt verzonnen; onzeker = bevestigen.
 */

type Step = 'bron' | 'controleren' | 'model' | 'klaar';
type Photo = { id: string; blob: Blob; name: string; url: string; origin: 'upload' | 'pagina' | 'screenshot'; use: boolean };
type FieldKey = 'name' | 'brand' | 'sku' | 'ean' | 'category' | 'width' | 'depth' | 'height' | 'materials' | 'colors' | 'price' | 'shop';
type ModelChoice = 'origineel' | 'bestand' | 'ai' | 'vereenvoudigd' | 'geen';

const FIELD_LABELS: Record<FieldKey, string> = {
  name: 'Naam',
  brand: 'Merk',
  sku: 'Artikelnummer',
  ean: 'EAN',
  category: 'Categorie',
  width: 'Breedte (cm)',
  depth: 'Diepte (cm)',
  height: 'Hoogte (cm)',
  materials: 'Materiaal',
  colors: 'Kleur',
  price: 'Prijs (€)',
  shop: 'Winkel',
};
const DIM: FieldKey[] = ['width', 'depth', 'height'];

const SHAPE_FOR: Partial<Record<ProductCategory, ParametricShapeId>> = { seating: 'sofa', chairs: 'chair', tables: 'table', storage: 'cabinet', tv: 'cabinet', rugs: 'rug', lighting: 'lamp', beds: 'bed' };

let photoSeq = 0;
const mkPhoto = (blob: Blob, name: string, origin: Photo['origin'], use = true): Photo => ({ id: `ph${(photoSeq += 1)}`, blob, name, url: URL.createObjectURL(blob), origin, use });

async function viaProxy(url: string, kind: 'json' | 'model'): Promise<Blob> {
  const res = await fetch(`${new URL('./__product-proxy', document.baseURI).pathname}?kind=${kind}&url=${encodeURIComponent(url)}`);
  if (!res.ok || !res.headers.get('x-final-url')) throw new Error(res.status === 404 ? 'De lokale proxy is niet beschikbaar.' : (await res.text()).slice(0, 160) || `Status ${res.status}`);
  return res.blob();
}

/** Vooraf ingevulde link (bijvoorbeeld vanuit de Personal Shopper); de studio haalt hem direct op. */
export const useStudioPrefill = create<{ url: string | null; set: (url: string | null) => void }>((set) => ({ url: null, set: (url) => set({ url }) }));

export function ProductStudioDialog() {
  const open = useUiStore((s) => s.dialog === 'product-studio');
  if (!open) return null;
  return <Studio />;
}

function Studio() {
  const [step, setStep] = useState<Step>('bron');
  const [url, setUrl] = useState(() => useStudioPrefill.getState().url ?? '');
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [modelFiles, setModelFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [cand, setCand] = useState<ProductCandidate>(emptyCandidate());
  const [values, setValues] = useState<Record<FieldKey, string>>({ name: '', brand: '', sku: '', ean: '', category: 'seating', width: '', depth: '', height: '', materials: '', colors: '', price: '', shop: '' });
  const [confirmed, setConfirmed] = useState<Set<FieldKey>>(new Set());
  const [saved, setSaved] = useState<Product | null>(null);
  const abort = useRef<AbortController | null>(null);
  const llmReady = useAiSettings((s) => !!s.llm.provider && !!s.llm.model);
  const close = () => {
    abort.current?.abort();
    photos.forEach((p) => URL.revokeObjectURL(p.url));
    useUiStore.getState().setDialog(null);
  };

  const applyCandidate = (c: ProductCandidate) => {
    setCand(c);
    const f = c.fields;
    const cm = (x?: Field<number>) => (x ? String(Math.round(x.value * 1000) / 10).replace('.', ',') : '');
    setValues((v) => ({
      name: f.name?.value ?? v.name,
      brand: f.brand?.value ?? v.brand,
      sku: f.sku?.value ?? v.sku,
      ean: f.ean?.value ?? v.ean,
      category: f.category?.value ?? v.category,
      width: f.width ? cm(f.width) : v.width,
      depth: f.depth ? cm(f.depth) : v.depth,
      height: f.height ? cm(f.height) : v.height,
      materials: f.materials?.value ?? v.materials,
      colors: f.colors?.value ?? v.colors,
      price: f.price ? String(f.price.value).replace('.', ',') : v.price,
      shop: f.shop?.value ?? v.shop,
    }));
    // Velden die letterlijk en eenduidig zijn gepubliceerd, gelden als bevestigd (behalve maten: altijd zelf bevestigen).
    setConfirmed(new Set((Object.keys(f) as FieldKey[]).filter((k) => f[k as keyof ProductFields]?.confidence === 'zeker' && !DIM.includes(k))));
  };

  const fetchData = async () => {
    setError('');
    let c = emptyCandidate(url || undefined);
    const notes: string[] = [];
    if (url.trim()) {
      setBusy('Productpagina ophalen…');
      const page = await fetchExternal(url.trim(), 'text');
      if (page.ok && typeof page.body === 'string') {
        const fromPage = extractFromHtml(page.body, page.finalUrl ?? url.trim());
        let feed: ProductCandidate | null = null;
        if (fromPage.platformFeed) {
          setBusy('Productfeed van de winkel lezen…');
          try {
            feed = extractShopifyProduct(JSON.parse(await (await viaProxy(fromPage.platformFeed.url, 'json')).text()), page.finalUrl ?? url.trim());
          } catch {
            notes.push('De productfeed van de winkel kon niet worden gelezen; alleen de pagina is gebruikt.');
          }
        }
        c = feed ? mergeCandidates(fromPage, feed) : fromPage;
        c.url = page.finalUrl ?? url.trim();
        if (!Object.keys(c.fields).length && /robot|captcha|verif|cloudflare|access denied/i.test(c.text ?? '')) notes.push('Deze website toont een robotcontrole in plaats van de productpagina. Maak een screenshot van de pagina en gebruik AI-herkenning, of probeer de pagina van een andere winkel.');
        // Productfoto's van de pagina ophalen (maximaal 8).
        const imgs = c.images.slice(0, 8);
        if (imgs.length) setBusy(`Productfoto's ophalen (${imgs.length})…`);
        const got = await Promise.all(imgs.map(async (u, i) => {
          const r = await fetchExternal(u, 'blob');
          return r.ok && r.body instanceof Blob && r.body.type.startsWith('image/') ? mkPhoto(r.body, `foto-${i + 1}.${r.body.type.split('/')[1] ?? 'jpg'}`, 'pagina', i < 4) : null;
        }));
        const ok = got.filter((x): x is Photo => !!x);
        if (imgs.length && !ok.length) notes.push('De productfoto\'s konden niet worden opgehaald.');
        setPhotos((p) => [...p.filter((x) => x.origin !== 'pagina'), ...ok]);
      } else notes.push(`De pagina kon niet worden opgehaald: ${page.reason ?? 'onbekende reden'}.`);
    }
    c.notes = [...c.notes, ...notes];
    applyCandidate(c);
    setBusy('');
    setStep('controleren');
  };

  // Vooraf ingevulde link: één keer automatisch ophalen.
  useEffect(() => {
    if (useStudioPrefill.getState().url) {
      useStudioPrefill.getState().set(null);
      void fetchData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runRecognition = async () => {
    setError('');
    abort.current = new AbortController();
    setBusy('AI herkent het product…');
    try {
      const ai = await recognizeProduct({ text: cand.text, url: cand.url, screenshots: photos.filter((p) => p.origin === 'screenshot').map((p) => p.blob), photos: photos.filter((p) => p.origin !== 'screenshot' && p.use).slice(0, 2).map((p) => p.blob) }, abort.current.signal);
      // Gegevens van de pagina gaan voor; AI vult aan en wordt altijd als 'controleren' gemarkeerd.
      const merged = mergeCandidates(cand, ai);
      merged.text = cand.text;
      applyCandidate(merged);
    } catch (e) {
      if ((e as AiError).status !== 499) setError((e as Error).message);
    }
    setBusy('');
  };

  const dims = useMemo(() => {
    const n = (s: string) => {
      const v = Number(s.replace(',', '.'));
      return Number.isFinite(v) && v > 0 ? v / 100 : null;
    };
    const w = n(values.width);
    const d = n(values.depth);
    const h = n(values.height);
    return w && d && h ? { width: w, depth: d, height: h } : null;
  }, [values]);
  const unconfirmed = (Object.keys(FIELD_LABELS) as FieldKey[]).filter((k) => values[k] && cand.fields[k as keyof ProductFields] && !confirmed.has(k));
  const dimsConfirmed = DIM.every((k) => confirmed.has(k));

  const footer =
    step === 'bron' ? (
      <>
        <span className="spacer" />
        <button type="button" className="btn" onClick={() => setStep('controleren')}>
          Handmatig invullen
        </button>
        <button type="button" className="btn primary" disabled={!!busy || (!url.trim() && !photos.length && !modelFiles.length)} onClick={() => void fetchData()} data-testid="studio-fetch">
          {busy ? <Loader2 size={13} className="spin" /> : <Globe size={13} />} {busy || 'Gegevens ophalen'}
        </button>
      </>
    ) : step === 'controleren' ? (
      <>
        <button type="button" className="btn" onClick={() => setStep('bron')}>
          Terug
        </button>
        <span className="spacer" />
        {!dimsConfirmed && <span className="warn-text small">Bevestig de afmetingen</span>}
        <button type="button" className="btn primary" disabled={!values.name.trim() || !dims || !dimsConfirmed} onClick={() => setStep('model')} data-testid="studio-next">
          Volgende: 3D-model
        </button>
      </>
    ) : null;

  return (
    <Dialog title="Product toevoegen (Product Studio)" onClose={close} wide footer={footer ?? undefined}>
      <ol className="studio-steps">
        {(['bron', 'controleren', 'model', 'klaar'] as Step[]).map((s, i) => (
          <li key={s} className={s === step ? 'on' : (['bron', 'controleren', 'model', 'klaar'] as Step[]).indexOf(step) > i ? 'done' : ''}>
            {i + 1}. {s === 'bron' ? 'Link of foto' : s === 'controleren' ? 'Controleren' : s === 'model' ? '3D-model' : 'Plaatsen'}
          </li>
        ))}
      </ol>
      {error && <div className="dialog-error">{error}</div>}
      {step === 'bron' && <SourceStep url={url} setUrl={setUrl} photos={photos} setPhotos={setPhotos} modelFiles={modelFiles} setModelFiles={setModelFiles} />}
      {step === 'controleren' && (
        <CheckStep
          cand={cand}
          values={values}
          setValues={setValues}
          confirmed={confirmed}
          setConfirmed={setConfirmed}
          photos={photos}
          setPhotos={setPhotos}
          busy={busy}
          llmReady={llmReady}
          onRecognize={() => void runRecognition()}
          unconfirmed={unconfirmed}
        />
      )}
      {step === 'model' && dims && (
        <ModelStep
          cand={cand}
          values={values}
          dims={dims}
          photos={photos}
          modelFiles={modelFiles}
          onBack={() => setStep('controleren')}
          onSaved={(p) => {
            setSaved(p);
            setStep('klaar');
          }}
        />
      )}
      {step === 'klaar' && saved && (
        <div className="studio-done">
          <CheckCircle2 size={28} className="ok-text" />
          <h3>“{saved.name}” staat in je productbibliotheek</h3>
          <p className="muted">
            {saved.modelSource === 'ai' ? 'Met een AI-gegenereerd 3D-model, gebracht naar de bevestigde maten. Het is een benadering, geen fabrikantmodel.' : saved.modelSource === 'original' ? 'Met het originele 3D-model.' : saved.modelSource === 'simplified' ? 'Met een vereenvoudigde vorm op de echte maten.' : 'Als blok op de echte maten.'}
          </p>
          <div className="mb-row">
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                useUiStore.getState().setWorkspace('inrichten');
                useUiStore.getState().startPlacing(saved.id);
                close();
              }}
              data-testid="studio-place"
            >
              <MousePointerClick size={13} /> Nu plaatsen in de woning
            </button>
            <button type="button" className="btn" onClick={close}>
              Sluiten
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

function SourceStep({ url, setUrl, photos, setPhotos, modelFiles, setModelFiles }: { url: string; setUrl: (s: string) => void; photos: Photo[]; setPhotos: (f: (p: Photo[]) => Photo[]) => void; modelFiles: File[]; setModelFiles: (f: File[]) => void }) {
  const add = (list: FileList | null, origin: Photo['origin']) => {
    if (!list) return;
    const imgs = Array.from(list).filter((f) => f.type.startsWith('image/'));
    setPhotos((p) => [...p, ...imgs.map((f) => mkPhoto(f, f.name, origin))]);
  };
  return (
    <div className="studio-source">
      <p className="muted">Gebruik wat je hebt; een combinatie mag ook. Bij een link leest de app de gegevens die de winkel zelf publiceert.</p>
      <label className="studio-card">
        <span className="studio-card-h">
          <Link2 size={16} /> Webshoplink
        </span>
        <input className="input text" placeholder="https://… (productpagina van een winkel of fabrikant)" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Webshoplink" data-testid="studio-url" />
      </label>
      <div className="studio-grid">
        <label className="studio-card drop">
          <span className="studio-card-h">
            <ImageIcon size={16} /> Productfoto's
          </span>
          <span className="muted small">Een of meer foto's, bij voorkeur ook van opzij en achter</span>
          <input type="file" accept="image/*" multiple hidden onChange={(e) => add(e.target.files, 'upload')} aria-label="Productfoto's kiezen" />
        </label>
        <label className="studio-card drop">
          <span className="studio-card-h">
            <Camera size={16} /> Screenshot van een productpagina
          </span>
          <span className="muted small">Handig als een website de app niet toelaat; vraagt AI-herkenning</span>
          <input type="file" accept="image/*" multiple hidden onChange={(e) => add(e.target.files, 'screenshot')} aria-label="Screenshot kiezen" />
        </label>
        <label className="studio-card drop">
          <span className="studio-card-h">
            <FileBox size={16} /> Bestaand 3D-bestand
          </span>
          <span className="muted small">GLB, glTF, OBJ, FBX, USDZ, DAE, 3MF, STL of PLY (met texturen)</span>
          <input type="file" accept={MODEL_ACCEPT} multiple hidden onChange={(e) => setModelFiles(Array.from(e.target.files ?? []))} aria-label="3D-bestand kiezen" />
        </label>
      </div>
      {(photos.length > 0 || modelFiles.length > 0) && (
        <div className="studio-thumbs">
          {photos.map((p) => (
            <figure key={p.id}>
              <img src={p.url} alt={p.name} />
              <figcaption>{p.origin === 'screenshot' ? 'screenshot' : p.name}</figcaption>
              <button type="button" className="icon-btn" aria-label="Verwijderen" onClick={() => setPhotos((list) => list.filter((x) => x.id !== p.id))}>
                <X size={12} />
              </button>
            </figure>
          ))}
          {modelFiles.length > 0 && (
            <figure className="file">
              <Cuboid size={28} />
              <figcaption>{modelFiles.map((f) => f.name).join(', ')}</figcaption>
            </figure>
          )}
        </div>
      )}
    </div>
  );
}

function CheckStep(props: {
  cand: ProductCandidate;
  values: Record<FieldKey, string>;
  setValues: (f: (v: Record<FieldKey, string>) => Record<FieldKey, string>) => void;
  confirmed: Set<FieldKey>;
  setConfirmed: (s: Set<FieldKey>) => void;
  photos: Photo[];
  setPhotos: (f: (p: Photo[]) => Photo[]) => void;
  busy: string;
  llmReady: boolean;
  onRecognize: () => void;
  unconfirmed: FieldKey[];
}) {
  const { cand, values, setValues, confirmed, setConfirmed, photos, setPhotos } = props;
  const toggle = (k: FieldKey, on: boolean) => {
    const n = new Set(confirmed);
    if (on) n.add(k);
    else n.delete(k);
    setConfirmed(n);
  };
  const missingDims = DIM.some((k) => !values[k]);
  return (
    <div className="studio-check">
      {cand.notes.length > 0 && (
        <ul className="warn-list">
          {cand.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <div className="studio-ai-hint">
        {props.llmReady ? (
          <button type="button" className="btn" onClick={props.onRecognize} disabled={!!props.busy || (!cand.text && !photos.length)} data-testid="studio-recognize">
            {props.busy ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />} {props.busy || 'Aanvullen met AI-herkenning'}
          </button>
        ) : (
          <span className="muted small">AI-herkenning (tekst, screenshot of foto) staat uit. Je zet hem aan in de AI-instellingen.</span>
        )}
        {missingDims && <span className="warn-text small">Niet alle maten zijn gevonden. Vul ze in vanaf de productpagina; schatten doet de app niet.</span>}
      </div>
      <table className="pp-table studio-fields">
        <thead>
          <tr>
            <th>Gegeven</th>
            <th>Waarde</th>
            <th>Bron</th>
            <th>Bevestigd</th>
          </tr>
        </thead>
        <tbody>
          {(Object.keys(FIELD_LABELS) as FieldKey[]).map((k) => {
            const f = cand.fields[k as keyof ProductFields] as Field<unknown> | undefined;
            const need = DIM.includes(k) || (!!f && f.confidence === 'controleren');
            return (
              <tr key={k} className={need && !confirmed.has(k) && values[k] ? 'need' : ''}>
                <td>{FIELD_LABELS[k]}</td>
                <td>
                  {k === 'category' ? (
                    <select value={values.category} onChange={(e) => setValues((v) => ({ ...v, category: e.target.value }))} aria-label="Categorie">
                      {PRODUCT_CATEGORIES.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      className="input text"
                      value={values[k]}
                      inputMode={DIM.includes(k) || k === 'price' ? 'decimal' : undefined}
                      onChange={(e) => {
                        setValues((v) => ({ ...v, [k]: e.target.value }));
                        if (f) toggle(k, true);
                      }}
                      aria-label={FIELD_LABELS[k]}
                    />
                  )}
                </td>
                <td className="small">
                  {f ? (
                    <span className={`src-badge ${f.confidence}`} title={f.evidence ? `“${f.evidence}”` : undefined}>
                      {f.source}
                      {f.confidence === 'controleren' ? ' · controleren' : ''}
                    </span>
                  ) : values[k] ? (
                    <span className="muted">zelf ingevuld</span>
                  ) : (
                    <span className="muted">niet gevonden</span>
                  )}
                  {f?.evidence && <div className="muted evidence">“{f.evidence}”</div>}
                </td>
                <td>{(need || f) && <input type="checkbox" checked={confirmed.has(k)} onChange={(e) => toggle(k, e.target.checked)} aria-label={`${FIELD_LABELS[k]} bevestigd`} disabled={!values[k]} />}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {cand.variants.length > 0 && (
        <p className="small">
          <strong>Uitvoeringen:</strong> {cand.variants.slice(0, 12).map((v) => `${v.label}${v.available === false ? ' (niet leverbaar)' : ''}`).join(' · ')}
        </p>
      )}
      {photos.length > 0 && (
        <>
          <h4>Foto's om te bewaren</h4>
          <div className="studio-thumbs pick">
            {photos.map((p) => (
              <label key={p.id} className={p.use ? 'on' : ''}>
                <img src={p.url} alt={p.name} />
                <span>
                  <input type="checkbox" checked={p.use} onChange={(e) => setPhotos((list) => list.map((x) => (x.id === p.id ? { ...x, use: e.target.checked } : x)))} aria-label={`Foto ${p.name} gebruiken`} /> {p.origin}
                </span>
              </label>
            ))}
          </div>
        </>
      )}
      {cand.models.length > 0 && <p className="ok-text small">De pagina biedt {cand.models.length} 3D-bestand(en) aan. Je kiest in de volgende stap of je dat gebruikt.</p>}
    </div>
  );
}

interface Built {
  loaded: LoadedModel;
  files: InputFile[];
  transform: FileModel['transform'];
  source: ModelSource;
  normalization?: Normalization;
  generated?: GeneratedModel;
}

function ModelStep({ cand, values, dims, photos, modelFiles, onBack, onSaved }: { cand: ProductCandidate; values: Record<FieldKey, string>; dims: { width: number; depth: number; height: number }; photos: Photo[]; modelFiles: File[]; onBack: () => void; onSaved: (p: Product) => void }) {
  const recipe = recipeById(useAiSettings((s) => s.imageTo3d.recipeId));
  const [choice, setChoice] = useState<ModelChoice>(modelFiles.length ? 'bestand' : cand.models.length ? 'origineel' : recipe && photos.length ? 'ai' : 'vereenvoudigd');
  const [pickedModel, setPickedModel] = useState(cand.models[0]?.url ?? '');
  const [license, setLicense] = useState(false);
  const [built, setBuilt] = useState<Built | null>(null);
  const [history, setHistory] = useState<Built[]>([]);
  const [busy, setBusy] = useState('');
  const [progress, setProgress] = useState<GenerateProgress | null>(null);
  const [error, setError] = useState('');
  const [scaleToDims, setScaleToDims] = useState(false);
  const [aiPhotos, setAiPhotos] = useState<string[]>(photos.filter((p) => p.use && p.origin !== 'screenshot').slice(0, recipe?.multiImage ? 4 : 1).map((p) => p.id));
  const [whiteBg, setWhiteBg] = useState(true);
  const [approved, setApproved] = useState(false);
  const [quarter, setQuarter] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const load = async (files: InputFile[], source: ModelSource, generated?: GeneratedModel) => {
    const loaded = await loadModelFiles(files);
    let transform: FileModel['transform'];
    let normalization: Normalization | undefined;
    if (source === 'ai') {
      normalization = normalizeToDims(loaded.object, dims);
      transform = normalization.transform;
    } else {
      // Origineel: geometrie en maten behouden (glTF is in meters); alleen op de vloer zetten.
      transform = { rotation: [0, 0, 0], scale: [1, 1, 1], alignToFloor: true };
    }
    const b: Built = { loaded, files, transform, source, normalization, generated };
    setBuilt(b);
    setApproved(source !== 'ai');
    return b;
  };

  const useFiles = async (list: File[]) => {
    setError('');
    setBusy('Model laden…');
    try {
      await load(list.map((f) => ({ name: f.name, blob: f })), 'original');
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy('');
  };

  const downloadOriginal = async () => {
    setError('');
    setBusy('Origineel 3D-model downloaden…');
    try {
      const blob = await viaProxy(pickedModel, 'model');
      const name = decodeURIComponent(pickedModel.split('?')[0].split('/').pop() || 'model.glb');
      let files: InputFile[] = [{ name, blob }];
      if (/\.zip$/i.test(name)) {
        const entries = unzipSync(new Uint8Array(await blob.arrayBuffer()));
        files = Object.entries(entries)
          .filter(([n, d]) => !n.endsWith('/') && d.length && !/__MACOSX|\.DS_Store/.test(n))
          .map(([n, d]) => ({ name: n.split('/').pop()!, blob: new Blob([d]) }));
      }
      await load(files, 'original');
    } catch (e) {
      setError(`${(e as Error).message} Je kunt het bestand ook zelf downloaden en bij “Eigen 3D-bestand” kiezen.`);
    }
    setBusy('');
  };

  const prepareAiPhoto = async (p: Photo): Promise<Blob> => {
    if (!whiteBg) return p.blob;
    const bmp = await createImageBitmap(p.blob);
    const s = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * s);
    c.height = Math.round(bmp.height * s);
    const ctx = c.getContext('2d')!;
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    const img = ctx.getImageData(0, 0, c.width, c.height);
    const r = removeBackground({ width: img.width, height: img.height, data: img.data });
    if (!r.uniform) return p.blob; // drukke achtergrond: laat het model zelf de achtergrond herkennen
    const out = document.createElement('canvas');
    out.width = c.width;
    out.height = c.height;
    const o = out.getContext('2d')!;
    o.fillStyle = '#ffffff';
    o.fillRect(0, 0, out.width, out.height);
    const tmp = document.createElement('canvas');
    tmp.width = c.width;
    tmp.height = c.height;
    tmp.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(r.pixels.data), r.pixels.width, r.pixels.height), 0, 0);
    o.drawImage(tmp, 0, 0);
    return new Promise((res) => out.toBlob((b) => res(b ?? p.blob), 'image/jpeg', 0.92));
  };

  const generate = async () => {
    setError('');
    abort.current = new AbortController();
    setBusy('genereren');
    try {
      const chosen = photos.filter((p) => aiPhotos.includes(p.id));
      const blobs = await Promise.all(chosen.map(prepareAiPhoto));
      const g = await generateModel(blobs, setProgress, abort.current.signal, Math.floor(Math.random() * 1e6));
      const b = await load([{ name: g.fileName, blob: g.blob }], 'ai', g);
      setHistory((h) => [...h, b]);
    } catch (e) {
      if ((e as AiError).status !== 499) setError((e as Error).message);
    }
    setProgress(null);
    setBusy('');
  };

  const transform = useMemo(() => {
    if (!built) return null;
    if (built.source === 'ai' && quarter !== null) return normalizeToDims(built.loaded.object, dims, { yawQuarterTurns: quarter }).transform;
    if (built.source === 'original' && scaleToDims) return normalizeToDims(built.loaded.object, dims, { yawQuarterTurns: 0 }).transform;
    return built.transform;
  }, [built, quarter, scaleToDims, dims]);
  const preview = useMemo(() => (built && transform ? prepareModel(built.loaded.object, transform) : null), [built, transform]);
  const size = useMemo(() => (built && transform ? preparedSize(built.loaded.object, transform) : null), [built, transform]);
  const mismatch = size ? (['width', 'depth', 'height'] as const).filter((k) => Math.abs(size[k] - dims[k]) / dims[k] > 0.03) : [];

  const save = async () => {
    setBusy('Opslaan…');
    setError('');
    try {
      const num = (s: string) => {
        const v = Number(s.replace(/\./g, '').replace(',', '.'));
        return Number.isFinite(v) && v > 0 ? v : null;
      };
      const category = values.category as ProductCategory;
      const p = newProduct(category);
      p.name = values.name.trim();
      p.brand = values.brand.trim();
      p.sku = values.sku.trim() || values.ean.trim();
      p.shop = values.shop.trim();
      p.url = cand.url ?? '';
      p.price = num(values.price);
      p.color = values.colors.trim();
      p.material = values.materials.trim();
      p.width = dims.width;
      p.depth = dims.depth;
      p.height = dims.height;
      const readFields = (Object.keys(cand.fields) as (keyof ProductFields)[]).map((k) => `${k} (${cand.fields[k]!.source})`);
      p.provenance = { method: cand.url ? 'link' : photos.length ? 'photos' : built ? 'model' : 'manual', readFields, readAt: new Date().toISOString() };
      const notes: string[] = [];
      if (values.ean.trim() && values.sku.trim()) notes.push(`EAN ${values.ean.trim()}`);
      // Foto's
      const keep = photos.filter((ph) => ph.use);
      p.photos = [];
      for (const [i, ph] of keep.entries()) {
        const st = await storeLibraryFile(ph.blob, ph.name, 'photo');
        p.photos.push({ assetId: st.assetId, view: i === 0 ? 'perspective' : 'detail', name: ph.name, mimeType: st.mimeType, bytes: st.bytes });
      }
      if (choice === 'vereenvoudigd') {
        const shape = SHAPE_FOR[category] ?? 'box';
        p.model = { kind: 'parametric', shape, params: defaultParams(shape) };
        p.modelSource = 'simplified';
      } else if (choice === 'geen' || !built || !transform) {
        p.model = null;
        p.modelSource = 'none';
      } else {
        const stored = await Promise.all(built.files.map(async (f) => ({ name: f.name, ...(await storeLibraryFile(f.blob, f.name, 'model')) })));
        const main = stored.find((s) => s.name === built.loaded.mainName) ?? stored[0];
        const mats = listMaterials(built.loaded.object);
        p.model = {
          kind: 'file',
          format: built.loaded.format,
          mainFile: { assetId: main.assetId, name: main.name, mimeType: main.mimeType, bytes: main.bytes },
          files: stored.map((s) => ({ assetId: s.assetId, name: s.name, mimeType: s.mimeType, bytes: s.bytes })),
          transform,
          materialNames: mats.map((m) => m.name),
        };
        p.slots = mats.map((m) => ({ id: m.name, name: m.name, color: m.color, finish: emptyFinish() }));
        p.modelSource = built.source;
        if (size) {
          // Het model is de maatgevende vorm; bij een AI-model zijn dat precies de bevestigde maten.
          p.width = Math.round(size.width * 10000) / 10000;
          p.depth = Math.round(size.depth * 10000) / 10000;
          p.height = Math.round(size.height * 10000) / 10000;
        }
        if (built.source === 'ai' && built.generated && built.normalization) {
          const d = built.normalization.deviation;
          notes.push(
            `AI-gegenereerd 3D-model (${built.generated.recipe.label}, ${new Date().toLocaleDateString('nl-NL')}), gemaakt uit productfoto's. Geen fabrikantmodel: vorm en details zijn een benadering. Gebracht naar de bevestigde maten ${Math.round(dims.width * 100)} × ${Math.round(dims.depth * 100)} × ${Math.round(dims.height * 100)} cm; aanpassing van de verhoudingen: breedte ${Math.round(d.width * 100)} %, diepte ${Math.round(d.depth * 100)} %.`,
          );
        }
        if (built.source === 'original' && choice === 'origineel') notes.push(`Origineel 3D-model van ${new URL(pickedModel).hostname}; gebruik bevestigd door de gebruiker.`);
      }
      p.notes = notes.join('\n');
      await useLibraryStore.getState().save(p);
      useStatusStore.getState().setMessage(`“${p.name}” toegevoegd aan je productbibliotheek.`);
      onSaved(p);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy('');
  };

  const canSave = choice === 'vereenvoudigd' || choice === 'geen' || (!!built && approved && (choice !== 'origineel' || license));

  return (
    <div className="studio-model">
      {error && <div className="dialog-error">{error}</div>}
      <div className="studio-choices" role="radiogroup" aria-label="Soort 3D-model">
        <Choice id="origineel" choice={choice} setChoice={setChoice} icon={<Globe size={15} />} title="Origineel 3D-model van de winkel of fabrikant" disabled={!cand.models.length} note={cand.models.length ? `${cand.models.length} gevonden op de pagina` : 'niet gevonden op de pagina'} />
        <Choice id="bestand" choice={choice} setChoice={setChoice} icon={<Upload size={15} />} title="Eigen 3D-bestand" note="Bijvoorbeeld zelf gedownload van de fabrikant" />
        <Choice id="ai" choice={choice} setChoice={setChoice} icon={<Wand2 size={15} />} title="AI-model uit productfoto's" disabled={!recipe || !photos.some((p) => p.origin !== 'screenshot')} note={!recipe ? 'kies een dienst in de AI-instellingen' : !photos.length ? 'voeg eerst foto\'s toe' : recipe.label} />
        <Choice id="vereenvoudigd" choice={choice} setChoice={setChoice} icon={<Box size={15} />} title="Vereenvoudigde vorm" note="Parametrische benadering op de echte maten" />
        <Choice id="geen" choice={choice} setChoice={setChoice} icon={<Square size={15} />} title="Alleen een blok" note="De buitenmaten, zonder vorm" />
      </div>

      {choice === 'origineel' && (
        <div className="studio-panel">
          <select value={pickedModel} onChange={(e) => setPickedModel(e.target.value)} aria-label="3D-bestand van de pagina">
            {cand.models.map((m) => (
              <option key={m.url} value={m.url}>
                {m.label} · {m.source} · {decodeURIComponent(m.url.split('?')[0].split('/').pop() ?? '')}
              </option>
            ))}
          </select>
          <label className="check">
            <input type="checkbox" checked={license} onChange={(e) => setLicense(e.target.checked)} /> Ik heb gecontroleerd dat ik dit model voor mijn eigen interieurontwerp mag gebruiken (voorwaarden van de aanbieder)
          </label>
          <button type="button" className="btn" disabled={!license || !!busy} onClick={() => void downloadOriginal()}>
            {busy ? <Loader2 size={13} className="spin" /> : <Globe size={13} />} Downloaden en laden
          </button>
        </div>
      )}
      {choice === 'bestand' && (
        <div className="studio-panel">
          <label className="btn">
            <Upload size={13} /> Bestand(en) kiezen
            <input type="file" accept={MODEL_ACCEPT} multiple hidden onChange={(e) => void useFiles(Array.from(e.target.files ?? []))} aria-label="Eigen 3D-bestand kiezen" />
          </label>
          {modelFiles.length > 0 && !built && (
            <button type="button" className="btn" onClick={() => void useFiles(modelFiles)}>
              {modelFiles.map((f) => f.name).join(', ')} laden
            </button>
          )}
        </div>
      )}
      {choice === 'ai' && recipe && (
        <div className="studio-panel">
          <p className="small">
            Kies {recipe.multiImage ? 'tot vier foto\'s van hetzelfde product vanuit verschillende hoeken' : 'één duidelijke foto (bij voorkeur schuin van voren)'}:
          </p>
          <div className="studio-thumbs pick">
            {photos
              .filter((p) => p.origin !== 'screenshot')
              .map((p) => (
                <label key={p.id} className={aiPhotos.includes(p.id) ? 'on' : ''}>
                  <img src={p.url} alt={p.name} />
                  <span>
                    <input
                      type={recipe.multiImage ? 'checkbox' : 'radio'}
                      checked={aiPhotos.includes(p.id)}
                      onChange={(e) => setAiPhotos((list) => (recipe.multiImage ? (e.target.checked ? [...list, p.id].slice(0, 4) : list.filter((x) => x !== p.id)) : [p.id]))}
                      aria-label={`Foto ${p.name} voor het 3D-model`}
                    />
                  </span>
                </label>
              ))}
          </div>
          <label className="check">
            <input type="checkbox" checked={whiteBg} onChange={(e) => setWhiteBg(e.target.checked)} /> Achtergrond eerst egaal wit maken (lokaal, alleen bij een egale achtergrond)
          </label>
          <div className="mb-row">
            <button type="button" className="btn primary" disabled={!aiPhotos.length || !!busy} onClick={() => void generate()} data-testid="studio-generate">
              {busy === 'genereren' ? <Loader2 size={13} className="spin" /> : <Wand2 size={13} />} {history.length ? 'Opnieuw genereren' : '3D-model maken'}
            </button>
            {busy === 'genereren' && (
              <button type="button" className="btn" onClick={() => abort.current?.abort()}>
                Annuleren
              </button>
            )}
          </div>
          {progress && (
            <div className="studio-progress">
              <div className="render-progress">
                <span style={{ width: `${Math.round((progress.progress ?? (progress.phase === 'genereren' ? 0.5 : 0.1)) * 100)}%` }} className={progress.progress == null ? 'indeterminate' : ''} />
              </div>
              <span className="small">
                {progress.message} {progress.seconds > 0 ? `${Math.round(progress.seconds)} s` : ''}
              </span>
            </div>
          )}
          {history.length > 1 && (
            <div className="mb-row">
              <span className="small">Pogingen:</span>
              {history.map((h, i) => (
                <button key={i} type="button" className={`btn small${built === h ? ' on' : ''}`} onClick={() => setBuilt(h)}>
                  {i + 1}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {built && preview && size && choice !== 'vereenvoudigd' && choice !== 'geen' && (
        <div className="studio-compare">
          <div>
            <h4>{built.source === 'ai' ? 'AI-model (gebracht naar de echte maten)' : 'Model'}</h4>
            <ModelPreview object={preview} height={300} />
            <p className="small">
              {Math.round(size.width * 100)} × {Math.round(size.depth * 100)} × {Math.round(size.height * 100)} cm (b × d × h) · bevestigd: {Math.round(dims.width * 100)} × {Math.round(dims.depth * 100)} × {Math.round(dims.height * 100)} cm
            </p>
            {built.source === 'ai' && built.normalization && (
              <>
                <p className="small muted">
                  {built.normalization.note} Aangepast t.o.v. het gegenereerde model: breedte {Math.round(built.normalization.deviation.width * 100)} %, diepte {Math.round(built.normalization.deviation.depth * 100)} %.
                </p>
                <div className="mb-row">
                  <span className="small">Voorkant verkeerd?</span>
                  {[0, 1, 2, 3].map((q) => (
                    <button key={q} type="button" className={`btn small${(quarter ?? Math.round(built.transform.rotation[1] / (Math.PI / 2))) === q ? ' on' : ''}`} onClick={() => setQuarter(q)}>
                      {q * 90}°
                    </button>
                  ))}
                </div>
                <label className="check">
                  <input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} data-testid="studio-approve" /> Ik heb het AI-model vergeleken met de foto's en keur het goed als benadering
                </label>
              </>
            )}
            {built.source === 'original' && mismatch.length > 0 && (
              <div className="warn-note">
                <AlertTriangle size={13} /> De maten van het bestand wijken af van de bevestigde maten ({mismatch.map((k) => (k === 'width' ? 'breedte' : k === 'depth' ? 'diepte' : 'hoogte')).join(', ')}). Vaak zit het verschil in de eenheid van het bestand.
                <label className="check">
                  <input type="checkbox" checked={scaleToDims} onChange={(e) => setScaleToDims(e.target.checked)} /> Schalen naar de bevestigde maten
                </label>
              </div>
            )}
            {built.loaded.warnings.length > 0 && (
              <ul className="warn-list small">
                {built.loaded.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h4>Productfoto's</h4>
            <div className="studio-compare-photos">
              {photos
                .filter((p) => p.use && p.origin !== 'screenshot')
                .slice(0, 4)
                .map((p) => (
                  <img key={p.id} src={p.url} alt={p.name} />
                ))}
            </div>
          </div>
        </div>
      )}
      {choice === 'vereenvoudigd' && <p className="muted">Een parametrische vorm voor “{PRODUCT_CATEGORIES.find((c) => c.id === values.category)?.label}” op de echte maten. Je kunt de vorm later aanpassen in de producteditor.</p>}

      <div className="studio-foot">
        <button type="button" className="btn" onClick={onBack}>
          Terug
        </button>
        <span className="spacer" />
        {busy && busy !== 'genereren' && (
          <span className="small muted">
            <Loader2 size={12} className="spin" /> {busy}
          </span>
        )}
        <button type="button" className="btn primary" disabled={!canSave || (!!busy && busy !== '')} onClick={() => void save()} data-testid="studio-save">
          <Check size={13} /> Opslaan in productbibliotheek
        </button>
      </div>
      {choice === 'ai' && <p className="muted small">AI-modellen worden in de bibliotheek altijd gelabeld als “AI-gegenereerd”, met uitleg in de notities. Ze worden nooit als fabrikantmodel gepresenteerd.</p>}
    </div>
  );
}

function Choice({ id, choice, setChoice, icon, title, note, disabled }: { id: ModelChoice; choice: ModelChoice; setChoice: (c: ModelChoice) => void; icon: React.ReactNode; title: string; note: string; disabled?: boolean }) {
  return (
    <label className={`studio-choice${choice === id ? ' on' : ''}${disabled ? ' disabled' : ''}`}>
      <input type="radio" checked={choice === id} disabled={disabled} onChange={() => setChoice(id)} aria-label={title} />
      {icon}
      <span>
        <strong>{title}</strong>
        <span className="muted small">{note}</span>
      </span>
    </label>
  );
}
