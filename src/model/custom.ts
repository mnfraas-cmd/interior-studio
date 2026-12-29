import { createId } from '../core/ids';

/**
 * Maatwerk en meubelontwerp (fase 5).
 *
 * Een ontwerp bestaat uit onderdelen (platen, blokken, cilinders, afgeronde vormen en
 * geëxtrudeerde veelhoeken) in meubelcoördinaten, in meters:
 *   x = breedte (links → rechts, gezien van voren), y = hoogte vanaf de vloer, z = diepte
 *   (voorkant naar +z). De achterkant ligt op z = −diepte/2, zodat een kast tegen een muur
 *   kan staan.
 *
 * Een ontwerp is óf een configurator (parameters → onderdelen, steeds opnieuw berekend),
 * óf vrij (de onderdelen zelf zijn de bron). Een configurator kun je ‘losmaken’ naar vrij.
 */

export type PartShape = 'box' | 'panel' | 'cylinder' | 'rounded' | 'extrude';

export type PartRole = 'body' | 'shelf' | 'front' | 'glass' | 'back' | 'top' | 'base' | 'handle' | 'cushion' | 'free';

export const PART_ROLES: { id: PartRole; label: string }[] = [
  { id: 'body', label: 'Korpus' },
  { id: 'front', label: 'Fronten' },
  { id: 'shelf', label: 'Legplanken' },
  { id: 'top', label: 'Bovenblad' },
  { id: 'back', label: 'Achterwand' },
  { id: 'base', label: 'Sokkel en poten' },
  { id: 'handle', label: 'Grepen' },
  { id: 'glass', label: 'Glas' },
  { id: 'cushion', label: 'Kussen' },
];

export const SHAPE_LABELS: Record<PartShape, string> = { box: 'Blok', panel: 'Plaat', cylinder: 'Cilinder', rounded: 'Afgerond blok', extrude: 'Vrije vorm (geëxtrudeerd)' };

export type Grain = 'horizontal' | 'vertical';

export interface CustomPart {
  id: string;
  name: string;
  shape: PartShape;
  role: PartRole;
  /** Buitenmaten van het onderdeel vóór draaien: [breedte x, hoogte y, diepte z]. */
  size: [number, number, number];
  /** Middelpunt van het onderdeel. */
  position: [number, number, number];
  /** Draaiing om de verticale as, in radialen. */
  rotationY: number;
  /** Gespiegeld in de breedte (zinvol bij vrije vormen). */
  mirror: boolean;
  /** Hoekradius voor afgeronde blokken. */
  radius: number;
  /** Grondvlak van een vrije vorm: punten (x, z) in meters rond het middelpunt. */
  polygon: [number, number][];
  materialId: string | null;
  color: string;
  /** Houtnerfrichting op het onderdeel. */
  grain: Grain;
  groupId: string | null;
}

export type CompartmentType = 'open' | 'shelves' | 'door' | 'glassDoor' | 'slidingDoor' | 'drawers' | 'void';

export const COMPARTMENT_LABELS: Record<CompartmentType, string> = {
  open: 'Open vak',
  shelves: 'Open met legplanken',
  door: 'Draaideur',
  glassDoor: 'Glasdeur',
  slidingDoor: 'Schuifdeuren',
  drawers: 'Lades',
  void: 'Uitsparing (doorkijk)',
};

export interface Compartment {
  id: string;
  /** Hoogte in meters (wordt bij afwijkende totaalhoogte naar verhouding aangepast). */
  height: number;
  type: CompartmentType;
  /** Legplanken in het vak (ook achter een deur). */
  shelves: number;
  drawers: number;
  hinge: 'left' | 'right';
}

export interface CabinetModule {
  id: string;
  width: number;
  /** Afwijkende diepte; null = de diepte van de kast. */
  depth: number | null;
  kind: 'cabinet' | 'gap';
  /** Uitsparing onder de module (bijv. voor een radiator of plint), in meters. */
  raise: number;
  /** Doorgang: kastdeel boven de doorgang, vanaf `bridgeBottom`. */
  bridge: boolean;
  bridgeBottom: number;
  compartments: Compartment[];
}

export type Handle = 'bar' | 'knob' | 'groove' | 'none';
export const HANDLE_LABELS: Record<Handle, string> = { bar: 'Staafgreep', knob: 'Knop', groove: 'Greeploos (greeplijst)', none: 'Greeploos (tip-on)' };

