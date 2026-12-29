/**
 * Recepten: welke modellen bij Replicate en fal Interior Studio kan gebruiken, en hoe de invoer
 * eruitziet. Gebaseerd op de officiële modelpagina's (gecontroleerd december 2026).
 *
 * Belangrijk: vóór elke opdracht haalt de app het ACTUELE invoerschema bij de dienst op
 * (`aiSchema`). Alleen velden die het model echt kent, gaan mee; ontbreekt een verplicht veld,
 * dan stopt de app met een duidelijke melding in plaats van te gokken. Zo blijft een recept
 * werken als een model optionele velden wijzigt, en faalt het eerlijk als het model echt anders is.
 */
import type { AiProvider, JsonSchema } from './aiClient';

export interface RecipeInput {
  /** Data-URL's of https-adressen van de foto's (vooraanzicht eerst). */
  images: string[];
  /** Benoemde aanzichten, voor modellen met vaste invoer per hoek. */
  views?: Partial<Record<'front' | 'back' | 'left' | 'right', string>>;
  prompt?: string;
  depth?: string;
  edges?: string;
  refs?: string[];
  seed?: number;
  quality: 'snel' | 'normaal' | 'hoog';
}

export interface Recipe {
  id: string;
  task: 'image-to-3d' | 'visualise';
  provider: Extract<AiProvider, 'replicate' | 'fal'>;
  model: string;
  label: string;
  note: string;
  multiImage: boolean;
  /** Levert het model PBR-materialen (kleur, ruwheid, metaal)? Volgens de modelpagina. */
  pbr: boolean;
  /** Voor visualisaties: welke referenties het model gebruikt. */
  uses?: ('render' | 'depth' | 'edges' | 'refs')[];
  /** Maximale grootte van één data-URL voor deze dienst. */
  maxDataUrlBytes: number;
  /** Velden die zeker in het schema moeten staan ("a|b": een van beide). */
  required: string[];
  build: (x: RecipeInput) => Record<string, unknown>;
}

const texture = (q: RecipeInput['quality']) => (q === 'hoog' ? 2048 : q === 'snel' ? 512 : 1024);

