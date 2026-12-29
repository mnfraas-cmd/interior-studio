/**
 * AI-fotorealistische visualisatie (fase 8.3B). Uitgangspunt is altijd een render van het
 * project; de AI verbetert het beeld, maar het 3D-project verandert nooit. Het resultaat wordt
 * altijd als "AI-bewerkt" gelabeld en het origineel blijft bewaard.
 */
import { askConsent } from '../ui/ai/consent';
import { aiPrice, aiSchema, AiError, createJob, dataUrlWithin, fetchJobFile, findUrls, providerLabel, waitForJob, type JobStatus } from './aiClient';
import { useAiSettings } from './aiSettings';
import { inputForSchema, recipeById, type Recipe } from './recipes';
import type { GenerateProgress } from './productAi';

export const VISUAL_MODES = [
  { id: 'strikt', label: 'Strikt behoud', note: 'Alleen realisme verbeteren; ontwerp, kleuren en licht blijven zoals in de render.' },
  { id: 'fotografie', label: 'Professionele interieurfotografie', note: 'Als een vakfoto: rechte lijnen, natuurlijke lichtval, scherpe details.' },
  { id: 'daglicht', label: 'Daglicht', note: 'Helder, natuurlijk daglicht door de ramen.' },
  { id: 'avond', label: 'Avondsfeer', note: 'Avond: lampen aan, warm kunstlicht, donkere ramen.' },
  { id: 'warm', label: 'Warm en sfeervol', note: 'Warmere, zachte lichtsfeer.' },
  { id: 'editorial', label: 'Editorial', note: 'Tijdschriftstijl met wat meer contrast en sfeer, zonder het ontwerp te wijzigen.' },
] as const;
export type VisualMode = (typeof VISUAL_MODES)[number]['id'];

const PRESERVE =
  'Keep the exact same room architecture, walls, windows, doors, camera position, angle and focal length. Keep every piece of furniture in the same place, shape, size and colour. Keep the floor material, plank or tile layout, wallpaper pattern and scale, wall colours and all materials exactly as they are. Do not add, remove, move or replace any object, and do not change any pattern.';

const MODE_PROMPTS: Record<VisualMode, string> = {
  strikt: 'Make this 3D interior render look like a real photograph: realistic materials, natural light falloff, soft shadows and subtle reflections. Keep the existing lighting direction and colours.',
  fotografie: 'Turn this 3D interior render into a professional architectural interior photograph: straight verticals, balanced natural exposure, crisp detail, realistic textures and soft natural shadows.',
  daglicht: 'Turn this 3D interior render into a realistic photograph in bright natural daylight coming through the existing windows, with soft shadows and realistic materials.',
  avond: 'Turn this 3D interior render into a realistic evening photograph: the existing lamps are switched on with warm light, windows show dusk, realistic materials and soft shadows.',
  warm: 'Turn this 3D interior render into a realistic, warm and cosy photograph with soft warm light, realistic materials and gentle shadows.',
  editorial: 'Turn this 3D interior render into an editorial interior magazine photograph with refined light and slightly richer contrast, realistic materials and soft shadows.',
};

export function visualPrompt(mode: VisualMode, extra: string, refsCount: number): string {
  const parts = [MODE_PROMPTS[mode], PRESERVE];
  if (refsCount) parts.push(`The additional reference image(s) show the real products and material samples used in this room; match their real appearance in the corresponding places without changing positions or shapes.`);
  const e = extra.trim().slice(0, 400);
  if (e) parts.push(`Additional instruction (must not change the design): ${e}`);
  return parts.join(' ');
}

export interface VisualiseResult {
  blob: Blob;
  recipe: Recipe;
  prompt: string;
  jobId: string;
  dropped: string[];
}

/** Kiest het beeld uit de uitvoer (eerste afbeeldings-URL). */
export function pickImageUrl(output: unknown): string | null {
  const urls = findUrls(output);
  const img = urls.find((u) => /\.(png|jpe?g|webp)(\?|$)/i.test(u.url)) ?? urls.find((u) => /image|output/i.test(u.path));
  return img ? img.url : null;
}