export interface CabinetConfig {
  kind: 'cabinet';
  height: number;
  depth: number;
  board: number;
  back: boolean;
  backThickness: number;
  top: { enabled: boolean; thickness: number; overhang: number };
  base: { kind: 'none' | 'plinth' | 'legs'; height: number; inset: number };
  handle: Handle;
  frontThickness: number;
  modules: CabinetModule[];
  /** Bovenkasten (keuken): rij boven de onderkasten, tegen de muur. */
  upper: { enabled: boolean; bottom: number; height: number; depth: number };
  /** Zitkussen bovenop (zitbank). */
  cushion: { enabled: boolean; thickness: number };
}

export interface ShelfConfig {
  kind: 'shelves';
  width: number;
  depth: number;
  thickness: number;
  count: number;
  spacing: number;
  bottom: number;
  brackets: 'hidden' | 'bracket';
}

export type ConfiguratorType = 'builtin' | 'aroundOpening' | 'tv' | 'openShelving' | 'roomDivider' | 'dresser' | 'wallShelves' | 'seatBench' | 'kitchen';

export const CONFIGURATORS: { id: ConfiguratorType; label: string; text: string }[] = [
  { id: 'builtin', label: 'Inbouwkast', text: 'Kastenwand tot aan het plafond' },
  { id: 'aroundOpening', label: 'Kast rondom deur of doorgang', text: 'Op basis van een bestaande muur en opening' },
  { id: 'tv', label: 'TV-meubel of cinewall', text: 'Lowboard of kastenwand met tv-nis' },
  { id: 'openShelving', label: 'Open vakkenkast', text: 'Vakken met achterwand' },
  { id: 'roomDivider', label: 'Roomdivider', text: 'Van twee kanten open' },
  { id: 'dresser', label: 'Dressoir', text: 'Laag, met deuren en lades' },
  { id: 'wallShelves', label: 'Wandplanken', text: 'Losse planken aan de muur' },
  { id: 'seatBench', label: 'Zitbank met opbergruimte', text: 'Met lades en kussen' },
  { id: 'kitchen', label: 'Eenvoudig keukenmeubel', text: 'Onderkasten met werkblad, optioneel bovenkasten' },
];

export interface CustomDesign {
  version: 1;
  mode: 'configurator' | 'free';
  configurator: ConfiguratorType | null;
  config: CabinetConfig | ShelfConfig | null;
  /** Vrij: de onderdelen. Configurator: leeg (onderdelen worden berekend). */
  parts: CustomPart[];
  /** Materiaal per rol (configurator). */
  roleMaterials: Partial<Record<PartRole, string | null>>;
  roleColors: Partial<Record<PartRole, string>>;
  /** Afwijkingen per berekend onderdeel (configurator): eigen materiaal, kleur of nerf. */
  partOverrides: Record<string, { materialId?: string | null; color?: string; grain?: Grain }>;
}

export const DEFAULT_ROLE_COLORS: Record<PartRole, string> = {
  body: '#e8e2d6',
  front: '#e8e2d6',
  shelf: '#e3dccf',
  top: '#b48a5f',
  back: '#ddd6c8',
  base: '#4a4640',
  handle: '#3b3a37',
  glass: '#bcd3dc',
  cushion: '#9b8f7a',
  free: '#d9cfbf',
};

// ---------- Fabrieksfuncties ----------

export function compartment(type: CompartmentType, height: number, extra: Partial<Compartment> = {}): Compartment {
  return { id: createId('vak'), height, type, shelves: type === 'shelves' ? 2 : type === 'door' ? 2 : 0, drawers: type === 'drawers' ? 3 : 0, hinge: 'left', ...extra };
}

export function cabinetModule(width: number, compartments: Compartment[], extra: Partial<CabinetModule> = {}): CabinetModule {
  return { id: createId('mod'), width, depth: null, kind: 'cabinet', raise: 0, bridge: false, bridgeBottom: 2.1, compartments, ...extra };
}

function baseCabinet(p: Partial<CabinetConfig>): CabinetConfig {
  return {
    kind: 'cabinet',
    height: 2,
    depth: 0.6,
    board: 0.018,
    back: true,
    backThickness: 0.008,
    top: { enabled: false, thickness: 0.03, overhang: 0 },
    base: { kind: 'plinth', height: 0.08, inset: 0.04 },
    handle: 'bar',
    frontThickness: 0.019,
    modules: [],
    upper: { enabled: false, bottom: 1.45, height: 0.7, depth: 0.35 },
    cushion: { enabled: false, thickness: 0.08 },
    ...p,
  };
}

