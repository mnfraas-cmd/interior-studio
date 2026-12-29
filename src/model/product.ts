import type { Id, SurfaceFinish } from './types';

/**
 * Producten: echte, verkrijgbare meubels, verlichting en accessoires.
 *
 * Een product staat in de persoonlijke bibliotheek (los van projecten). Wordt het
 * in een woning geplaatst, dan krijgt het project een kopie van het product, zodat
 * een project op zichzelf staat bij exporteren en openen.
 */

export const PRODUCT_CATEGORIES = [
  { id: 'seating', label: 'Banken en fauteuils' },
  { id: 'tables', label: 'Tafels' },
  { id: 'chairs', label: 'Stoelen' },
  { id: 'storage', label: 'Kasten' },
  { id: 'tv', label: 'TV-meubels' },
  { id: 'beds', label: 'Bedden' },
  { id: 'lighting', label: 'Verlichting' },
  { id: 'rugs', label: 'Vloerkleden' },
  { id: 'curtains', label: 'Gordijnen' },
  { id: 'decor', label: 'Decoratie' },
  { id: 'kitchen', label: 'Keukens' },
  { id: 'sanitary', label: 'Sanitair' },
  { id: 'custom', label: 'Maatwerk' },
] as const;

export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number]['id'];

export type PhotoView = 'front' | 'side' | 'back' | 'top' | 'perspective' | 'detail';

export const PHOTO_VIEWS: { id: PhotoView; label: string }[] = [
  { id: 'front', label: 'Vooraanzicht' },
  { id: 'side', label: 'Zijaanzicht' },
  { id: 'back', label: 'Achteraanzicht' },
  { id: 'top', label: 'Bovenaanzicht' },
  { id: 'perspective', label: 'Perspectief' },
  { id: 'detail', label: 'Materiaaldetail' },
];

export interface ProductPhoto {
  assetId: Id;
  view: PhotoView;
  name: string;
  mimeType?: string;
  bytes?: number;
}

/**
 * Herkomst van het 3D-model. Bepaalt hoe het in de interface wordt benoemd:
 * - original: model van fabrikant of webshop;
 * - manual: zelf samengesteld (eigen model of maatwerk naar eigen ontwerp);
 * - simplified: vereenvoudigde basisvorm op basis van foto's en afmetingen;
 * - ai: in de toekomst gegenereerd uit foto's (image-to-3D);
 * - none: geen model, alleen een omhullend blok.
 */
export type ModelSource = 'original' | 'manual' | 'simplified' | 'ai' | 'none';

export const MODEL_SOURCE_LABELS: Record<ModelSource, { label: string; note: string }> = {
  original: { label: 'Origineel 3D-model', note: 'Model van de fabrikant of webshop' },
  manual: { label: 'Handmatig samengesteld', note: 'Eigen model of maatwerk naar eigen ontwerp' },
  simplified: { label: 'Vereenvoudigd model', note: 'Benadering op basis van afmetingen en foto’s; geen exacte reconstructie' },
  ai: { label: 'AI-gegenereerd', note: 'Uit foto’s gegenereerd; controleer vorm en maten' },
  none: { label: 'Geen model', note: 'Alleen de buitenmaten als blok' },
};

/** Fase 8: ook FBX, USDZ, STL, PLY, 3MF en Collada (DAE). */
export type ModelFormat = 'glb' | 'gltf' | 'obj' | 'fbx' | 'usdz' | 'stl' | 'ply' | '3mf' | 'dae';
export const MODEL_FORMATS: ModelFormat[] = ['glb', 'gltf', 'obj', 'fbx', 'usdz', 'dae', '3mf', 'stl', 'ply'];
/** Bestandskiezer: modellen plus bijbehorende bestanden (.mtl, .bin, texturen). */
export const MODEL_ACCEPT = '.glb,.gltf,.obj,.mtl,.bin,.fbx,.usdz,.dae,.3mf,.stl,.ply,.png,.jpg,.jpeg,.webp,.ktx2,.tga';

