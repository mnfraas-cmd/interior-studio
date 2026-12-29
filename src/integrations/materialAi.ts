/**
 * AI voor de Material Studio (fase 8.2): herkent soort materiaal en oppervlak op een foto.
 * De uitkomst is altijd een SCHATTING die de gebruiker bevestigt; maten worden nooit op het oog
 * geschat (alleen overgenomen als ze letterlijk leesbaar zijn, bijvoorbeeld op een etiket).
 */
import { askConsent } from '../ui/ai/consent';
import { AiError, imageForAi, providerLabel, runLlm, type JsonSchema } from './aiClient';
import { useAiSettings } from './aiSettings';
import { GLOSS_LABELS, MATERIAL_CATEGORIES, type Gloss, type MaterialCategory } from '../model/materials';

const NUL = ['string', 'null'] as unknown as string;
const NUM = ['number', 'null'] as unknown as string;

const SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    category: { type: NUL, enum: [...MATERIAL_CATEGORIES.map((c) => c.id), null], description: 'Soort materiaal' },
    name: { type: NUL, description: 'Korte beschrijvende naam, of de productnaam als die letterlijk leesbaar is' },
    color_hex: { type: NUL, description: 'Gemiddelde kleur als #rrggbb' },
    gloss: { type: NUL, enum: ['mat', 'zijdemat', 'zijdeglans', 'hoogglans', null] },
    metallic: { type: ['boolean', 'null'] as unknown as string },
    relief: { type: NUL, enum: ['vlak', 'licht', 'duidelijk', null], description: 'Hoeveel structuur/reliëf het oppervlak heeft' },
    sheen: { type: ['boolean', 'null'] as unknown as string, description: 'Stof met kijkhoekafhankelijke glans (fluweel, velours)' },
    grain_direction: { type: NUL, enum: ['horizontaal', 'verticaal', 'geen', null] },
    usable_as_texture: { type: ['boolean', 'null'] as unknown as string, description: 'Is de foto recht van voren, scherp en gelijkmatig belicht genoeg om als textuur te dienen?' },
    problems: { type: 'array', items: { type: 'string' }, description: 'Problemen met de foto (scheef, wazig, schaduw, reflectie, te klein stuk, sfeerfoto)' },
    readable_width_cm: { type: NUM, description: 'Alleen als een maat letterlijk leesbaar is op de foto (etiket, liniaal); anders null' },
    evidence: { type: 'object', additionalProperties: { type: 'string' } },
  },
  required: ['category', 'usable_as_texture', 'problems', 'evidence'],
};

const SYSTEM = `Je beoordeelt een foto van een materiaalstaal voor een interieurontwerp-app.
Regels:
- Benoem soort materiaal en oppervlakte-eigenschappen zoals ze zichtbaar zijn; dit zijn schattingen.
- Verzin geen merk, productnaam of maat. Een maat alleen als die letterlijk leesbaar is (etiket, liniaal); zet dan de tekst in evidence.
- Beoordeel eerlijk of de foto bruikbaar is als textuur en noem concrete problemen.`;

export interface MaterialRecognition {
  source: string;
  category?: MaterialCategory;
  name?: string;
  color?: string;
  gloss?: Gloss;
  metallic?: boolean;
  relief?: 'vlak' | 'licht' | 'duidelijk';
  sheen?: boolean;
  grain?: 'horizontaal' | 'verticaal' | 'geen';
  usable?: boolean;
  problems: string[];
  readableWidth?: { value: number; evidence: string };
  dropped: string[];
}

/** Valideert de AI-uitvoer streng. Onbekende of onzinnige waarden vallen weg. */
export function parseMaterialRecognition(d: Record<string, unknown> | null, source: string): MaterialRecognition {
  const r: MaterialRecognition = { source, problems: [], dropped: [] };
  if (!d || typeof d !== 'object') {
    r.problems.push('De AI gaf geen bruikbaar antwoord.');
    return r;
  }
  const s = (k: string) => (typeof d[k] === 'string' && (d[k] as string).trim() ? (d[k] as string).trim() : undefined);
  const cat = s('category');
  if (cat && MATERIAL_CATEGORIES.some((c) => c.id === cat)) r.category = cat as MaterialCategory;
  const name = s('name');
  if (name) r.name = name.slice(0, 80);
  const hex = s('color_hex');
  if (hex && /^#[0-9a-f]{6}$/i.test(hex)) r.color = hex.toLowerCase();
  const gloss = s('gloss');
  if (gloss && gloss in GLOSS_LABELS) r.gloss = gloss as Gloss;
  if (typeof d.metallic === 'boolean') r.metallic = d.metallic;
  const relief = s('relief');
  if (relief === 'vlak' || relief === 'licht' || relief === 'duidelijk') r.relief = relief;
  if (typeof d.sheen === 'boolean') r.sheen = d.sheen;
  const grain = s('grain_direction');
  if (grain === 'horizontaal' || grain === 'verticaal' || grain === 'geen') r.grain = grain;
  if (typeof d.usable_as_texture === 'boolean') r.usable = d.usable_as_texture;
  if (Array.isArray(d.problems)) r.problems = d.problems.filter((x): x is string => typeof x === 'string').map((x) => x.slice(0, 160)).slice(0, 6);
  const ev = d.evidence && typeof d.evidence === 'object' ? (d.evidence as Record<string, unknown>) : {};
  const w = d.readable_width_cm;
  const wEv = typeof ev.readable_width_cm === 'string' ? ev.readable_width_cm : typeof ev.width === 'string' ? ev.width : undefined;
  if (typeof w === 'number' && Number.isFinite(w) && w > 0.5 && w < 500) {
    if (wEv) r.readableWidth = { value: w / 100, evidence: wEv.slice(0, 160) };
    else r.dropped.push('De AI noemde een maat zonder leesbare bron; die is niet overgenomen.');
  }
  return r;
}

export async function recognizeMaterial(photo: Blob, signal?: AbortSignal): Promise<MaterialRecognition> {
  const s = useAiSettings.getState();
  if (!s.llm.provider || !s.llm.model) throw new AiError('Kies eerst een dienst en model voor de assistent in de AI-instellingen.', 412);
  if (!(await askConsent({ provider: s.llm.provider, title: 'Materiaal herkennen', data: [`1 foto van het materiaal, verkleind tot ${s.privacy.maxImageSide} px`] }))) throw new AiError('Niet verstuurd.', 499);
  const img = await imageForAi(photo, s.privacy.maxImageSide);
  const res = await runLlm<Record<string, unknown>>(
    {
      task: 'materiaalherkenning',
      system: SYSTEM,
      messages: [{ role: 'user', content: [{ type: 'image', mediaType: 'image/jpeg', data: img.data }, { type: 'text', text: 'Beoordeel dit materiaal.' }] }],
      output: { name: 'materiaal', description: 'Herkend materiaal', schema: SCHEMA },
      maxTokens: 800,
    },
    signal,
  );
  return parseMaterialRecognition(res.data, `${providerLabel(s.llm.provider)} ${res.model}`);
}