/** Beginontwerp per configurator. `ceiling` = beschikbare hoogte (vrije hoogte tot het plafond). */
export function presetConfig(type: ConfiguratorType, ceiling = 2.6): CabinetConfig | ShelfConfig {
  switch (type) {
    case 'builtin': {
      const h = ceiling;
      return baseCabinet({ height: h, depth: 0.6, modules: [0, 1, 2].map((i) => cabinetModule(0.8, [compartment('door', h - 0.08, { shelves: 4, hinge: i % 2 ? 'right' : 'left' })])) });
    }
    case 'aroundOpening': {
      const h = ceiling;
      return baseCabinet({
        height: h,
        depth: 0.4,
        modules: [
          cabinetModule(0.6, [compartment('door', h - 0.08, { shelves: 4 })]),
          cabinetModule(1.0, [compartment('door', h - 2.2 - 0.08)], { kind: 'gap', bridge: true, bridgeBottom: 2.2, depth: 0.35 }),
          cabinetModule(0.6, [compartment('door', h - 0.08, { shelves: 4, hinge: 'right' })]),
        ],
      });
    }
    case 'tv':
      return baseCabinet({
        height: 2.2,
        depth: 0.45,
        handle: 'groove',
        modules: [
          cabinetModule(0.6, [compartment('door', 1.4, { shelves: 3 }), compartment('shelves', 0.72, { shelves: 1 })]),
          cabinetModule(1.8, [compartment('drawers', 0.5, { drawers: 2 }), compartment('void', 1.2), compartment('open', 0.42)]),
          cabinetModule(0.6, [compartment('door', 1.4, { shelves: 3, hinge: 'right' }), compartment('shelves', 0.72, { shelves: 1 })]),
        ],
      });
    case 'openShelving':
      return baseCabinet({ height: 1.6, depth: 0.38, base: { kind: 'none', height: 0, inset: 0 }, handle: 'none', modules: [0, 1, 2, 3].map(() => cabinetModule(0.4, [0, 1, 2, 3].map(() => compartment('open', 0.4)))) });
    case 'roomDivider':
      return baseCabinet({
        height: 1.8,
        depth: 0.35,
        back: false,
        handle: 'none',
        base: { kind: 'legs', height: 0.1, inset: 0.03 },
        modules: [0, 1, 2].map((i) => cabinetModule(0.4, [0, 1, 2, 3].map((j) => compartment((i + j) % 2 ? 'void' : 'open', 0.425)))),
      });
    case 'dresser':
      return baseCabinet({
        height: 0.8,
        depth: 0.45,
        base: { kind: 'legs', height: 0.15, inset: 0.03 },
        top: { enabled: true, thickness: 0.025, overhang: 0 },
        modules: [cabinetModule(0.6, [compartment('door', 0.625, { shelves: 1 })]), cabinetModule(0.6, [compartment('drawers', 0.625, { drawers: 3 })]), cabinetModule(0.6, [compartment('door', 0.625, { shelves: 1, hinge: 'right' })])],
      });
    case 'seatBench':
      return baseCabinet({
        height: 0.45,
        depth: 0.5,
        cushion: { enabled: true, thickness: 0.08 },
        base: { kind: 'plinth', height: 0.06, inset: 0.03 },
        handle: 'groove',
        modules: [cabinetModule(0.8, [compartment('drawers', 0.31, { drawers: 1 })]), cabinetModule(0.8, [compartment('drawers', 0.31, { drawers: 1 })])],
      });
    case 'kitchen':
      return baseCabinet({
        height: 0.91,
        depth: 0.6,
        base: { kind: 'plinth', height: 0.1, inset: 0.05 },
        top: { enabled: true, thickness: 0.03, overhang: 0.02 },
        upper: { enabled: true, bottom: 1.45, height: 0.7, depth: 0.35 },
        modules: [
          cabinetModule(0.6, [compartment('drawers', 0.78, { drawers: 3 })]),
          cabinetModule(0.6, [compartment('door', 0.78, { shelves: 1 })]),
          cabinetModule(0.6, [compartment('door', 0.78, { shelves: 1, hinge: 'right' })]),
          cabinetModule(0.6, [compartment('drawers', 0.78, { drawers: 2 })]),
        ],
      });
    case 'wallShelves':
      return { kind: 'shelves', width: 1.2, depth: 0.25, thickness: 0.025, count: 3, spacing: 0.35, bottom: 1.1, brackets: 'hidden' };
  }
}