export interface ModelFile {
  assetId: Id;
  /** Oorspronkelijke bestandsnaam: nodig om verwijzingen tussen bestanden op te lossen. */
  name: string;
  mimeType?: string;
  bytes?: number;
}

/**
 * Hoe het geïmporteerde model op ware grootte wordt gezet.
 * Volgorde: rotatie (oriëntatie) → schaal → centreren in x/z en onderkant op y = 0.
 */
export interface ModelTransform {
  rotation: [number, number, number];
  scale: [number, number, number];
  /** Onderkant op vloerniveau en midden in het grondvlak. */
  alignToFloor: boolean;
}

export interface FileModel {
  kind: 'file';
  format: ModelFormat;
  mainFile: ModelFile;
  /** Alle bestanden: hoofdbestand, .bin, .mtl en texturen. */
  files: ModelFile[];
  transform: ModelTransform;
  /** Materiaalnamen uit het model; elk wordt een materiaalslot. */
  materialNames: string[];
}

export interface ParametricModel {
  kind: 'parametric';
  shape: ParametricShapeId;
  params: Record<string, number | string | boolean>;
}

/** Eigen ontwerp uit de maatwerkeditor (fase 5). */
export interface CustomModel {
  kind: 'custom';
  design: import('./custom').CustomDesign;
}

export type ProductModel = FileModel | ParametricModel | CustomModel;

export type ParametricShapeId =
  | 'sofa'
  | 'cornerSofa'
  | 'modularSofa'
  | 'armchair'
  | 'table'
  | 'chair'
  | 'cabinet'
  | 'rug'
  | 'lamp'
  | 'bed'
  | 'box';

/**
 * Een materiaalslot: een onderdeel dat later een eigen materiaal krijgt,
 * zoals frame, bekleding of poten.
 */
export interface MaterialSlot {
  id: string;
  name: string;
  color: string;
  finish: SurfaceFinish;
}

/** Welke velden automatisch zijn uitgelezen, zodat de interface dat kan tonen. */
export interface ProductProvenance {
  method: 'link' | 'photos' | 'model' | 'manual';
  readFields: string[];
  readAt: string | null;
}

export interface Product {
  id: Id;
  name: string;
  category: ProductCategory;
  brand: string;
  /** Artikelnummer van fabrikant of webshop (fase 7); leeg als onbekend. */
  sku: string;
  shop: string;
  url: string;
  /** Prijs in euro; null als onbekend. */
  price: number | null;
  currency: string;
  /** Werkelijke buitenmaten in meters; null als (nog) onbekend. */
  width: number | null;
  depth: number | null;
  height: number | null;
  color: string;
  material: string;
  notes: string;
  photos: ProductPhoto[];
  model: ProductModel | null;
  modelSource: ModelSource;
  slots: MaterialSlot[];
  favorite: boolean;
  provenance: ProductProvenance;
  createdAt: string;
  updatedAt: string;
}

export const categoryLabel = (id: ProductCategory) => PRODUCT_CATEGORIES.find((c) => c.id === id)?.label ?? id;

/** Alle bestanden waar een product naar verwijst. */
export function productAssetIds(p: Product): Id[] {
  const ids = p.photos.map((ph) => ph.assetId);
  if (p.model?.kind === 'file') ids.push(...p.model.files.map((f) => f.assetId));
  return [...new Set(ids)];
}

/** Verwijzingen naar alle bestanden van een product, voor de bestandslijst van een project. */
export function productAssetRefs(p: Product): import('./types').AssetRef[] {
  const refs: import('./types').AssetRef[] = p.photos.map((ph) => ({ id: ph.assetId, kind: 'photo' as const, name: ph.name, mimeType: ph.mimeType ?? 'image/jpeg', bytes: ph.bytes ?? 0 }));
  if (p.model?.kind === 'file') refs.push(...p.model.files.map((f) => ({ id: f.assetId, kind: 'model' as const, name: f.name, mimeType: f.mimeType ?? 'application/octet-stream', bytes: f.bytes ?? 0 })));
  return refs;
}

/** Heeft het product bruikbare afmetingen om te plaatsen? */
export const hasDimensions = (p: Product) => !!(p.width && p.depth && p.height);
