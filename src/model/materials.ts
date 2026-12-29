import type { Id } from './types';

/**
 * Materialen op ware grootte (fase 4).
 *
 * Een materiaal staat in de persoonlijke materialenbibliotheek. Wordt het in een
 * project gebruikt, dan krijgt het project een kopie (net als producten), zodat
 * een project op zichzelf staat bij exporteren en openen.
 *
 * Alle maten in meters. Onbekende maten zijn null: er wordt nooit een maat verzonnen.
 */

export const MATERIAL_CATEGORIES = [
  { id: 'wallpaper', label: 'Behang' },
  { id: 'mural', label: 'Fotobehang' },
  { id: 'paint', label: 'Muurverf' },
  { id: 'wood', label: 'Massief hout' },
  { id: 'parquet', label: 'Parket' },
  { id: 'vinyl', label: 'PVC' },
  { id: 'laminate', label: 'Laminaat' },
  { id: 'tile', label: 'Tegels' },
  { id: 'stone', label: 'Natuursteen' },
  { id: 'concrete', label: 'Beton' },
  { id: 'plaster', label: 'Stuc en pleister' },
  { id: 'veneer', label: 'Houtfineer' },
  { id: 'upholstery', label: 'Meubelstoffen' },
  { id: 'velvet', label: 'Fluweel' },
  { id: 'linen', label: 'Linnen' },
  { id: 'boucle', label: 'Bouclé' },
  { id: 'leather', label: 'Leer' },
  { id: 'curtain', label: 'Gordijnstoffen' },
  { id: 'carpet', label: 'Tapijt' },
  { id: 'rug', label: 'Vloerkleden' },
  { id: 'metal', label: 'Metaal' },
  { id: 'glass', label: 'Glas' },
  { id: 'other', label: 'Overige materialen' },
] as const;

export type MaterialCategory = (typeof MATERIAL_CATEGORIES)[number]['id'];

/** Categorieën die als planken of tegels worden gelegd (vloerwizard, legpatroon). */
export const PLANK_CATEGORIES: MaterialCategory[] = ['wood', 'parquet', 'vinyl', 'laminate'];
export const TILE_CATEGORIES: MaterialCategory[] = ['tile', 'stone'];
/** Stoffen: zachte glans (sheen) en geen legpatroon. */
export const FABRIC_CATEGORIES: MaterialCategory[] = ['upholstery', 'velvet', 'linen', 'boucle', 'leather', 'curtain'];
export const materialCategoryLabel = (id: MaterialCategory) => MATERIAL_CATEGORIES.find((c) => c.id === id)?.label ?? id;

/**
 * Rol van een afbeelding. Alleen een 'texture' wordt op een oppervlak gelegd.
 * Een sfeerfoto (behang op een bestaande muur) is géén bruikbare textuur.
 */
export type ImageRole = 'texture' | 'swatch' | 'product' | 'ambiance' | 'photo';

export const IMAGE_ROLES: { id: ImageRole; label: string; note: string }[] = [
  { id: 'texture', label: 'Textuur', note: 'Recht van voren, één herhaling op ware grootte; wordt op het oppervlak gelegd' },
  { id: 'swatch', label: 'Materiaalstaal', note: 'Foto of scan van een staal; bruikbaar als bron voor de textuur' },
  { id: 'product', label: 'Productfoto', note: 'Foto van de webshop; ter informatie' },
  { id: 'ambiance', label: 'Sfeerfoto', note: 'Materiaal in een interieur; niet bruikbaar als textuur' },
  { id: 'photo', label: 'Eigen foto', note: 'Eigen foto; met de textuureditor om te zetten naar een textuur' },
];

export interface MaterialImage {
  assetId: Id;
  role: ImageRole;
  name: string;
  mimeType?: string;
  bytes?: number;
}

/** Bewerkingen in de textuureditor. De originele afbeelding blijft altijd bewaard. */
export interface TextureEdits {
  /** Vier hoekpunten in de bronafbeelding (0..1), linksboven met de klok mee: uitsnede met perspectiefcorrectie. */
  quad: [number, number][];
  /** Aantal kwartslagen met de klok mee (0..3). */
  rotation: number;
  flipX: boolean;
  flipY: boolean;
  brightness: number; // -0,3..0,3
  contrast: number; // -0,3..0,3
  saturation: number; // -0,5..0,5
  hue: number; // graden, -30..30
}