export function newDesign(type: ConfiguratorType | null, ceiling = 2.6): CustomDesign {
  return {
    version: 1,
    mode: type ? 'configurator' : 'free',
    configurator: type,
    config: type ? presetConfig(type, ceiling) : null,
    parts: type ? [] : [newPart('box', { name: 'Blok 1', size: [0.6, 0.4, 0.4], position: [0, 0.2, 0] })],
    roleMaterials: {},
    roleColors: {},
    partOverrides: {},
  };
}

export function newPart(shape: PartShape, extra: Partial<CustomPart> = {}): CustomPart {
  const size: [number, number, number] = shape === 'panel' ? [0.8, 0.018, 0.4] : shape === 'cylinder' ? [0.4, 0.45, 0.4] : [0.5, 0.4, 0.4];
  const polygon: [number, number][] = shape === 'extrude' ? [[-0.4, -0.2], [0.4, -0.2], [0.4, 0.2], [0, 0.2], [0, 0.0], [-0.4, 0.0]] : [];
  return {
    id: createId('deel'),
    name: SHAPE_LABELS[shape],
    shape,
    role: 'free',
    size: shape === 'extrude' ? [0.8, 0.4, 0.4] : size,
    position: [0, (shape === 'extrude' ? 0.4 : size[1]) / 2, 0],
    rotationY: 0,
    mirror: false,
    radius: shape === 'rounded' ? 0.05 : 0,
    polygon,
    materialId: null,
    color: DEFAULT_ROLE_COLORS.free,
    grain: 'horizontal',
    groupId: null,
    ...extra,
  };
}

// ---------- Configurator → onderdelen ----------

const r4 = (v: number) => Math.round(v * 100000) / 100000;

/** Breedte van een kast = som van de modulebreedtes. */
export const cabinetWidth = (c: CabinetConfig) => r4(c.modules.reduce((s, m) => s + m.width, 0));

/** Beschikbare kasthoogte voor modules (tussen sokkel/poten en bovenblad). */
export function carcassHeight(c: CabinetConfig): number {
  return r4(c.height - (c.base.kind === 'none' ? 0 : c.base.height) - (c.top.enabled ? c.top.thickness : 0) - (c.cushion.enabled ? c.cushion.thickness : 0));
}

/** Schaalt vakhoogtes naar verhouding zodat ze precies in de beschikbare hoogte passen. */
export function fitCompartments(list: Compartment[], available: number): number[] {
  const sum = list.reduce((s, c) => s + Math.max(0.001, c.height), 0);
  return list.map((c) => (Math.max(0.001, c.height) / sum) * available);
}

class PartList {
  parts: CustomPart[] = [];
  add(id: string, name: string, role: PartRole, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, shape: PartShape = 'panel', extra: Partial<CustomPart> = {}) {
    const w = x1 - x0;
    const h = y1 - y0;
    const d = z1 - z0;
    if (w <= 1e-5 || h <= 1e-5 || d <= 1e-5) return;
    this.parts.push({
      id,
      name,
      shape,
      role,
      size: [r4(w), r4(h), r4(d)],
      position: [r4((x0 + x1) / 2), r4((y0 + y1) / 2), r4((z0 + z1) / 2)],
      rotationY: 0,
      mirror: false,
      radius: 0,
      polygon: [],
      materialId: null,
      color: DEFAULT_ROLE_COLORS[role],
      grain: role === 'body' || role === 'back' ? 'vertical' : 'horizontal',
      groupId: null,
      ...extra,
    });
  }
}

const GAP = 0.003; // naad tussen fronten