export const RECIPES: Recipe[] = [
  // ----- Foto naar 3D-model -----
  {
    id: 'fal-trellis-2',
    task: 'image-to-3d',
    provider: 'fal',
    model: 'fal-ai/trellis-2',
    label: 'TRELLIS.2 (fal)',
    note: 'Eén foto. Nieuwe generatie van TRELLIS met PBR-materialen; levert een GLB.',
    multiImage: false,
    pbr: true,
    maxDataUrlBytes: 1_500_000,
    required: ['image_url'],
    build: (x) => ({ image_url: x.images[0], seed: x.seed, texture_size: texture(x.quality) }),
  },
  {
    id: 'fal-trellis-multi',
    task: 'image-to-3d',
    provider: 'fal',
    model: 'fal-ai/trellis/multi',
    label: 'TRELLIS, meerdere foto\'s (fal)',
    note: 'Meerdere foto\'s van hetzelfde product vanuit verschillende hoeken; levert een GLB.',
    multiImage: true,
    pbr: false,
    maxDataUrlBytes: 1_500_000,
    required: ['image_urls'],
    build: (x) => ({ image_urls: x.images.slice(0, 4), seed: x.seed, texture_size: texture(x.quality) }),
  },
  {
    id: 'fal-hunyuan3d-v3',
    task: 'image-to-3d',
    provider: 'fal',
    model: 'fal-ai/hunyuan3d-v3/image-to-3d',
    label: 'Hunyuan3D v3 (fal)',
    note: 'Eén foto, hoge resolutie met PBR-texturen volgens de modelpagina; levert een GLB.',
    multiImage: false,
    pbr: true,
    maxDataUrlBytes: 1_500_000,
    required: ['input_image_url'],
    build: (x) => ({ input_image_url: x.images[0], seed: x.seed, enable_pbr: true }),
  },
  {
    id: 'replicate-trellis',
    task: 'image-to-3d',
    provider: 'replicate',
    model: 'firtoz/trellis',
    label: 'TRELLIS (Replicate)',
    note: 'Eén foto (of meerdere als het model dat ondersteunt); levert een GLB met textuur.',
    multiImage: false,
    pbr: false,
    maxDataUrlBytes: 256_000,
    required: ['images|image'],
    build: (x) => ({ images: x.images.slice(0, 4), image: x.images[0], generate_model: true, save_gaussian_ply: false, return_no_background: false, texture_size: texture(x.quality), seed: x.seed }),
  },
  {
    id: 'replicate-hunyuan3d-2mv',
    task: 'image-to-3d',
    provider: 'replicate',
    model: 'tencent/hunyuan3d-2mv',
    label: 'Hunyuan3D-2mv, vaste aanzichten (Replicate)',
    note: 'Voor-, achter- en zijaanzicht als losse foto\'s; levert alleen vorm (geen textuur).',
    multiImage: true,
    pbr: false,
    maxDataUrlBytes: 256_000,
    required: ['front_image'],
    build: (x) => ({ front_image: x.views?.front ?? x.images[0], back_image: x.views?.back, left_image: x.views?.left, right_image: x.views?.right, file_type: 'glb', seed: x.seed }),
  },
  // ----- Fotorealistische visualisatie -----
  {
    id: 'fal-kontext-pro',
    task: 'visualise',
    provider: 'fal',
    model: 'fal-ai/flux-pro/kontext',
    label: 'FLUX.1 Kontext [pro] (fal)',
    note: 'Bewerkt de render zelf: behoudt camera, indeling en materialen het best.',
    multiImage: false,
    pbr: false,
    uses: ['render'],
    maxDataUrlBytes: 1_500_000,
    required: ['image_url', 'prompt'],
    build: (x) => ({ image_url: x.images[0], prompt: x.prompt, seed: x.seed, output_format: 'png', guidance_scale: 3.5 }),
  },
  {
    id: 'fal-kontext-multi',
    task: 'visualise',
    provider: 'fal',
    model: 'fal-ai/flux-pro/kontext/multi',
    label: 'FLUX.1 Kontext [pro] met referenties (fal)',
    note: 'De render plus productfoto\'s of materiaalstalen als referentie (experimenteel volgens fal).',
    multiImage: true,
    pbr: false,
    uses: ['render', 'refs'],
    maxDataUrlBytes: 1_500_000,
    required: ['image_urls', 'prompt'],
    build: (x) => ({ image_urls: [x.images[0], ...(x.refs ?? []).slice(0, 3)], prompt: x.prompt, seed: x.seed, output_format: 'png' }),
  },
  {
    id: 'replicate-kontext-pro',
    task: 'visualise',
    provider: 'replicate',
    model: 'black-forest-labs/flux-kontext-pro',
    label: 'FLUX.1 Kontext [pro] (Replicate)',
    note: 'Bewerkt de render zelf: behoudt camera, indeling en materialen het best.',
    multiImage: false,
    pbr: false,
    uses: ['render'],
    maxDataUrlBytes: 256_000,
    required: ['input_image', 'prompt'],
    build: (x) => ({ input_image: x.images[0], prompt: x.prompt, seed: x.seed, output_format: 'png', aspect_ratio: 'match_input_image' }),
  },
  {
    id: 'replicate-depth-pro',
    task: 'visualise',
    provider: 'replicate',
    model: 'black-forest-labs/flux-depth-pro',
    label: 'FLUX.1 Depth [pro] (Replicate)',
    note: 'Gebruikt alleen de dieptekaart: vorm en camera blijven, materialen en kleuren volgen de beschrijving (minder ontwerpbehoud).',
    multiImage: false,
    pbr: false,
    uses: ['depth'],
    maxDataUrlBytes: 256_000,
    required: ['control_image', 'prompt'],
    build: (x) => ({ control_image: x.depth, prompt: x.prompt, seed: x.seed, output_format: 'png' }),
  },
  {
    id: 'replicate-canny-pro',
    task: 'visualise',
    provider: 'replicate',
    model: 'black-forest-labs/flux-canny-pro',
    label: 'FLUX.1 Canny [pro] (Replicate)',
    note: 'Gebruikt de randen van de render: lijnen en posities blijven, materialen volgen de beschrijving.',
    multiImage: false,
    pbr: false,
    uses: ['edges'],
    maxDataUrlBytes: 256_000,
    required: ['control_image', 'prompt'],
    build: (x) => ({ control_image: x.edges, prompt: x.prompt, seed: x.seed, output_format: 'png' }),
  },
];

export const recipesFor = (task: Recipe['task']) => RECIPES.filter((r) => r.task === task);
export const recipeById = (id: string | null) => RECIPES.find((r) => r.id === id) ?? null;

/**
 * Bouwt de invoer en houdt alleen velden over die het live schema kent. Geeft ook terug welke
 * velden zijn weggelaten, en gooit een fout als een verplicht veld ontbreekt.
 */
export function inputForSchema(recipe: Recipe, x: RecipeInput, schema: JsonSchema, override?: Record<string, unknown>): { input: Record<string, unknown>; dropped: string[] } {
  const props = schema.properties ?? {};
  const raw = { ...recipe.build(x), ...(override ?? {}) };
  const input: Record<string, unknown> = {};
  const dropped: string[] = [];
  for (const [k, v] of Object.entries(raw)) {
    if (v === undefined || v === null) continue;
    if (k in props) input[k] = v;
    else dropped.push(k);
  }
  const missingRecipe = recipe.required.filter((k) => !k.split('|').some((alt) => alt in input));
  // Het recept vraagt een veld dat het model niet (meer) heeft: dan klopt het recept niet.
  if (missingRecipe.length) throw new Error(`Het model ${recipe.model} kent het veld “${missingRecipe.join('”, “')}” niet (meer). Kies een ander model of pas de toewijzing aan in de geavanceerde AI-instellingen.`);
  const missingSchema = (schema.required ?? []).filter((k) => !(k in input) && props[k]?.default === undefined);
  if (missingSchema.length) throw new Error(`Het model ${recipe.model} vraagt ook “${missingSchema.join('”, “')}”. Pas de toewijzing aan in de geavanceerde AI-instellingen.`);
  return { input, dropped };
}