export const DEFAULT_EDITS: TextureEdits = {
  quad: [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ],
  rotation: 0,
  flipX: false,
  flipY: false,
  brightness: 0,
  contrast: 0,
  saturation: 0,
  hue: 0,
};

/** De textuur die op het oppervlak komt: één herhaling met haar werkelijke afmetingen. */
export interface TextureSpec {
  /** Bewerkte afbeelding die wordt weergegeven. */
  assetId: Id;
  /** Originele afbeelding (blijft altijd bewaard). */
  sourceAssetId: Id;
  /** Werkelijke breedte en hoogte van de textuur in meters; null = onbekend. */
  width: number | null;
  height: number | null;
  edits: TextureEdits;
  pixelWidth: number;
  pixelHeight: number;
}

export type PbrMapKind = 'normal' | 'roughness' | 'metalness' | 'ao' | 'height' | 'alpha';

/** Technische texturen hebben dezelfde fysieke maat als de basistextuur. */
export type PbrMaps = Partial<Record<PbrMapKind, { assetId: Id; name: string; mimeType?: string; bytes?: number; origin?: 'bestand' | 'geschat' }>>;
/** 'bestand' = aangeleverde kaart (fabrikant of eigen bestand); 'geschat' = lokaal afgeleid uit één foto (Material Studio). */

export type Gloss = 'mat' | 'zijdemat' | 'zijdeglans' | 'hoogglans';

export const GLOSS_ROUGHNESS: Record<Gloss, number> = { mat: 0.92, zijdemat: 0.7, zijdeglans: 0.45, hoogglans: 0.15 };
export const GLOSS_LABELS: Record<Gloss, string> = { mat: 'Mat', zijdemat: 'Zijdemat', zijdeglans: 'Zijdeglans', hoogglans: 'Hoogglans' };

export interface SurfaceProps {
  gloss: Gloss | null;
  roughness: number;
  metalness: number;
  /** Sterkte van reliëf (normal map of structuur), 0..2. */
  relief: number;
  opacity: number;
  /** Doorzichtigheid voor glas (0..1). */
  transmission: number;
  /** Displacement-schaal in meters; 0 = uit. */
  displacement: number;
  /** Glans van stof die met de kijkhoek verandert (fluweel, velours), 0..1. */
  sheen: number;
  sheenRoughness: number;
  /** Laklaag (gelakt hout, geglazuurde tegel), 0..1. */
  clearcoat: number;
  /** Brekingsindex (glas ≈ 1,5). */
  ior: number;
  /** Waar komen deze eigenschappen vandaan? 'geschat' = standaardwaarde, niet van de fabrikant. */
  propertySource: 'fabrikant' | 'eigen' | 'geschat';
}

export const PROPERTY_SOURCE_LABELS = { fabrikant: 'Opgave fabrikant', eigen: 'Zelf ingesteld', geschat: 'Geschat (standaardwaarde)' } as const;

export type WallpaperKind = 'pattern' | 'strip' | 'panel';
export type WallpaperMatch = 'straight' | 'offset' | 'free';

export interface WallpaperSpec {
  /** Herhalend patroon, afbeelding van één baan, of niet-herhalend paneel. */
  kind: WallpaperKind;
  rollWidth: number | null;
  rollLength: number | null;
  /** Verticaal patroonrapport. */
  patternRepeat: number | null;
  /** Horizontale herhaling. */
  horizontalRepeat: number | null;
  match: WallpaperMatch;
  /** Verspringing tussen opeenvolgende banen (bijv. 0,32 m bij rapport 0,64). */
  offset: number;
  direction: 'vertical' | 'horizontal';
}

export interface MuralSpec {
  totalWidth: number | null;
  totalHeight: number | null;
  panelWidth: number | null;
}

export type LayoutPattern = 'straight' | 'half' | 'herringbone' | 'chevron' | 'diagonal' | 'random' | 'basket';

export const LAYOUT_PATTERNS: { id: LayoutPattern; label: string; for: ('tile' | 'plank')[] }[] = [
  { id: 'straight', label: 'Recht', for: ['tile', 'plank'] },
  { id: 'half', label: 'Halfsteens', for: ['tile', 'plank'] },
  { id: 'herringbone', label: 'Visgraat', for: ['tile', 'plank'] },
  { id: 'chevron', label: 'Hongaarse punt', for: ['plank'] },
  { id: 'diagonal', label: 'Diagonaal', for: ['tile', 'plank'] },
  { id: 'random', label: 'Wildverband', for: ['plank'] },
  { id: 'basket', label: 'Blokverband', for: ['tile', 'plank'] },
];