function handleFor(L: PartList, id: string, c: CabinetConfig, x0: number, x1: number, y0: number, y1: number, zFront: number, place: 'left' | 'right' | 'top') {
  if (c.handle === 'bar') {
    const len = Math.min(0.16, Math.max(0.06, (place === 'top' ? x1 - x0 : y1 - y0) * 0.4));
    if (place === 'top') {
      const cx = (x0 + x1) / 2;
      const y = y1 - 0.04;
      L.add(id, 'Greep', 'handle', cx - len / 2, cx + len / 2, y - 0.006, y + 0.006, zFront, zFront + 0.03, 'box');
    } else {
      const x = place === 'left' ? x0 + 0.035 : x1 - 0.035;
      // Hoge deur: greep op ongeveer 1 m; lage deur (onderkast): bovenaan; bovenkast: onderaan.
      const lo = y0 + len / 2 + 0.05;
      const hi = y1 - len / 2 - 0.05;
      const target = y1 - y0 > 1.2 ? 1.05 : y1 <= 1.2 ? hi : y0 >= 1.2 ? lo : (y0 + y1) / 2;
      const cy = Math.min(hi, Math.max(lo, target));
      L.add(id, 'Greep', 'handle', x - 0.006, x + 0.006, cy - len / 2, cy + len / 2, zFront, zFront + 0.03, 'box');
    }
  } else if (c.handle === 'knob') {
    const x = place === 'top' ? (x0 + x1) / 2 : place === 'left' ? x0 + 0.04 : x1 - 0.04;
    const y = place === 'top' ? y1 - 0.045 : (y0 + y1) / 2;
    L.add(id, 'Knop', 'handle', x - 0.0125, x + 0.0125, y - 0.0125, y + 0.0125, zFront, zFront + 0.025, 'cylinder', { rotationY: 0 });
  }
}

