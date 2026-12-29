import { createId } from '../core/ids';
import {
  DEFAULT_EDITS,
  DEFAULT_SURFACE,
  IMAGE_ROLES,
  LAYOUT_PATTERNS,
  MATERIAL_CATEGORIES,
  PLANK_CATEGORIES,
  TILE_CATEGORIES,
  PRICE_UNIT_LABELS,
  type ColorRef,
  type Gloss,
  type LayoutSpec,
  type Material,
  type MaterialCategory,
  type MaterialImage,
  type PaintSpec,
  type PbrMaps,
  type PriceUnit,
  type SurfaceProps,
  type TextureEdits,
  type TextureSpec,
  type WallpaperSpec,
} from './materials';

/**
 * Validatie en aanmaak van materialen. Onbekende of foute velden worden leeg (null), nooit geraden.
 */

type Raw = Record<string, unknown>;
const isObj = (x: unknown): x is Raw => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (x: unknown) => (typeof x === 'string' ? x : '');
const num = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
const posOrNull = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : null);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const HEX = /^#[0-9a-f]{6}$/i;
const hex = (x: unknown, d: string) => (typeof x === 'string' && HEX.test(x) ? x.toLowerCase() : d);

/** Standaard categorie-instellingen voor een nieuw materiaal. Er worden geen productmaten ingevuld. */
export function newMaterial(category: MaterialCategory, name = ''): Material {
  const now = new Date().toISOString();
  const m: Material = {
    id: createId('mat'),
    name,
    category,
    brand: '',
    manufacturer: '',
    shop: '',
    url: '',
    sku: '',
    price: null,
    priceUnit: defaultPriceUnit(category),
    packageSize: null,
    color: '#d8d4cc',
    images: [],
    texture: null,
    pbr: {},
    surface: { ...DEFAULT_SURFACE, ...surfaceDefaults(category) },
    wallpaper: null,
    mural: null,
    layout: null,
    paint: null,
    favorite: false,
    notes: '',
    createdAt: now,
    updatedAt: now,
  };
  if (category === 'wallpaper') m.wallpaper = { kind: 'pattern', rollWidth: null, rollLength: null, patternRepeat: null, horizontalRepeat: null, match: 'straight', offset: 0, direction: 'vertical' };
  if (category === 'mural') m.mural = { totalWidth: null, totalHeight: null, panelWidth: null };
  if (category === 'paint') m.paint = { structure: 'glad', colorRefs: [], coverage: null, coats: 2 };
  if (TILE_CATEGORIES.includes(category)) m.layout = newLayout('tile');
  if (PLANK_CATEGORIES.includes(category)) m.layout = newLayout('plank');
  return m;
}

/** Een legpatroon zonder maten: de gebruiker vult tegel- of plankmaat zelf in. */
export function newLayout(unit: 'tile' | 'plank'): LayoutSpec {
  return {
    unit,
    width: 0,
    length: 0,
    joint: unit === 'tile' ? 0.003 : 0,
    jointColor: unit === 'tile' ? '#b9b4ab' : '#3a3026',
    pattern: unit === 'tile' ? 'straight' : 'random',
    angle: 0,
    bevel: 0,
    colorVariation: unit === 'plank' ? 0.4 : 0.1,
    colors: [],
    variants: [],
    seed: Math.floor(Math.random() * 100000),
  };
}

function defaultPriceUnit(c: MaterialCategory): PriceUnit {
  if (c === 'wallpaper') return 'roll';
  if (c === 'paint') return 'liter';
  if (c === 'mural') return 'piece';
  return 'm2';
}

function surfaceDefaults(c: MaterialCategory): Partial<SurfaceProps> {
  switch (c) {
    case 'paint':
      return { gloss: 'mat', roughness: 0.92 };
    case 'metal':
      return { roughness: 0.35, metalness: 1 };
    case 'glass':
      return { roughness: 0.05, opacity: 1, transmission: 0.95, ior: 1.5 };
    case 'tile':
      return { roughness: 0.4, clearcoat: 0.3 };
    case 'stone':
      return { roughness: 0.45 };
    case 'veneer':
      return { roughness: 0.55, clearcoat: 0.25 };
    case 'vinyl':
      return { roughness: 0.6, clearcoat: 0.1 };
    case 'upholstery':
      return { roughness: 0.95, sheen: 0.6, sheenRoughness: 0.45 };
    case 'curtain':
      return { roughness: 0.95, sheen: 0.3, sheenRoughness: 0.6 };
    case 'carpet':
    case 'rug':
      return { roughness: 0.98, sheen: 0.2, sheenRoughness: 0.8 };
    case 'velvet':
      return { roughness: 0.9, sheen: 1, sheenRoughness: 0.3 };
    case 'linen':
      return { roughness: 0.95, sheen: 0.15, sheenRoughness: 0.8 };
    case 'boucle':
      return { roughness: 0.98, sheen: 0.25, sheenRoughness: 0.9, relief: 1.6 };
    case 'leather':
      return { roughness: 0.55, sheen: 0.1, sheenRoughness: 0.5, clearcoat: 0.15 };
    case 'parquet':
    case 'wood':
      return { roughness: 0.55, clearcoat: 0.2 };
    case 'laminate':
      return { roughness: 0.5, clearcoat: 0.15 };
    case 'concrete':
      return { roughness: 0.9, relief: 1.2 };
    case 'plaster':
      return { roughness: 0.88, relief: 0.8 };
    default:
      return {};
  }
}

