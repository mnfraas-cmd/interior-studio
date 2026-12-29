/**
 * AI voor de Product Studio: productherkenning (taalmodel) en foto naar 3D-model (Replicate/fal).
 * Elke externe aanroep vraagt eerst toestemming en gebruikt het live schema van het model.
 */
import { askConsent } from '../ui/ai/consent';
import { aiPrice, aiSchema, AiError, createJob, dataUrlWithin, fetchJobFile, findUrls, imageForAi, providerLabel, runLlm, waitForJob, type JobStatus, type JsonSchema } from './aiClient';
import { useAiSettings } from './aiSettings';
import { inputForSchema, recipeById, type Recipe } from './recipes';
import { emptyCandidate, setField, type ProductCandidate } from '../import/productSources';
import { PRODUCT_CATEGORIES } from '../model/product';

const RECOGNITION_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    name: { type: ['string', 'null'] as unknown as string, description: 'Productnaam zoals vermeld' },
    brand: { type: ['string', 'null'] as unknown as string },
    sku: { type: ['string', 'null'] as unknown as string, description: 'Artikelnummer zoals vermeld' },
    ean: { type: ['string', 'null'] as unknown as string },
    category: { type: ['string', 'null'] as unknown as string, enum: [...PRODUCT_CATEGORIES.map((c) => c.id), null] },
    width_cm: { type: ['number', 'null'] as unknown as string, description: 'Breedte in cm, alleen als letterlijk vermeld met label of volgorde' },
    depth_cm: { type: ['number', 'null'] as unknown as string },
    height_cm: { type: ['number', 'null'] as unknown as string },
    materials: { type: ['string', 'null'] as unknown as string },
    colors: { type: ['string', 'null'] as unknown as string },
    price: { type: ['number', 'null'] as unknown as string },
    currency: { type: ['string', 'null'] as unknown as string },
    variants: { type: 'array', items: { type: 'string' } },
    evidence: { type: 'object', description: 'Per veld de letterlijke tekst waarop het is gebaseerd, of "zichtbaar op de foto"', additionalProperties: { type: 'string' } },
    uncertain: { type: 'array', items: { type: 'string' }, description: 'Velden waarover je twijfelt' },
  },
  required: ['name', 'width_cm', 'depth_cm', 'height_cm', 'evidence'],
};

const RECOGNITION_SYSTEM = `Je herkent productgegevens voor een interieurontwerp-app.
Regels:
- Gebruik alleen wat letterlijk in de tekst staat of duidelijk leesbaar is op de afbeelding (zoals tekst op een screenshot).
- Verzin niets. Onbekend = null. Schat geen maten op het oog.
- Maten alleen als het label (breedte/diepte/hoogte) of de volgorde (bijv. H × B × D) vermeld is; reken om naar centimeters.
- Geef bij elk ingevuld veld in "evidence" de letterlijke tekst waarop het berust.
- Zet velden waarover je twijfelt in "uncertain".`;

/** Productherkenning uit paginatekst, een screenshot en/of productfoto's. */
export async function recognizeProduct(src: { text?: string; url?: string; screenshots?: Blob[]; photos?: Blob[] }, signal?: AbortSignal): Promise<ProductCandidate> {
  const s = useAiSettings.getState();
  if (!s.llm.provider || !s.llm.model) throw new AiError('Kies eerst een dienst en model voor de assistent in de AI-instellingen.', 412);
  const images = [...(src.screenshots ?? []), ...(src.photos ?? [])].slice(0, 4);
  const data = [
    ...(src.text ? [`de tekst van de productpagina (${Math.min(src.text.length, 15000).toLocaleString('nl-NL')} tekens)`] : []),
    ...(src.url ? ['het adres van de pagina'] : []),
    ...(images.length ? [`${images.length} afbeelding(en), verkleind tot ${s.privacy.maxImageSide} px`] : []),
  ];
  if (!(await askConsent({ provider: s.llm.provider, title: 'Productherkenning', data }))) throw new AiError('Niet verstuurd.', 499);
  const content: ({ type: 'text'; text: string } | { type: 'image'; mediaType: 'image/jpeg'; data: string })[] = [];
  for (const img of images) {
    const r = await imageForAi(img, s.privacy.maxImageSide);
    content.push({ type: 'image', mediaType: 'image/jpeg', data: r.data });
  }
  content.push({ type: 'text', text: `${src.url ? `Adres: ${src.url}\n` : ''}${src.text ? `Paginatekst:\n${src.text.slice(0, 15000)}` : 'Herken het product op de afbeelding(en).'}` });
  const res = await runLlm<Record<string, unknown>>({ task: 'productherkenning', system: RECOGNITION_SYSTEM, messages: [{ role: 'user', content }], output: { name: 'product', description: 'Herkende productgegevens', schema: RECOGNITION_SCHEMA }, maxTokens: 1500 }, signal);
  return candidateFromRecognition(res.data, `AI-herkenning (${providerLabel(s.llm.provider)} ${res.model})`);
}

