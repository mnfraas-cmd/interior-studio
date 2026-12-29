import type { Id } from './types';

/**
 * Projectplanning (fase 7): raambekleding, opgeslagen renders, budget en bestelgegevens.
 * Bedragen in euro. Onbekende prijzen zijn null en worden nooit als 0 meegeteld.
 */

// ── Raambekleding ─────────────────────────────────────────────────────
export type TreatmentType = 'gordijnen' | 'vitrage' | 'gordijnen-vitrage' | 'rolgordijn' | 'jaloezie' | 'plisse' | 'vouwgordijn';
export const TREATMENT_TYPES: { id: TreatmentType; label: string; fabric: boolean }[] = [
  { id: 'gordijnen', label: 'Gordijnen', fabric: true },
  { id: 'vitrage', label: 'Vitrage', fabric: true },
  { id: 'gordijnen-vitrage', label: 'Gordijnen met vitrage', fabric: true },
  { id: 'rolgordijn', label: 'Rolgordijn', fabric: false },
  { id: 'jaloezie', label: 'Jaloezie', fabric: false },
  { id: 'plisse', label: 'Plissé', fabric: false },
  { id: 'vouwgordijn', label: 'Vouwgordijn', fabric: false },
];

export interface WindowTreatment {
  type: TreatmentType;
  name: string;
  /** Stof of afwerking uit de materialenbibliotheek; null = alleen kleur. */
  materialId: Id | null;
  color: string;
  mount: 'plafond' | 'boven-kozijn' | 'in-dag';
  /** Breedte voorbij de dagmaat aan weerszijden (m); voor in-dag 0. */
  overlap: number;
  /** Plooifactor: stofbreedte = breedte × plooifactor (gordijnen ±2). */
  fullness: number;
  /** Hoe ver open (0 = dicht, 1 = helemaal open). */
  open: number;
  /** Totaalprijs indien bekend (offerte of webshop). */
  price: number | null;
  priceStatus: PriceStatus;
  url: string;
  shop: string;
}

export function defaultTreatment(type: TreatmentType = 'gordijnen'): WindowTreatment {
  const fabric = TREATMENT_TYPES.find((t) => t.id === type)?.fabric ?? true;
  return { type, name: TREATMENT_TYPES.find((t) => t.id === type)!.label, materialId: null, color: '#d9d2c3', mount: fabric ? 'plafond' : 'in-dag', overlap: fabric ? 0.2 : 0, fullness: fabric ? 2 : 1, open: fabric ? 0.75 : 0.15, price: null, priceStatus: 'schatting', url: '', shop: '' };
}

// ── Renders ───────────────────────────────────────────────────────────
export interface SavedRender {
  id: Id;
  name: string;
  variantId: Id;
  cameraId: Id | null;
  assetId: Id;
  width: number;
  height: number;
  createdAt: string;
  /** Fase 8C: hoe het beeld is gemaakt. Een AI-bewerkt beeld is altijd zo gelabeld. */
  engine?: 'raster' | 'pathtrace';
  ai?: RenderAiInfo;
}

export interface RenderAiInfo {
  provider: string;
  model: string;
  mode: string;
  prompt: string;
  /** De render waarvan het AI-beeld is afgeleid (blijft altijd bewaard). */
  sourceRenderId: Id | null;
}

// ── Budget ────────────────────────────────────────────────────────────
export type BudgetCategory = 'meubels' | 'vloeren' | 'behang' | 'wandafwerking' | 'verlichting' | 'raambekleding' | 'maatwerk' | 'decoratie' | 'montage' | 'bezorging' | 'overig';
export const BUDGET_CATEGORIES: { id: BudgetCategory; label: string }[] = [
  { id: 'meubels', label: 'Meubels' },
  { id: 'vloeren', label: 'Vloeren' },
  { id: 'behang', label: 'Behang' },
  { id: 'wandafwerking', label: 'Wandafwerking' },
  { id: 'verlichting', label: 'Verlichting' },
  { id: 'raambekleding', label: 'Raambekleding' },
  { id: 'maatwerk', label: 'Maatwerk' },
  { id: 'decoratie', label: 'Decoratie' },
  { id: 'montage', label: 'Montage' },
  { id: 'bezorging', label: 'Bezorgkosten' },
  { id: 'overig', label: 'Overige kosten' },
];
export const budgetCategoryLabel = (c: BudgetCategory) => BUDGET_CATEGORIES.find((x) => x.id === c)?.label ?? c;

export type PriceStatus = 'definitief' | 'schatting';

/** Handmatige post: montage, bezorging, een offerte, of een korting (negatief bedrag). */
export interface BudgetItem {
  id: Id;
  /** null = geldt voor alle varianten. */
  variantId: Id | null;
  /** Ruimte (vloer-id); null = hele woning. */
  roomId: Id | null;
  category: BudgetCategory;
  description: string;
  /** Bedrag; negatief voor een korting. null = nog onbekend. */
  amount: number | null;
  priceStatus: PriceStatus;
  /** Al betaald. */
  paid: boolean;
}

export interface BudgetSettings {
  /** Beschikbaar budget; null = niet ingesteld. */
  total: number | null;
  /** Onvoorzien, als percentage over de verwachte kosten. */
  contingencyPct: number;
  /** Extra materiaalverlies bovenop de calculators (%), voor vloeren en wanden. */
  extraWastePct: number;
  items: BudgetItem[];
}

export const defaultBudget = (): BudgetSettings => ({ total: null, contingencyPct: 10, extraWastePct: 0, items: [] });