const ROLES = IMAGE_ROLES.map((r) => r.id);

function image(x: unknown): MaterialImage | null {
  if (!isObj(x) || !str(x.assetId)) return null;
  return { assetId: str(x.assetId), role: ROLES.includes(x.role as never) ? (x.role as MaterialImage['role']) : 'photo', name: str(x.name) || 'Afbeelding', mimeType: str(x.mimeType) || undefined, bytes: typeof x.bytes === 'number' ? x.bytes : undefined };
}

function edits(x: unknown): TextureEdits {
  if (!isObj(x)) return structuredClone(DEFAULT_EDITS);
  const quad = Array.isArray(x.quad) && x.quad.length === 4 && x.quad.every((p) => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n)))
    ? (x.quad as [number, number][]).map(([a, b]) => [clamp(a, 0, 1), clamp(b, 0, 1)] as [number, number])
    : structuredClone(DEFAULT_EDITS.quad);
  return {
    quad,
    rotation: ((Math.round(num(x.rotation, 0)) % 4) + 4) % 4,
    flipX: !!x.flipX,
    flipY: !!x.flipY,
    brightness: clamp(num(x.brightness, 0), -0.3, 0.3),
    contrast: clamp(num(x.contrast, 0), -0.3, 0.3),
    saturation: clamp(num(x.saturation, 0), -0.5, 0.5),
    hue: clamp(num(x.hue, 0), -30, 30),
  };
}

function texture(x: unknown): TextureSpec | null {
  if (!isObj(x) || !str(x.assetId)) return null;
  return {
    assetId: str(x.assetId),
    sourceAssetId: str(x.sourceAssetId) || str(x.assetId),
    width: posOrNull(x.width),
    height: posOrNull(x.height),
    edits: edits(x.edits),
    pixelWidth: posOrNull(x.pixelWidth) ?? 1,
    pixelHeight: posOrNull(x.pixelHeight) ?? 1,
  };
}

function pbr(x: unknown): PbrMaps {
  const out: PbrMaps = {};
  if (!isObj(x)) return out;
  for (const k of ['normal', 'roughness', 'metalness', 'ao', 'height', 'alpha'] as const) {
    const v = x[k];
    if (isObj(v) && str(v.assetId)) out[k] = { assetId: str(v.assetId), name: str(v.name) || k, mimeType: str(v.mimeType) || undefined, bytes: typeof v.bytes === 'number' ? v.bytes : undefined, ...(v.origin === 'geschat' || v.origin === 'bestand' ? { origin: v.origin } : {}) };
  }
  return out;
}

const GLOSSES: Gloss[] = ['mat', 'zijdemat', 'zijdeglans', 'hoogglans'];

function surface(x: unknown, c: MaterialCategory): SurfaceProps {
  const d = { ...DEFAULT_SURFACE, ...surfaceDefaults(c) };
  if (!isObj(x)) return d;
  return {
    gloss: GLOSSES.includes(x.gloss as Gloss) ? (x.gloss as Gloss) : null,
    roughness: clamp(num(x.roughness, d.roughness), 0, 1),
    metalness: clamp(num(x.metalness, d.metalness), 0, 1),
    relief: clamp(num(x.relief, d.relief), 0, 2),
    opacity: clamp(num(x.opacity, d.opacity), 0.05, 1),
    transmission: clamp(num(x.transmission, d.transmission), 0, 1),
    displacement: clamp(num(x.displacement, 0), 0, 0.02),
    sheen: clamp(num(x.sheen, d.sheen), 0, 1),
    sheenRoughness: clamp(num(x.sheenRoughness, d.sheenRoughness), 0.05, 1),
    clearcoat: clamp(num(x.clearcoat, d.clearcoat), 0, 1),
    ior: clamp(num(x.ior, d.ior), 1, 2.4),
    propertySource: x.propertySource === 'fabrikant' || x.propertySource === 'eigen' ? x.propertySource : 'geschat',
  };
}