/** Valideert de AI-uitvoer streng; onzinnige waarden worden weggelaten. Altijd 'controleren'. */
export function candidateFromRecognition(d: Record<string, unknown> | null, source: string): ProductCandidate {
  const c = emptyCandidate();
  if (!d || typeof d !== 'object') {
    c.notes.push('De AI gaf geen bruikbaar antwoord.');
    return c;
  }
  const ev = (d.evidence && typeof d.evidence === 'object' ? d.evidence : {}) as Record<string, string>;
  const str = (k: string, max = 160) => (typeof d[k] === 'string' && (d[k] as string).trim() ? (d[k] as string).trim().slice(0, max) : undefined);
  const cm = (k: string) => {
    const v = d[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
    const m = v / 100;
    return m >= 0.005 && m <= 20 ? Math.round(m * 10000) / 10000 : undefined;
  };
  const evidenceFor = (k: string, alt?: string) => (typeof ev[k] === 'string' ? ev[k].slice(0, 200) : alt && typeof ev[alt] === 'string' ? ev[alt].slice(0, 200) : undefined);
  setField(c, 'name', str('name'), source, 'controleren', evidenceFor('name'));
  setField(c, 'brand', str('brand', 80), source, 'controleren', evidenceFor('brand'));
  setField(c, 'sku', str('sku', 60), source, 'controleren', evidenceFor('sku'));
  const ean = str('ean', 20);
  if (ean && /^\d{8,14}$/.test(ean)) setField(c, 'ean', ean, source, 'controleren', evidenceFor('ean'));
  const cat = str('category', 30);
  if (cat && PRODUCT_CATEGORIES.some((x) => x.id === cat)) setField(c, 'category', cat as never, source, 'controleren');
  // Maten alleen met bewijs: zonder letterlijke bron geen maat.
  for (const [k, key] of [['width_cm', 'width'], ['depth_cm', 'depth'], ['height_cm', 'height']] as const) {
    const e = evidenceFor(k, key);
    if (e) setField(c, key, cm(k), source, 'controleren', e);
    else if (cm(k) !== undefined) c.notes.push(`De AI noemde een ${key === 'width' ? 'breedte' : key === 'depth' ? 'diepte' : 'hoogte'} zonder bron; die is niet overgenomen.`);
  }
  setField(c, 'materials', str('materials', 120), source, 'controleren', evidenceFor('materials'));
  setField(c, 'colors', str('colors', 80), source, 'controleren', evidenceFor('colors'));
  if (typeof d.price === 'number' && d.price > 0 && d.price < 1e6) setField(c, 'price', d.price, source, 'controleren', evidenceFor('price'));
  setField(c, 'currency', str('currency', 3), source, 'controleren');
  if (Array.isArray(d.variants)) c.variants = d.variants.filter((v): v is string => typeof v === 'string').slice(0, 20).map((label) => ({ label: label.slice(0, 80) }));
  if (Array.isArray(d.uncertain) && d.uncertain.length) c.notes.push(`De AI twijfelt over: ${d.uncertain.filter((x) => typeof x === 'string').join(', ')}.`);
  return c;
}

// ---------------- Foto naar 3D-model ----------------

export interface GenerateProgress {
  phase: 'voorbereiden' | 'versturen' | 'wachtrij' | 'genereren' | 'downloaden';
  progress: number | null;
  seconds: number;
  message: string;
}

export interface GeneratedModel {
  blob: Blob;
  fileName: string;
  recipe: Recipe;
  jobId: string;
  output: unknown;
  sentInput: Record<string, unknown>;
}

/** Kiest het 3D-bestand uit de uitvoer: eerst GLB, dan glTF/OBJ, dan een ZIP met een model. */
export function pickModelUrl(output: unknown): string | null {
  const urls = findUrls(output);
  const score = (u: { url: string; path: string }) => {
    const s = `${u.path} ${u.url}`.toLowerCase();
    if (/\.glb(\?|$)/.test(u.url.toLowerCase()) || /glb/.test(u.path.toLowerCase())) return 4;
    if (/\.gltf(\?|$)/.test(s)) return 3;
    if (/\.obj(\?|$)|obj_zip|\.zip(\?|$)/.test(s)) return 2;
    if (/mesh|model/.test(u.path.toLowerCase()) && !/\.(png|jpe?g|webp|mp4|gif)(\?|$)/.test(u.url.toLowerCase())) return 1;
    return 0;
  };
  const best = urls.map((u) => ({ u, s: score(u) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s)[0];
  return best ? best.u.url : null;
}

export async function generateModel(photos: Blob[], onUpdate: (p: GenerateProgress) => void, signal?: AbortSignal, seed?: number): Promise<GeneratedModel> {
  const s = useAiSettings.getState();
  const recipe = recipeById(s.imageTo3d.recipeId);
  if (!recipe) throw new AiError('Kies eerst een dienst voor “Foto naar 3D-model” in de AI-instellingen.', 412);
  if (!photos.length) throw new AiError('Voeg minstens één productfoto toe.', 400);
  const used = recipe.multiImage ? photos.slice(0, 4) : photos.slice(0, 1);
  onUpdate({ phase: 'voorbereiden', progress: null, seconds: 0, message: 'Actuele modelgegevens opvragen…' });
  const [schema, price] = await Promise.all([aiSchema(recipe.provider, recipe.model), aiPrice(recipe.provider, recipe.model).catch(() => null)]);
  const cost = price?.amount != null ? `${price.currency} ${price.amount} per ${price.unit ?? 'opdracht'} (volgens ${price.source})` : null;
  if (!(await askConsent({ provider: recipe.provider, title: `3D-model maken met ${recipe.label}`, data: [`${used.length} productfoto('s), verkleind`], cost }))) throw new AiError('Niet verstuurd.', 499);
  const images = await Promise.all(used.map((b) => dataUrlWithin(b, recipe.maxDataUrlBytes)));
  let override: Record<string, unknown> | undefined;
  try {
    override = s.overrides[recipe.id] ? JSON.parse(s.overrides[recipe.id]) : undefined;
  } catch {
    override = undefined;
  }
  const { input } = inputForSchema(recipe, { images, quality: s.quality, seed }, schema.input, override);
  onUpdate({ phase: 'versturen', progress: null, seconds: 0, message: `Versturen naar ${providerLabel(recipe.provider)}…` });
  const ref = await createJob(recipe.provider, recipe.model, input, 'foto-naar-3d');
  const done: JobStatus = await waitForJob(
    ref,
    (st, sec) => onUpdate({ phase: st.state === 'queued' ? 'wachtrij' : 'genereren', progress: st.progress ?? null, seconds: sec, message: st.state === 'queued' ? `In de wachtrij${st.queuePosition != null ? ` (plaats ${st.queuePosition + 1})` : ''}…` : '3D-model wordt gemaakt…' }),
    signal,
  );
  const url = pickModelUrl(done.output);
  if (!url) throw new AiError('De dienst gaf geen 3D-bestand terug. Probeer het opnieuw of kies een ander model.', 502);
  onUpdate({ phase: 'downloaden', progress: null, seconds: 0, message: '3D-model downloaden…' });
  const blob = await fetchJobFile(recipe.provider, url);
  const ext = (url.split('?')[0].match(/\.(glb|gltf|obj|zip)$/i)?.[1] ?? 'glb').toLowerCase();
  if (ext === 'zip') throw new AiError('De dienst gaf een ZIP-archief terug. Pak het uit en importeer de bestanden bij “Bestaand 3D-bestand”.', 415);
  return { blob, fileName: `ai-model-${Date.now()}.${ext}`, recipe, jobId: ref.id, output: done.output, sentInput: Object.fromEntries(Object.entries(input).map(([k, v]) => [k, typeof v === 'string' && v.startsWith('data:') ? `[afbeelding ${Math.round(v.length / 1365)} kB]` : v])) };
}
