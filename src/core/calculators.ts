import type { LayoutSpec, Material } from '../model/materials';
import type { Vec2 } from '../model/types';
import { cellAt } from './patterns';
import { pointInPolygon, polygonArea } from './polygon';
import { stripLayout } from './wallpaper';

/**
 * Materiaalcalculators (eerste versie).
 *
 * Elke berekening geeft ook de gebruikte aannames terug, zodat de interface ze kan tonen en
 * de gebruiker ze kan aanpassen. Er wordt niets geschat als een gegeven ontbreekt: dan staat
 * dat in `missing` en blijft de uitkomst leeg.
 */

export interface WallpaperAssumptions {
  /** Extra lengte per baan voor bijsnijden boven en onder. */
  trim: number;
  /** Extra percentage reserve over het totaal aantal rollen. */
  reservePercent: number;
  /** Openingen aftrekken: banen boven/onder ramen en deuren als korte stukken uit restlengtes halen. */
  subtractOpenings: boolean;
}

export const DEFAULT_WALLPAPER_ASSUMPTIONS: WallpaperAssumptions = { trim: 0.05, reservePercent: 0, subtractOpenings: false };

export interface WallInput {
  name: string;
  width: number;
  height: number;
  stripStart: number;
  openings: { x0: number; x1: number; bottom: number; top: number }[];
}

export interface StripCut {
  wall: string;
  index: number;
  x0: number;
  x1: number;
  /** Benodigde snijlengte (inclusief bijsnijden en patroonaansluiting). */
  cutLength: number;
  /** Stukken (bij het aftrekken van openingen kan een baan uit meerdere stukken bestaan). */
  pieces: number[];
}

export interface WallpaperResult {
  missing: string[];
  strips: StripCut[];
  stripsPerRoll: number;
  rolls: number;
  /** Totaal gesneden lengte en wat er als patroonverlies en restlengte overblijft. */
  usedLength: number;
  patternWaste: number;
  leftover: number;
  cost: number | null;
  assumptions: WallpaperAssumptions;
}

/**
 * Behangrollen met patroonverlies en baanverdeling.
 *
 * Elke baan moet op het patroon aansluiten. De snijlengte is daarom de hoogte plus bijsnijden,
 * naar boven afgerond op een veelvoud van het rapport. Bij een verspringende aanzet komt daar
 * gemiddeld de verspringing bij (afwisselend wel en niet nodig: we nemen het zekere geval).
 * Een rol levert floor(rollengte / snijlengte) banen.
 */