/** Alle onderdelen van een kastconfiguratie. Pure functie: zelfde invoer, zelfde onderdelen (met vaste ids). */
export function generateCabinet(c: CabinetConfig): CustomPart[] {
  const L = new PartList();
  const W = cabinetWidth(c);
  const D = c.depth;
  const t = c.board;
  const zBack = -D / 2;
  const baseH = c.base.kind === 'none' ? 0 : c.base.height;
  const carcassTop = baseH + carcassHeight(c);
  let x = -W / 2;
  const groove = c.handle === 'groove' ? 0.025 : 0;

  const box = (mid: string, x0: number, x1: number, y0: number, y1: number, depth: number, comps: Compartment[], label: string) => {
    const zf = zBack + depth;
    // Zijwanden, bodem, top
    L.add(`${mid}-zl`, `${label} zijwand links`, 'body', x0, x0 + t, y0, y1, zBack, zf);
    L.add(`${mid}-zr`, `${label} zijwand rechts`, 'body', x1 - t, x1, y0, y1, zBack, zf);
    L.add(`${mid}-bo`, `${label} bodem`, 'body', x0 + t, x1 - t, y0, y0 + t, zBack, zf);
    L.add(`${mid}-to`, `${label} bovenkant`, 'body', x0 + t, x1 - t, y1 - t, y1, zBack, zf);
    const inner = fitCompartments(comps, y1 - y0 - 2 * t);
    let y = y0 + t;
    comps.forEach((cp, i) => {
      const h = inner[i];
      const cy0 = y;
      const cy1 = y + h;
      const cid = `${mid}-${cp.id}`;
      // Achterwand per vak (niet bij een doorkijk)
      if (c.back && cp.type !== 'void') L.add(`${cid}-aw`, `${label} achterwand`, 'back', x0 + t, x1 - t, cy0 - (i === 0 ? 0 : t / 2), cy1 + (i === comps.length - 1 ? 0 : t / 2), zBack, zBack + c.backThickness);
      // Vaste legplank tussen vakken
      if (i < comps.length - 1) L.add(`${cid}-tp`, `${label} tussenplank`, 'body', x0 + t, x1 - t, cy1 - t / 2, cy1 + t / 2, zBack + (c.back ? c.backThickness : 0), zf);
      const usableY0 = cy0 + (i === 0 ? 0 : t / 2);
      const usableY1 = cy1 - (i === comps.length - 1 ? 0 : t / 2);
      // Legplanken
      const shelfDepth = zf - (zBack + (c.back ? c.backThickness : 0)) - (cp.type === 'slidingDoor' ? 0.06 : 0.01);
      if (['shelves', 'door', 'glassDoor', 'slidingDoor'].includes(cp.type)) {
        for (let s = 1; s <= cp.shelves; s += 1) {
          const sy = usableY0 + ((usableY1 - usableY0) * s) / (cp.shelves + 1);
          L.add(`${cid}-lp${s}`, `${label} legplank`, 'shelf', x0 + t + 0.001, x1 - t - 0.001, sy - t / 2, sy + t / 2, zBack + (c.back ? c.backThickness : 0), zBack + (c.back ? c.backThickness : 0) + shelfDepth);
        }
      }
      // Fronten: opliggend over het hele vak (de helft van de tussenplank aan iedere kant)
      const fx0 = x0 + GAP / 2;
      const fx1 = x1 - GAP / 2;
      const fy0 = (i === 0 ? y0 : cy0 - t / 2) + GAP / 2;
      const fy1 = (i === comps.length - 1 ? y1 : cy1 + t / 2) - GAP / 2;
      const ft = c.frontThickness;
      if (cp.type === 'door' || cp.type === 'glassDoor') {
        const glass = cp.type === 'glassDoor';
        L.add(`${cid}-de`, glass ? `${label} glasdeur` : `${label} deur`, glass ? 'glass' : 'front', fx0, fx1, fy0, fy1 - groove, zf, zf + (glass ? 0.006 : ft));
        handleFor(L, `${cid}-gr`, c, fx0, fx1, fy0, fy1, zf + ft, cp.hinge === 'left' ? 'right' : 'left');
      } else if (cp.type === 'slidingDoor') {
        const half = (fx1 - fx0) / 2;
        L.add(`${cid}-sd1`, `${label} schuifdeur 1`, 'front', fx0, fx0 + half + 0.02, fy0, fy1, zf - 0.04, zf - 0.04 + ft);
        L.add(`${cid}-sd2`, `${label} schuifdeur 2`, 'front', fx1 - half - 0.02, fx1, fy0, fy1, zf - 0.02, zf - 0.02 + ft);
      } else if (cp.type === 'drawers') {
        const n = Math.max(1, cp.drawers);
        const dh = (fy1 - fy0) / n;
        for (let d = 0; d < n; d += 1) {
          const dy0 = fy0 + d * dh + GAP / 2;
          const dy1 = fy0 + (d + 1) * dh - GAP / 2;
          L.add(`${cid}-la${d}`, `${label} ladefront`, 'front', fx0, fx1, dy0, dy1 - groove, zf, zf + ft);
          handleFor(L, `${cid}-lg${d}`, c, fx0, fx1, dy0, dy1, zf + ft, 'top');
        }
      }
      y = cy1;
    });
  };

  for (const m of c.modules) {
    const x0 = x;
    const x1 = x + m.width;
    const depth = Math.min(D, m.depth ?? D);
    const label = `Module ${c.modules.indexOf(m) + 1}`;
    if (m.kind === 'gap') {
      if (m.bridge && carcassTop - m.bridgeBottom > 2 * t + 0.02) box(m.id, x0, x1, m.bridgeBottom, carcassTop, depth, m.compartments, `${label} (boven doorgang)`);
    } else {
      const y0 = baseH + m.raise;
      box(m.id, x0, x1, y0, carcassTop, depth, m.compartments, label);
      // Sokkel of poten
      if (c.base.kind === 'plinth' && baseH > 0 && m.raise === 0) L.add(`${m.id}-so`, `${label} sokkel`, 'base', x0, x1, 0, baseH, zBack + 0.02, zBack + depth - c.base.inset);
      if (c.base.kind === 'legs' && baseH > 0 && m.raise === 0) {
        const ins = Math.max(0.02, c.base.inset);
        const pts: [number, number][] = [[x0 + ins, zBack + ins], [x1 - ins, zBack + ins], [x0 + ins, zBack + depth - ins], [x1 - ins, zBack + depth - ins]];
        pts.forEach(([px, pz], i) => L.add(`${m.id}-po${i}`, `${label} poot`, 'base', px - 0.015, px + 0.015, 0, baseH, pz - 0.015, pz + 0.015, 'cylinder'));
      }
    }
    x = x1;
  }

  // Bovenblad over de hele breedte
  if (c.top.enabled) {
    const o = c.top.overhang;
    L.add('blad', 'Bovenblad', 'top', -W / 2 - o, W / 2 + o, carcassTop, carcassTop + c.top.thickness, zBack, zBack + D + o + c.frontThickness, 'panel', { grain: 'horizontal' });
  }
  if (c.cushion.enabled) {
    const y0 = carcassTop + (c.top.enabled ? c.top.thickness : 0);
    L.add('kussen', 'Zitkussen', 'cushion', -W / 2 + 0.01, W / 2 - 0.01, y0, y0 + c.cushion.thickness, zBack + 0.01, zBack + D + c.frontThickness - 0.01, 'rounded', { radius: Math.min(0.03, c.cushion.thickness / 2.2) });
  }
  // Bovenkasten tegen de muur, per module met één deur
  if (c.upper.enabled && c.upper.height > 0.1) {
    let ux = -W / 2;
    for (const m of c.modules) {
      if (m.kind === 'cabinet') {
        box(`${m.id}-bk`, ux, ux + m.width, c.upper.bottom, c.upper.bottom + c.upper.height, Math.min(D, c.upper.depth), [{ id: 'u', height: 1, type: 'door', shelves: 1, drawers: 0, hinge: m.compartments[0]?.hinge ?? 'left' }], `Bovenkast ${c.modules.indexOf(m) + 1}`);
      }
      ux += m.width;
    }
  }
  return L.parts;
}

