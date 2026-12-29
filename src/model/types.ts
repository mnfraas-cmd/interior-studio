/**
 * Het datamodel van een project. Dit is de enige bron van waarheid:
 * de 2D- en 3D-weergave renderen allebei uit deze structuur.
 *
 * Alle lengtes zijn in meters. Hoeken in radialen.
 * Assenstelsel: X = breedte (oost), Y = hoogte (omhoog), Z = diepte (zuid).
 * In het bovenaanzicht loopt +Z naar beneden, net als de y-as van een plattegrond.
 */

export const SCHEMA_VERSION = 6;

export type Id = string;

export interface Vec2 {
  x: number;
  z: number;
}

export interface Floor {
  id: Id;
  name: string;
  /** Hoogte van de vloer boven het nulpunt. */
  elevation: number;
  /** Standaard verdiepingshoogte (vloer tot vloer). */
  height: number;
}

/**
 * Afwerking van één oppervlak. Voorbereid op materiaaltoewijzing:
 * de UV-coördinaten van wandvlakken en vloeren zijn in meters, dus een
 * materiaal met een textuur van 0,53 × 0,64 m herhaalt zich straks exact
 * iedere 64 cm, onafhankelijk van de grootte van het vlak.
 */
export interface SurfaceFinish {
  /** Verwijzing naar een materiaal in project.materials; null = standaardafwerking. */
  materialId: Id | null;
  /** Verschuiving van het patroon, in meters. */
  offsetU: number;
  offsetV: number;
  /** Draaiing van het patroon (of legrichting) in radialen, bovenop die van het materiaal. */
  rotation: number;
  /** Behang: positie van de eerste baannaad vanaf de linkerkant van het vlak (gezien vanaf de kijker). */
  stripStart?: number;
  /** Behang: patroon loopt door rondom hoeken (true) of begint per wand opnieuw (false). */
  continuous?: boolean;
  /** Fotobehang: linkeronderhoek op het vlak, in meters vanaf links en vanaf de vloer. */
  muralX?: number;
  muralY?: number;
  /** Fotobehang: proportionele schaalcorrectie (1 = werkelijke maat). */
  muralScale?: number;
}

interface ElementBase {
  id: Id;
  name: string;
  floorId: Id;
}

/**
 * Een rechthoekige ruimte uit fase 1. Blijft werken voor oude projecten en
 * kan worden omgezet naar losse muren en een vloer.
 */
export interface RoomElement extends ElementBase {
  type: 'room';
  position: Vec2;
  width: number;
  depth: number;
  height: number;
  wallThickness: number;
  floorThickness: number;
}

/** Een blok met werkelijke afmetingen (maatwerk of plaatsvervanger voor een product). */
export interface BlockElement extends ElementBase {
  type: 'block';
  position: Vec2;
  elevation: number;
  width: number;
  depth: number;
  height: number;
  rotation: number;
  color: string;
  /** Maatwerkobject: afwerking van alle zijden. */
  finish?: SurfaceFinish;
}

export type WallSide = 'left' | 'right';

/**
 * Een zelfstandige muur, vastgelegd door de hartlijn van a naar b.
 * 'left' is de zijde links van de looprichting a → b (normaal (-dz, dx)).
 * Uiteinden die samenvallen met andere muren sluiten automatisch aan.
 */
export interface WallElement extends ElementBase {
  type: 'wall';
  a: Vec2;
  b: Vec2;
  thickness: number;
  height: number;
  faces: Record<WallSide, SurfaceFinish>;
}

export type OpeningKind = 'door' | 'window' | 'passage';

/** Een deur, raam of doorgang in een muur. Snijdt een echte opening in de geometrie. */
export interface OpeningElement extends ElementBase {
  type: 'opening';
  wallId: Id;
  kind: OpeningKind;
  /** Afstand van het begin van de muur (punt a) tot het midden van de opening. */
  offset: number;
  width: number;
  height: number;
  /** Borstwering: hoogte van de onderkant boven de vloer. */
  sill: number;
  /** Scharnier aan de kant van punt b in plaats van a. */
  hingeAtEnd: boolean;
  /** Draait open naar de rechterzijde van de muur in plaats van de linker. */
  opensToRight: boolean;
  /** Raambekleding (fase 7); hoort bij de ontwerpvariant, niet bij de bouwkundige opening. */
  treatment?: import('./planning').WindowTreatment | null;
}

/** Een vloer met een vrije contour. */
export interface AreaElement extends ElementBase {
  type: 'area';
  points: Vec2[];
  finish: SurfaceFinish;
  /** Plafond boven deze ruimte (alleen zichtbaar als plafonds worden getoond). */
  ceiling?: SurfaceFinish;
}

/** Een maatlijn tussen twee punten. */
export interface DimensionElement extends ElementBase {
  type: 'dimension';
  a: Vec2;
  b: Vec2;
  /** Afstand van de maatlijn tot de gemeten lijn (links van a → b). */
  offset: number;
}