export function wallpaperRolls(m: Material, walls: WallInput[], a: WallpaperAssumptions = DEFAULT_WALLPAPER_ASSUMPTIONS): WallpaperResult {
  const missing: string[] = [];
  const w = m.wallpaper;
  const rollWidth = w?.rollWidth ?? null;
  const rollLength = w?.rollLength ?? null;
  if (!rollWidth) missing.push('rolbreedte');
  if (!rollLength) missing.push('rollengte');
  const empty: WallpaperResult = { missing, strips: [], stripsPerRoll: 0, rolls: 0, usedLength: 0, patternWaste: 0, leftover: 0, cost: null, assumptions: a };
  if (!rollWidth || !rollLength) return empty;
  const repeat = w?.kind === 'pattern' && w.match !== 'free' ? w.patternRepeat ?? m.texture?.height ?? null : null;
  if (w?.kind === 'pattern' && w.match !== 'free' && !repeat) missing.push('patroonrapport');

  const extraForDrop = w?.match === 'offset' ? w.offset : 0;
  const cutFor = (h: number) => {
    const raw = h + a.trim;
    if (!repeat) return raw;
    return Math.ceil((raw + extraForDrop) / repeat - 1e-9) * repeat;
  };

  // Liggend behang (draairichting horizontaal): de banen lopen horizontaal, dus breedte en hoogte wisselen.
  const horizontal = w?.direction === 'horizontal';
  const oriented: WallInput[] = horizontal
    ? walls.map((x) => ({ ...x, width: x.height, height: x.width, openings: x.openings.map((o) => ({ x0: o.bottom, x1: o.top, bottom: o.x0, top: o.x1 })) }))
    : walls;
  const strips: StripCut[] = [];
  let rawTotal = 0;
  for (const wall of oriented) {
    for (const s of stripLayout(wall.width, rollWidth, wall.stripStart)) {
      const full = cutFor(wall.height);
      let pieces = [full];
      let raw = wall.height + a.trim;
      if (a.subtractOpenings) {
        // Een baan die geheel boven of onder een opening valt: alleen de stukken erboven en eronder.
        const blocking = wall.openings.find((o) => o.x0 <= s.x0 + 1e-6 && o.x1 >= s.x1 - 1e-6);
        if (blocking) {
          const below = blocking.bottom;
          const above = wall.height - blocking.top;
          const parts = [below, above].filter((p) => p > 0.01);
          pieces = parts.map((p) => cutFor(p));
          raw = parts.reduce((sum, p) => sum + p + a.trim, 0);
        }
      }
      rawTotal += raw;
      strips.push({ wall: wall.name, index: s.index, x0: s.x0, x1: s.x1, cutLength: Math.max(0, ...pieces), pieces });
    }
  }

  // Stukken op rollen verdelen (first-fit decreasing): eerlijker dan alleen banen per rol tellen.
  const allPieces = strips.flatMap((s) => s.pieces).sort((x, y) => y - x);
  const rolls: number[] = [];
  for (const p of allPieces) {
    if (p > rollLength + 1e-9) {
      missing.push(`een baan van ${(p * 100).toFixed(0)} cm is langer dan de rol`);
      return { ...empty, missing };
    }
    const i = rolls.findIndex((left) => left >= p - 1e-9);
    if (i >= 0) rolls[i] -= p;
    else rolls.push(rollLength - p);
  }
  const full = cutFor(Math.max(0, ...oriented.map((x) => x.height)));
  const stripsPerRoll = full > 0 ? Math.floor(rollLength / full + 1e-9) : 0;
  const reserve = Math.ceil(rolls.length * (a.reservePercent / 100));
  const total = rolls.length + reserve;
  const usedLength = allPieces.reduce((s, p) => s + p, 0);
  const cost = m.price != null && m.priceUnit === 'roll' ? total * m.price : m.price != null && m.priceUnit === 'm2' ? total * rollWidth * rollLength * m.price : null;
  return {
    missing,
    strips,
    stripsPerRoll,
    rolls: total,
    usedLength,
    patternWaste: Math.max(0, usedLength - rawTotal),
    leftover: rolls.reduce((s, r) => s + r, 0),
    cost,
    assumptions: a,
  };
}

export interface LayoutAssumptions {
  /** Snijverlies in procenten bovenop de berekende stuks. */
  wastePercent: number;
}

export const DEFAULT_TILE_ASSUMPTIONS: LayoutAssumptions = { wastePercent: 10 };
export const DEFAULT_FLOOR_ASSUMPTIONS: LayoutAssumptions = { wastePercent: 7 };

export interface LayoutResult {
  missing: string[];
  area: number;
  /** Tegels of planken die het vlak raken (geheel + gesneden), uit de werkelijke verdeling. */
  fullUnits: number;
  cutUnits: number;
  unitsWithWaste: number;
  /** Benodigde m² inclusief verlies. */
  areaWithWaste: number;
  packages: number | null;
  cost: number | null;
  assumptions: LayoutAssumptions;
}

/**
 * Tegel- en plankverdeling op basis van de werkelijke contour.
 *
 * Het vlak wordt bemonsterd op een raster van 1/8 van de kleinste tegelmaat. Per tegel of plank
 * wordt bijgehouden of er monsters binnen én buiten de contour vallen (gesneden) of alleen
 * binnen (geheel). Dezelfde patroonfuncties als de 3D-weergave.
 */