export function generateShelves(c: ShelfConfig): CustomPart[] {
  const L = new PartList();
  const zBack = -c.depth / 2;
  for (let i = 0; i < c.count; i += 1) {
    const y = c.bottom + i * c.spacing;
    L.add(`plank${i}`, `Wandplank ${i + 1}`, 'shelf', -c.width / 2, c.width / 2, y, y + c.thickness, zBack, zBack + c.depth, 'panel', { grain: 'horizontal' });
    if (c.brackets === 'bracket') {
      for (const [j, bx] of [-c.width / 2 + 0.12, c.width / 2 - 0.12].entries()) {
        L.add(`drager${i}-${j}`, 'Plankdrager', 'handle', bx - 0.01, bx + 0.01, y - 0.15, y, zBack, zBack + c.depth * 0.8, 'box');
      }
    }
  }
  return L.parts;
}

/** De onderdelen zoals ze worden getoond: berekend (configurator) of vrij, met materiaal en kleur. */
export function designParts(d: CustomDesign): CustomPart[] {
  if (d.mode === 'free' || !d.config) return d.parts;
  const raw = d.config.kind === 'cabinet' ? generateCabinet(d.config) : generateShelves(d.config);
  return raw.map((p) => {
    const o = d.partOverrides[p.id] ?? {};
    return {
      ...p,
      materialId: o.materialId !== undefined ? o.materialId : d.roleMaterials[p.role] ?? null,
      color: o.color ?? d.roleColors[p.role] ?? p.color,
      grain: o.grain ?? p.grain,
    };
  });
}

/** Zet een configurator om naar vrije onderdelen; alle onderdelen blijven bewerkbaar. */
export function detachDesign(d: CustomDesign): CustomDesign {
  return { ...d, mode: 'free', parts: designParts(d).map((p) => ({ ...p, id: createId('deel') })), partOverrides: {} };
}

// ---------- Geometrie ----------

/** Hoekpunten van het grondvlak van een onderdeel (na spiegelen en draaien), in (x, z). */
export function partFootprint(p: CustomPart, segments = 24): [number, number][] {
  let local: [number, number][];
  const [w, , d] = p.size;
  if (p.shape === 'cylinder') local = Array.from({ length: segments }, (_, i) => [(Math.cos((i / segments) * Math.PI * 2) * w) / 2, (Math.sin((i / segments) * Math.PI * 2) * d) / 2]);
  else if (p.shape === 'extrude' && p.polygon.length >= 3) local = p.polygon.map(([x, z]) => [x, z]);
  else local = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]];
  if (p.mirror) local = local.map(([x, z]) => [-x, z]);
  // Zelfde draairichting als three.js rotation.y: (x, z) → (x·cos + z·sin, −x·sin + z·cos)
  const c = Math.cos(p.rotationY);
  const s = Math.sin(p.rotationY);
  return local.map(([x, z]) => [p.position[0] + x * c + z * s, p.position[2] - x * s + z * c]);
}

export function partVertical(p: CustomPart): [number, number] {
  return [p.position[1] - p.size[1] / 2, p.position[1] + p.size[1] / 2];
}

export interface Bounds {
  min: [number, number, number];
  max: [number, number, number];
}