export async function generateVisualisation(
  src: { render: Blob; depth?: Blob | null; edges?: Blob | null; refs?: Blob[] },
  opts: { mode: VisualMode; extra: string; seed?: number },
  onUpdate: (p: GenerateProgress) => void,
  signal?: AbortSignal,
): Promise<VisualiseResult> {
  const s = useAiSettings.getState();
  const recipe = recipeById(s.visualise.recipeId);
  if (!recipe) throw new AiError('Kies eerst een dienst voor “Fotorealistische visualisatie” in de AI-instellingen.', 412);
  const uses = recipe.uses ?? ['render'];
  const refs = uses.includes('refs') ? (src.refs ?? []).slice(0, 3) : [];
  if (uses.includes('depth') && !src.depth) throw new AiError('Dit model heeft een dieptekaart nodig; die kon niet worden gemaakt.', 400);
  const prompt = visualPrompt(opts.mode, opts.extra, refs.length);
  onUpdate({ phase: 'voorbereiden', progress: null, seconds: 0, message: 'Actuele modelgegevens opvragen…' });
  const [schema, price] = await Promise.all([aiSchema(recipe.provider, recipe.model), aiPrice(recipe.provider, recipe.model).catch(() => null)]);
  const cost = price?.amount != null ? `${price.currency} ${price.amount} per ${price.unit ?? 'beeld'} (volgens ${price.source})` : null;
  const data = [
    ...(uses.includes('render') ? ['de render (verkleind)'] : []),
    ...(uses.includes('depth') ? ['een dieptekaart van de render (geen kleuren)'] : []),
    ...(uses.includes('edges') ? ['een randenkaart van de render (geen kleuren)'] : []),
    ...(refs.length ? [`${refs.length} referentiebeeld(en): productfoto's of materiaalstalen`] : []),
    'een tekstopdracht (Engels) met de gekozen sfeer en de instructie om het ontwerp niet te wijzigen',
  ];
  if (!(await askConsent({ provider: recipe.provider, title: `Fotorealistisch maken met ${recipe.label}`, data, cost }))) throw new AiError('Niet verstuurd.', 499);
  const max = recipe.maxDataUrlBytes;
  const [renderUrl, depthUrl, edgesUrl, ...refUrls] = await Promise.all([
    dataUrlWithin(src.render, max),
    src.depth && uses.includes('depth') ? dataUrlWithin(src.depth, max) : Promise.resolve(undefined),
    src.edges && uses.includes('edges') ? dataUrlWithin(src.edges, max) : Promise.resolve(undefined),
    ...refs.map((r) => dataUrlWithin(r, max)),
  ]);
  let override: Record<string, unknown> | undefined;
  try {
    override = s.overrides[recipe.id] ? JSON.parse(s.overrides[recipe.id]) : undefined;
  } catch {
    override = undefined;
  }
  const { input, dropped } = inputForSchema(recipe, { images: [renderUrl], depth: depthUrl, edges: edgesUrl, refs: refUrls, prompt, quality: s.quality, seed: opts.seed }, schema.input, override);
  onUpdate({ phase: 'versturen', progress: null, seconds: 0, message: `Versturen naar ${providerLabel(recipe.provider)}…` });
  const ref = await createJob(recipe.provider, recipe.model, input, 'visualisatie');
  const done: JobStatus = await waitForJob(
    ref,
    (st, sec) => onUpdate({ phase: st.state === 'queued' ? 'wachtrij' : 'genereren', progress: st.progress ?? null, seconds: sec, message: st.state === 'queued' ? `In de wachtrij${st.queuePosition != null ? ` (plaats ${st.queuePosition + 1})` : ''}…` : 'Beeld wordt gemaakt…' }),
    signal,
  );
  const url = pickImageUrl(done.output);
  if (!url) throw new AiError('De dienst gaf geen afbeelding terug.', 502);
  onUpdate({ phase: 'downloaden', progress: null, seconds: 0, message: 'Beeld downloaden…' });
  const blob = await fetchJobFile(recipe.provider, url);
  if (!blob.type.startsWith('image/')) throw new AiError('Het resultaat is geen afbeelding.', 502);
  return { blob, recipe, prompt, jobId: ref.id, dropped };
}

/** Randenkaart (Sobel) van een render, lokaal; voor Canny-achtige modellen. */
export async function edgeMap(render: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(render);
  const w = bmp.width;
  const h = bmp.height;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  const src = ctx.getImageData(0, 0, w, h).data;
  const g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i += 1) g[i] = 0.2126 * src[i * 4] + 0.7152 * src[i * 4 + 1] + 0.0722 * src[i * 4 + 2];
  const out = ctx.createImageData(w, h);
  for (let y = 1; y < h - 1; y += 1)
    for (let x = 1; x < w - 1; x += 1) {
      const a = (yy: number, xx: number) => g[yy * w + xx];
      const gx = a(y - 1, x + 1) + 2 * a(y, x + 1) + a(y + 1, x + 1) - a(y - 1, x - 1) - 2 * a(y, x - 1) - a(y + 1, x - 1);
      const gy = a(y + 1, x - 1) + 2 * a(y + 1, x) + a(y + 1, x + 1) - a(y - 1, x - 1) - 2 * a(y - 1, x) - a(y - 1, x + 1);
      const v = Math.hypot(gx, gy) > 90 ? 255 : 0;
      const i = (y * w + x) * 4;
      out.data[i] = v;
      out.data[i + 1] = v;
      out.data[i + 2] = v;
      out.data[i + 3] = 255;
    }
  ctx.putImageData(out, 0, 0);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Randenkaart mislukt.'))), 'image/png'));
}