function wallpaper(x: unknown): WallpaperSpec | null {
  if (!isObj(x)) return null;
  return {
    kind: ['pattern', 'strip', 'panel'].includes(String(x.kind)) ? (x.kind as WallpaperSpec['kind']) : 'pattern',
    rollWidth: posOrNull(x.rollWidth),
    rollLength: posOrNull(x.rollLength),
    patternRepeat: posOrNull(x.patternRepeat),
    horizontalRepeat: posOrNull(x.horizontalRepeat),
    match: ['straight', 'offset', 'free'].includes(String(x.match)) ? (x.match as WallpaperSpec['match']) : 'straight',
    offset: Math.max(0, num(x.offset, 0)),
    direction: x.direction === 'horizontal' ? 'horizontal' : 'vertical',
  };
}

function layout(x: unknown): LayoutSpec | null {
  if (!isObj(x)) return null;
  const unit = x.unit === 'plank' ? 'plank' : 'tile';
  const patterns = LAYOUT_PATTERNS.filter((p) => p.for.includes(unit)).map((p) => p.id);
  return {
    unit,
    width: Math.max(0, num(x.width, 0)),
    length: Math.max(0, num(x.length, 0)),
    joint: clamp(num(x.joint, 0), 0, 0.05),
    jointColor: hex(x.jointColor, '#b9b4ab'),
    pattern: patterns.includes(x.pattern as never) ? (x.pattern as LayoutSpec['pattern']) : 'straight',
    angle: num(x.angle, 0),
    bevel: clamp(num(x.bevel, 0), 0, 0.01),
    colorVariation: clamp(num(x.colorVariation, 0), 0, 1),
    colors: Array.isArray(x.colors) ? x.colors.filter((c): c is string => typeof c === 'string' && HEX.test(c)).slice(0, 8) : [],
    variants: Array.isArray(x.variants)
      ? x.variants.filter(isObj).filter((v) => str(v.assetId)).slice(0, 4).map((v) => ({ assetId: str(v.assetId), name: str(v.name) || 'Variant', mimeType: str(v.mimeType) || undefined, bytes: typeof v.bytes === 'number' ? v.bytes : undefined }))
      : [],
    seed: Math.round(num(x.seed, 1)),
  };
}

function paint(x: unknown): PaintSpec | null {
  if (!isObj(x)) return null;
  const refs: ColorRef[] = Array.isArray(x.colorRefs)
    ? x.colorRefs.filter(isObj).map((r) => ({ system: (['RAL', 'NCS', 'merk', 'anders'].includes(String(r.system)) ? r.system : 'anders') as ColorRef['system'], code: str(r.code) })).filter((r) => r.code)
    : [];
  return {
    structure: ['glad', 'kalkverf', 'stuc', 'beton', 'linnen'].includes(String(x.structure)) ? (x.structure as PaintSpec['structure']) : 'glad',
    colorRefs: refs,
    coverage: posOrNull(x.coverage),
    coats: clamp(Math.round(num(x.coats, 2)), 1, 5),
  };
}

export function checkMaterial(x: unknown): Material | string {
  if (!isObj(x) || !str(x.id)) return 'materiaal zonder id';
  const category = MATERIAL_CATEGORIES.some((c) => c.id === x.category) ? (x.category as MaterialCategory) : 'other';
  const now = new Date().toISOString();
  const mural = isObj(x.mural) ? { totalWidth: posOrNull(x.mural.totalWidth), totalHeight: posOrNull(x.mural.totalHeight), panelWidth: posOrNull(x.mural.panelWidth) } : null;
  return {
    id: str(x.id),
    name: str(x.name) || 'Naamloos materiaal',
    category,
    brand: str(x.brand),
    manufacturer: str(x.manufacturer),
    shop: str(x.shop),
    url: str(x.url),
    sku: str(x.sku),
    price: typeof x.price === 'number' && Number.isFinite(x.price) && x.price >= 0 ? x.price : null,
    priceUnit: Object.keys(PRICE_UNIT_LABELS).includes(String(x.priceUnit)) ? (x.priceUnit as PriceUnit) : defaultPriceUnit(category),
    packageSize: posOrNull(x.packageSize),
    color: hex(x.color, '#d8d4cc'),
    images: Array.isArray(x.images) ? x.images.map(image).filter((i): i is MaterialImage => !!i) : [],
    texture: texture(x.texture),
    pbr: pbr(x.pbr),
    surface: surface(x.surface, category),
    wallpaper: wallpaper(x.wallpaper) ?? (category === 'wallpaper' ? newMaterial('wallpaper').wallpaper : null),
    mural: mural ?? (category === 'mural' ? { totalWidth: null, totalHeight: null, panelWidth: null } : null),
    layout: layout(x.layout),
    paint: paint(x.paint),
    favorite: !!x.favorite,
    notes: str(x.notes),
    createdAt: str(x.createdAt) || now,
    updatedAt: str(x.updatedAt) || now,
  };
}