/** Een hulplijn, bijvoorbeeld een stippellijn uit een geïmporteerde plattegrond. */
export interface GuideElement extends ElementBase {
  type: 'guide';
  a: Vec2;
  b: Vec2;
  dashed: boolean;
  color: string;
}

/**
 * Een geplaatst product. De maten zijn standaard die van het product;
 * afwijken kan alleen na een expliciete keuze (sizeLocked = false).
 */
export interface FurnitureElement extends ElementBase {
  type: 'furniture';
  productId: Id;
  position: Vec2;
  /** Hoogte van de onderkant boven de vloer (bijvoorbeeld voor wandkasten of hanglampen). */
  elevation: number;
  /** Rotatie om de verticale as; de voorkant wijst bij 0 naar +z. */
  rotation: number;
  width: number;
  depth: number;
  height: number;
  sizeLocked: boolean;
  /** Per materiaalslot een eigen kleur of (later) materiaal. */
  slotOverrides: Record<string, SlotOverride>;
}

/**
 * Aanpassing van één materiaalslot van één geplaatst exemplaar. Leeg = het originele
 * productmateriaal. Alleen ingevulde velden wijken af.
 */
export interface SlotOverride {
  /** Kleur: tint over de originele textuur, of vervangt die als keepTexture = false. */
  color?: string;
  keepTexture?: boolean;
  roughness?: number;
  metalness?: number;
  /** Ander materiaal uit de materialenbibliotheek. */
  materialId?: Id | null;
}

export type DesignElement =
  | FurnitureElement
  | RoomElement
  | BlockElement
  | WallElement
  | OpeningElement
  | AreaElement
  | DimensionElement
  | GuideElement;
export type ElementType = DesignElement['type'];

/** Een plattegrond (afbeelding of PDF-pagina) als schaalvaste onderlegger. */
export interface Underlay {
  id: Id;
  floorId: Id;
  name: string;
  assetId: Id;
  sourceKind: 'image' | 'pdf';
  pixelWidth: number;
  pixelHeight: number;
  /** Middelpunt van de afbeelding in het grondvlak. */
  position: Vec2;
  rotation: number;
  metersPerPixel: number;
  opacity: number;
  locked: boolean;
  visible: boolean;
  calibrated: boolean;
}

export type AssetKind = 'underlay' | 'image' | 'photo' | 'texture' | 'model';

/** Verwijzing naar een binair bestand in de lokale opslag. */
export interface AssetRef {
  id: Id;
  kind: AssetKind;
  name: string;
  mimeType: string;
  bytes: number;
}

export interface ProjectSettings {
  displayUnit: 'mm' | 'cm' | 'm';
  gridSize: number;
  autosave: boolean;
  /** Overgangsprofielen tonen in deuropeningen waar twee verschillende vloeren samenkomen (fase 6B). */
  transitionProfiles?: boolean;
}

export interface Project {
  /** Kopieën van de geplaatste producten (zie model/product.ts). */
  products: import('./product').Product[];
  /** Materialen (fase 4). */
  materials: import('./materials').Material[];
  schemaVersion: number;
  id: Id;
  name: string;
  createdAt: string;
  updatedAt: string;
  floors: Floor[];
  elements: DesignElement[];
  underlays: Underlay[];
  assets: AssetRef[];
  settings: ProjectSettings;
  /** Lampen (fase 6C). */
  lights: import('./lighting').LightElement[];
  /** Opgeslagen camerastandpunten (fase 6C). */
  cameras: import('./lighting').SavedCamera[];
  /** Daglicht: oriëntatie, datum en tijd (fase 6C). */
  sun: import('./lighting').SunSettings;
  /** Ontwerpvarianten (fase 7). De actieve variant staat in elements/lights/cameras. */
  variants: import('./variants').DesignVariant[];
  activeVariantId: Id;
  /** Opgeslagen renders (fase 7). */
  renders: import('./planning').SavedRender[];
  moodboards: import('./moodboard').Moodboard[];
  budget: import('./planning').BudgetSettings;
  /** Bestelgegevens per regel van de boodschappenlijst (sleutel: product + uitvoering). */
  orders: Record<string, import('./planning').OrderInfo>;
  /** Fase 8D: wat de AI niet mag veranderen (vergrendelde producten en oppervlakken). */
  aiLocks?: AiLocks;
}

export interface AiLocks {
  /** Geplaatste producten die de AI niet mag verplaatsen, vervangen of verwijderen. */
  elementIds: Id[];
  /** Oppervlakken (targetKey) waarvan de AI het materiaal niet mag veranderen. */
  surfaceKeys: string[];
}

export function emptyFinish(): SurfaceFinish {
  return { materialId: null, offsetU: 0, offsetV: 0, rotation: 0, stripStart: 0, continuous: false, muralX: 0, muralY: 0, muralScale: 1 };
}

/** Vult ontbrekende velden van een afwerking aan (oudere projecten). */
export function normalizeFinish(f: Partial<SurfaceFinish> | undefined | null): SurfaceFinish {
  return { ...emptyFinish(), ...(f ?? {}) };
}