// ── Bestellen ─────────────────────────────────────────────────────────
export type OrderStatus = 'tebepalen' | 'bestellen' | 'besteld' | 'geleverd' | 'inbezit' | 'optioneel';
export const ORDER_STATUSES: { id: OrderStatus; label: string }[] = [
  { id: 'bestellen', label: 'Nog te bestellen' },
  { id: 'besteld', label: 'Besteld' },
  { id: 'geleverd', label: 'Geleverd' },
  { id: 'inbezit', label: 'Reeds in bezit' },
  { id: 'optioneel', label: 'Optioneel' },
  { id: 'tebepalen', label: 'Nog te bepalen' },
];
export const orderStatusLabel = (s: OrderStatus) => ORDER_STATUSES.find((x) => x.id === s)?.label ?? s;

export interface OrderInfo {
  status: OrderStatus;
  /** Afwijkend aantal (bijv. een extra rol); null = berekend aantal. */
  quantity: number | null;
  /** Afgevinkt op de boodschappenlijst. */
  checked: boolean;
  deliveryDate: string;
  notes: string;
  /** Alternatieve producten (ids uit de productbibliotheek). */
  alternatives: Id[];
  priceStatus: PriceStatus;
}

export const defaultOrder = (): OrderInfo => ({ status: 'bestellen', quantity: null, checked: false, deliveryDate: '', notes: '', alternatives: [], priceStatus: 'definitief' });

// ── Validatie ─────────────────────────────────────────────────────────
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const num = (x: unknown, d: number, lo = -Infinity, hi = Infinity) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d);
const numOrNull = (x: unknown, lo = -Infinity) => (typeof x === 'number' && Number.isFinite(x) && x >= lo ? x : null);
const str = (x: unknown, d = '') => (typeof x === 'string' ? x : d);
const priceStatus = (x: unknown): PriceStatus => (x === 'definitief' ? 'definitief' : 'schatting');

export function checkTreatment(x: unknown): WindowTreatment | null {
  if (!isObj(x)) return null;
  const type = TREATMENT_TYPES.some((t) => t.id === x.type) ? (x.type as TreatmentType) : 'gordijnen';
  const d = defaultTreatment(type);
  return {
    type,
    name: str(x.name, d.name),
    materialId: typeof x.materialId === 'string' ? x.materialId : null,
    color: typeof x.color === 'string' && /^#[0-9a-f]{6}$/i.test(x.color) ? x.color : d.color,
    mount: x.mount === 'boven-kozijn' || x.mount === 'in-dag' ? x.mount : x.mount === 'plafond' ? 'plafond' : d.mount,
    overlap: num(x.overlap, d.overlap, 0, 1),
    fullness: num(x.fullness, d.fullness, 1, 3.5),
    open: num(x.open, d.open, 0, 1),
    price: numOrNull(x.price, 0),
    priceStatus: priceStatus(x.priceStatus),
    url: str(x.url),
    shop: str(x.shop),
  };
}

export function checkRenders(raw: unknown, variantIds: Set<string>): SavedRender[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isObj)
    .filter((r) => typeof r.id === 'string' && typeof r.assetId === 'string')
    .map((r) => ({
      id: r.id as string,
      name: str(r.name, 'Render'),
      variantId: typeof r.variantId === 'string' && variantIds.has(r.variantId) ? r.variantId : [...variantIds][0],
      cameraId: typeof r.cameraId === 'string' ? r.cameraId : null,
      assetId: r.assetId as string,
      width: num(r.width, 0, 0),
      height: num(r.height, 0, 0),
      createdAt: str(r.createdAt, new Date().toISOString()),
      ...(r.engine === 'pathtrace' || r.engine === 'raster' ? { engine: r.engine as 'raster' | 'pathtrace' } : {}),
      ...(isObj(r.ai) && typeof r.ai.model === 'string'
        ? { ai: { provider: str(r.ai.provider), model: str(r.ai.model), mode: str(r.ai.mode), prompt: str(r.ai.prompt), sourceRenderId: typeof r.ai.sourceRenderId === 'string' ? r.ai.sourceRenderId : null } }
        : {}),
    }));
}

export function checkBudget(x: unknown, variantIds: Set<string>): BudgetSettings {
  const d = defaultBudget();
  if (!isObj(x)) return d;
  const items = Array.isArray(x.items)
    ? x.items.filter(isObj).filter((i) => typeof i.id === 'string').map((i) => ({
        id: i.id as string,
        variantId: typeof i.variantId === 'string' && variantIds.has(i.variantId) ? i.variantId : null,
        roomId: typeof i.roomId === 'string' ? i.roomId : null,
        category: BUDGET_CATEGORIES.some((c) => c.id === i.category) ? (i.category as BudgetCategory) : 'overig',
        description: str(i.description),
        amount: numOrNull(i.amount),
        priceStatus: priceStatus(i.priceStatus),
        paid: i.paid === true,
      }))
    : [];
  return { total: numOrNull(x.total, 0), contingencyPct: num(x.contingencyPct, d.contingencyPct, 0, 100), extraWastePct: num(x.extraWastePct, 0, 0, 100), items };
}

export function checkOrders(x: unknown): Record<string, OrderInfo> {
  const out: Record<string, OrderInfo> = {};
  if (!isObj(x)) return out;
  for (const [k, v] of Object.entries(x)) {
    if (!isObj(v)) continue;
    out[k] = {
      status: ORDER_STATUSES.some((s) => s.id === v.status) ? (v.status as OrderStatus) : 'bestellen',
      quantity: numOrNull(v.quantity, 0),
      checked: v.checked === true,
      deliveryDate: typeof v.deliveryDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.deliveryDate) ? v.deliveryDate : '',
      notes: str(v.notes),
      alternatives: Array.isArray(v.alternatives) ? v.alternatives.filter((a): a is string => typeof a === 'string') : [],
      priceStatus: v.priceStatus === 'schatting' ? 'schatting' : 'definitief',
    };
  }
  return out;
}