export function designBounds(parts: CustomPart[]): Bounds {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) {
    for (const [x, z] of partFootprint(p, 16)) {
      min[0] = Math.min(min[0], x);
      max[0] = Math.max(max[0], x);
      min[2] = Math.min(min[2], z);
      max[2] = Math.max(max[2], z);
    }
    const [y0, y1] = partVertical(p);
    min[1] = Math.min(min[1], y0);
    max[1] = Math.max(max[1], y1);
  }
  if (!parts.length) return { min: [0, 0, 0], max: [0, 0, 0] };
  return { min, max };
}

/**
 * Zet een vrij ontwerp op de nul: midden in x en z, onderkant op y = 0.
 * Een configurator ligt al zo (achterkant op −diepte/2).
 */
export function normalizeDesign(d: CustomDesign): CustomDesign {
  if (d.mode !== 'free' || !d.parts.length) return d;
  const b = designBounds(d.parts);
  const dx = (b.min[0] + b.max[0]) / 2;
  const dz = (b.min[2] + b.max[2]) / 2;
  const dy = b.min[1];
  if (Math.abs(dx) < 1e-6 && Math.abs(dz) < 1e-6 && Math.abs(dy) < 1e-6) return d;
  return { ...d, parts: d.parts.map((p) => ({ ...p, position: [r4(p.position[0] - dx), r4(p.position[1] - dy), r4(p.position[2] - dz)] })) };
}

/**
 * Onderdelen zoals ze in de woning staan: het grondvlak gecentreerd (zoals ieder product) en de
 * onderkant op de vloer. De achterkant blijft de kleinste z, dus tegen de muur.
 */
export function placedParts(d: CustomDesign): CustomPart[] {
  const parts = designParts(d);
  if (!parts.length) return parts;
  const b = designBounds(parts);
  const dx = (b.min[0] + b.max[0]) / 2;
  const dz = (b.min[2] + b.max[2]) / 2;
  const dy = b.min[1];
  if (Math.abs(dx) < 1e-9 && Math.abs(dz) < 1e-9 && Math.abs(dy) < 1e-9) return parts;
  return parts.map((p) => ({ ...p, position: [r4(p.position[0] - dx), r4(p.position[1] - dy), r4(p.position[2] - dz)] }));
}

/** Hoogte van de onderkant boven de vloer (bijv. wandplanken): wordt de plaatshoogte van het exemplaar. */
export function designElevation(d: CustomDesign): number {
  const parts = designParts(d);
  return parts.length ? r4(Math.max(0, designBounds(parts).min[1])) : 0;
}

export function designSize(d: CustomDesign): { width: number; height: number; depth: number } {
  const b = designBounds(designParts(d));
  return { width: r4(b.max[0] - b.min[0]), height: r4(b.max[1] - b.min[1]), depth: r4(b.max[2] - b.min[2]) };
}

// ---------- Onderdelenlijst ----------

export interface CutListRow {
  name: string;
  shape: PartShape;
  role: PartRole;
  materialId: string | null;
  /** Maten van groot naar klein (lengte × breedte × dikte), of voor cilinders diameter × lengte. */
  dims: number[];
  count: number;
  grain: Grain;
}

/**
 * Eenvoudige onderdelenlijst: gelijke onderdelen (zelfde vorm, materiaal en maten op de
 * millimeter) samengevoegd. Een ontwerpindicatie, geen gecontroleerde productietekening.
 */
export function cutList(parts: CustomPart[]): CutListRow[] {
  const rows = new Map<string, CutListRow>();
  for (const p of parts) {
    const mm = (v: number) => Math.round(v * 1000) / 1000;
    let dims: number[];
    if (p.shape === 'cylinder') dims = [mm(Math.max(p.size[0], p.size[2])), mm(p.size[1])];
    else dims = [...p.size].map(mm).sort((a, b) => b - a);
    const base = p.name.replace(/^(Module|Bovenkast) \d+( \(boven doorgang\))? /, '').replace(/ \d+$/, '');
    const key = [base, p.shape, p.materialId ?? '', p.color, dims.join('x')].join('|');
    const row = rows.get(key);
    if (row) row.count += 1;
    else rows.set(key, { name: base.charAt(0).toUpperCase() + base.slice(1), shape: p.shape, role: p.role, materialId: p.materialId, dims, count: 1, grain: p.grain });
  }
  return [...rows.values()].sort((a, b) => a.role.localeCompare(b.role) || b.dims[0] - a.dims[0]);
}