export function layoutCount(m: Material, polygon: Vec2[], a: LayoutAssumptions, offset: Vec2 = { x: 0, z: 0 }, extraAngle = 0): LayoutResult {
  const missing: string[] = [];
  const spec = m.layout;
  const area = polygonArea(polygon);
  const base: LayoutResult = { missing, area, fullUnits: 0, cutUnits: 0, unitsWithWaste: 0, areaWithWaste: area * (1 + a.wastePercent / 100), packages: null, cost: null, assumptions: a };
  if (!spec || !(spec.width > 0) || !(spec.length > 0)) {
    missing.push('tegel- of plankmaat');
    return base;
  }
  const s: LayoutSpec = { ...spec, angle: spec.angle + extraAngle };
  const xs = polygon.map((p) => p.x);
  const zs = polygon.map((p) => p.z);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  let step = Math.min(s.width, s.length) / 8;
  const max = 1_500_000;
  const pad = Math.max(s.width, s.length) * 0.2;
  while (((maxX - minX + 2 * pad) / step) * ((maxZ - minZ + 2 * pad) / step) > max) step *= 1.5;
  const state = new Map<string, number>(); // bit 1 = binnen, bit 2 = buiten
  for (let x = minX - pad + step / 2; x < maxX + pad; x += step) {
    for (let z = minZ - pad + step / 2; z < maxZ + pad; z += step) {
      // Vloer-UV is (x, −z): zelfde coördinaten als de weergave.
      const c = cellAt(x - offset.x, -z - offset.z, s);
      if (c.joint) continue;
      const key = `${c.id[0]},${c.id[1]}`;
      const inside = pointInPolygon({ x, z }, polygon);
      state.set(key, (state.get(key) ?? 0) | (inside ? 1 : 2));
    }
  }
  let full = 0;
  let cut = 0;
  for (const v of state.values()) {
    if (v === 1) full += 1;
    else if (v === 3) cut += 1;
  }
  const units = Math.ceil((full + cut) * (1 + a.wastePercent / 100));
  const unitArea = s.width * s.length;
  const areaWithWaste = area * (1 + a.wastePercent / 100);
  let packages: number | null = null;
  let cost: number | null = null;
  if (m.packageSize && m.packageSize > 0) packages = Math.ceil((units * unitArea) / m.packageSize - 1e-9);
  if (m.price != null) {
    if (m.priceUnit === 'm2') cost = units * unitArea * m.price;
    else if (m.priceUnit === 'piece') cost = units * m.price;
    else if (m.priceUnit === 'package' && packages != null) cost = packages * m.price;
  }
  return { missing, area, fullUnits: full, cutUnits: cut, unitsWithWaste: units, areaWithWaste, packages, cost, assumptions: a };
}

/** Vloercalculator op netto oppervlak, zonder legpatroon (bijv. tapijt, gietvloer). */
export function floorByArea(m: Material, netArea: number, a: LayoutAssumptions): LayoutResult {
  const areaWithWaste = netArea * (1 + a.wastePercent / 100);
  const packages = m.packageSize && m.packageSize > 0 ? Math.ceil(areaWithWaste / m.packageSize - 1e-9) : null;
  let cost: number | null = null;
  if (m.price != null) {
    if (m.priceUnit === 'm2') cost = areaWithWaste * m.price;
    else if (m.priceUnit === 'package' && packages != null) cost = packages * m.price;
  }
  return { missing: [], area: netArea, fullUnits: 0, cutUnits: 0, unitsWithWaste: 0, areaWithWaste, packages, cost, assumptions: a };
}

export interface PaintAssumptions {
  coats: number;
  /** m² per liter; null = neem de waarde van het materiaal. */
  coverage: number | null;
  wastePercent: number;
}

export const DEFAULT_PAINT_ASSUMPTIONS: PaintAssumptions = { coats: 2, coverage: null, wastePercent: 10 };

export function paintLiters(m: Material, netArea: number, a: PaintAssumptions): { missing: string[]; liters: number | null; packages: number | null; cost: number | null } {
  const coverage = a.coverage ?? m.paint?.coverage ?? null;
  if (!coverage) return { missing: ['dekking (m² per liter)'], liters: null, packages: null, cost: null };
  const liters = ((netArea * a.coats) / coverage) * (1 + a.wastePercent / 100);
  const packages = m.packageSize ? Math.ceil(liters / m.packageSize - 1e-9) : null;
  let cost: number | null = null;
  if (m.price != null) {
    if (m.priceUnit === 'liter') cost = liters * m.price;
    else if (m.priceUnit === 'package' && packages != null) cost = packages * m.price;
  }
  return { missing: [], liters, packages, cost };
}
