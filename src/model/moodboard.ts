import type { Id } from './types';

/**
 * Moodboards (fase 7). Coördinaten in bordpixels (A3 liggend = 1587 × 1123, 96 dpi).
 * De volgorde van `items` is de laagvolgorde: het laatste item ligt bovenop.
 */

export type BoardItemKind = 'image' | 'text' | 'color' | 'note' | 'shape';
export type BoardSourceKind = 'product' | 'material' | 'render' | 'upload';

export interface BoardItem {
  id: Id;
  kind: BoardItemKind;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  opacity: number;
  locked: boolean;
  groupId: Id | null;
  // Afbeelding
  assetId?: Id;
  /** Uitsnede als fractie van de afbeelding (0..1). */
  crop?: { x: number; y: number; w: number; h: number };
  /** Bewerkte versie zonder achtergrond (origineel blijft in assetId). */
  cutoutAssetId?: Id | null;
  source?: { kind: BoardSourceKind; id: Id | null; label: string };
  // Tekst en notitie
  text?: string;
  fontSize?: number;
  fontFamily?: 'sans' | 'serif';
  fontWeight?: 400 | 600;
  align?: 'left' | 'center' | 'right';
  color?: string;
  // Kleurvlak, notitie en vorm
  fill?: string;
  radius?: number;
  label?: string;
  shadow?: boolean;
}

export interface Moodboard {
  id: Id;
  name: string;
  variantId: Id | null;
  /** Ruimte (vloer-id) of null voor de hele woning. */
  roomId: Id | null;
  width: number;
  height: number;
  background: string;
  items: BoardItem[];
  palette: { color: string; label: string }[];
  createdAt: string;
  updatedAt: string;
}

export const BOARD_SIZES = [
  { id: 'a3l', label: 'A3 liggend', width: 1587, height: 1123 },
  { id: 'a3p', label: 'A3 staand', width: 1123, height: 1587 },
  { id: 'sq', label: 'Vierkant', width: 1400, height: 1400 },
  { id: 'wide', label: 'Breed 16:9', width: 1920, height: 1080 },
];

export function newMoodboard(id: Id, name: string, variantId: Id | null, roomId: Id | null): Moodboard {
  const now = new Date().toISOString();
  return { id, name, variantId, roomId, width: 1587, height: 1123, background: '#f4f1ec', items: [], palette: [], createdAt: now, updatedAt: now };
}

/** Bestanden waar een moodboard naar verwijst. */
export function boardAssetIds(b: Moodboard): Id[] {
  return [...new Set(b.items.flatMap((i) => [i.assetId, i.cutoutAssetId].filter((x): x is string => !!x)))];
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const num = (x: unknown, d: number, lo = -1e6, hi = 1e6) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d);
const hex = (x: unknown, d: string) => (typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x) ? x : d);
const KINDS: BoardItemKind[] = ['image', 'text', 'color', 'note', 'shape'];

function checkItem(x: unknown): BoardItem | null {
  if (!isObj(x) || typeof x.id !== 'string' || !KINDS.includes(x.kind as BoardItemKind)) return null;
  const it: BoardItem = {
    id: x.id,
    kind: x.kind as BoardItemKind,
    x: num(x.x, 0),
    y: num(x.y, 0),
    w: num(x.w, 100, 4),
    h: num(x.h, 100, 4),
    rotation: num(x.rotation, 0, -360, 360),
    opacity: num(x.opacity, 1, 0.05, 1),
    locked: x.locked === true,
    groupId: typeof x.groupId === 'string' ? x.groupId : null,
  };
  if (typeof x.assetId === 'string') it.assetId = x.assetId;
  if (typeof x.cutoutAssetId === 'string') it.cutoutAssetId = x.cutoutAssetId;
  if (isObj(x.crop)) it.crop = { x: num(x.crop.x, 0, 0, 1), y: num(x.crop.y, 0, 0, 1), w: num(x.crop.w, 1, 0.01, 1), h: num(x.crop.h, 1, 0.01, 1) };
  if (isObj(x.source) && ['product', 'material', 'render', 'upload'].includes(String(x.source.kind)))
    it.source = { kind: x.source.kind as BoardSourceKind, id: typeof x.source.id === 'string' ? x.source.id : null, label: typeof x.source.label === 'string' ? x.source.label : '' };
  if (typeof x.text === 'string') it.text = x.text;
  if (x.fontSize !== undefined) it.fontSize = num(x.fontSize, 24, 6, 400);
  if (x.fontFamily === 'serif' || x.fontFamily === 'sans') it.fontFamily = x.fontFamily;
  if (x.fontWeight === 600 || x.fontWeight === 400) it.fontWeight = x.fontWeight;
  if (x.align === 'left' || x.align === 'center' || x.align === 'right') it.align = x.align;
  if (x.color !== undefined) it.color = hex(x.color, '#2b2722');
  if (x.fill !== undefined) it.fill = hex(x.fill, '#ffffff');
  if (x.radius !== undefined) it.radius = num(x.radius, 0, 0, 1000);
  if (typeof x.label === 'string') it.label = x.label;
  if (typeof x.shadow === 'boolean') it.shadow = x.shadow;
  if (it.kind === 'image' && !it.assetId) return null;
  return it;
}

export function checkMoodboards(raw: unknown, variantIds: Set<string>): Moodboard[] {
  if (!Array.isArray(raw)) return [];
  const now = new Date().toISOString();
  return raw.filter(isObj).filter((b) => typeof b.id === 'string').map((b) => ({
    id: b.id as string,
    name: typeof b.name === 'string' ? b.name : 'Moodboard',
    variantId: typeof b.variantId === 'string' && variantIds.has(b.variantId) ? b.variantId : null,
    roomId: typeof b.roomId === 'string' ? b.roomId : null,
    width: num(b.width, 1587, 200, 8000),
    height: num(b.height, 1123, 200, 8000),
    background: hex(b.background, '#f4f1ec'),
    items: Array.isArray(b.items) ? b.items.map(checkItem).filter((i): i is BoardItem => !!i) : [],
    palette: Array.isArray(b.palette) ? b.palette.filter(isObj).map((p) => ({ color: hex(p.color, '#cccccc'), label: typeof p.label === 'string' ? p.label : '' })) : [],
    createdAt: typeof b.createdAt === 'string' ? b.createdAt : now,
    updatedAt: typeof b.updatedAt === 'string' ? b.updatedAt : now,
  }));
}