/** Tegels en planken: elk element is een eigen eenheid met voeg en variatie. */
export interface LayoutSpec {
  unit: 'tile' | 'plank';
  /** Breedte en lengte van één tegel of plank. */
  width: number;
  length: number;
  joint: number;
  jointColor: string;
  pattern: LayoutPattern;
  /** Legrichting in radialen. */
  angle: number;
  /** Vellingkant (breedte in meters); 0 = geen. */
  bevel: number;
  /** Kleurvariatie tussen tegels/planken (0..1). */
  colorVariation: number;
  /** Extra kleuren (voor meerkleurige tegelvloeren). */
  colors: string[];
  /** Texturen per tegel of plank; elke eenheid kiest er reproduceerbaar één. */
  variants: { assetId: Id; name: string; mimeType?: string; bytes?: number }[];
  /** Vaste startwaarde voor de variatie: het patroon verandert niet bij iedere weergave. */
  seed: number;
}

export type PaintStructure = 'glad' | 'kalkverf' | 'stuc' | 'beton' | 'linnen';
export type ColorRef = { system: 'RAL' | 'NCS' | 'merk' | 'anders'; code: string };

export interface PaintSpec {
  structure: PaintStructure;
  colorRefs: ColorRef[];
  /** Dekking in m² per liter; null = onbekend. */
  coverage: number | null;
  coats: number;
}

export type PriceUnit = 'roll' | 'm2' | 'liter' | 'piece' | 'm' | 'package';
export const PRICE_UNIT_LABELS: Record<PriceUnit, string> = { roll: 'per rol', m2: 'per m²', liter: 'per liter', piece: 'per stuk', m: 'per meter', package: 'per pak' };

export interface Material {
  id: Id;
  name: string;
  category: MaterialCategory;
  brand: string;
  manufacturer: string;
  shop: string;
  url: string;
  sku: string;
  price: number | null;
  priceUnit: PriceUnit;
  /** Inhoud van een pak (m² of liter); null = onbekend. */
  packageSize: number | null;
  /** Basiskleur (HEX). Bij verf de verfkleur. */
  color: string;
  images: MaterialImage[];
  texture: TextureSpec | null;
  pbr: PbrMaps;
  surface: SurfaceProps;
  wallpaper: WallpaperSpec | null;
  mural: MuralSpec | null;
  layout: LayoutSpec | null;
  paint: PaintSpec | null;
  favorite: boolean;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export const DEFAULT_SURFACE: SurfaceProps = { gloss: null, roughness: 0.8, metalness: 0, relief: 1, opacity: 1, transmission: 0, displacement: 0, sheen: 0, sheenRoughness: 0.5, clearcoat: 0, ior: 1.5, propertySource: 'geschat' };

/** Alle bestanden waar een materiaal naar verwijst. */
export function materialAssetRefs(m: Material): import('./types').AssetRef[] {
  const refs: import('./types').AssetRef[] = [];
  const add = (id: Id, name: string, mimeType = 'image/png', bytes = 0) => {
    if (!refs.some((r) => r.id === id)) refs.push({ id, kind: 'texture', name, mimeType, bytes });
  };
  for (const img of m.images) add(img.assetId, img.name, img.mimeType, img.bytes);
  if (m.texture) {
    add(m.texture.assetId, `${m.name} textuur`);
    add(m.texture.sourceAssetId, `${m.name} origineel`);
  }
  for (const map of Object.values(m.pbr)) if (map) add(map.assetId, map.name, map.mimeType, map.bytes);
  for (const v of m.layout?.variants ?? []) add(v.assetId, v.name, v.mimeType, v.bytes);
  return refs;
}

/** Een materiaal kan alleen op schaal worden getoond als de textuurmaat bekend is (of als er geen textuur is). */
export function textureScaleKnown(m: Material): boolean {
  if (m.layout) return m.layout.width > 0 && m.layout.length > 0;
  if (m.category === 'mural') return !!(m.mural?.totalWidth && m.mural.totalHeight);
  if (!m.texture) return true;
  return !!(m.texture.width && m.texture.height);
}

/** Effectieve textuurmaat, voor behang aangevuld vanuit rolbreedte en rapport waar dat eenduidig is. */
export function textureSize(m: Material): { width: number; height: number } | null {
  if (!m.texture) return null;
  if (m.texture.width && m.texture.height) return { width: m.texture.width, height: m.texture.height };
  return null;
}
