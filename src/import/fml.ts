import { createId } from '../core/ids';
import { polygonArea } from '../core/polygon';
import { detectRooms, roomContaining } from '../core/rooms';
import { distance } from '../core/vec';
import { createArea, createFloor, createOpening, createWall } from '../model/factory';
import {
  emptyFinish,
  type DesignElement,
  type Floor,
  type GuideElement,
  type OpeningKind,
  type Vec2,
  type WallElement,
} from '../model/types';

/**
 * Import van Floorplanner-bestanden (.fml).
 *
 * Een .fml-bestand is JSON. Wat we uit de bestanden zelf afleiden:
 * - project → floors[] → designs[] → walls[], areas[], items[], labels[], lines[], dimensions[]
 * - muur: hartlijn a{x,y} → b{x,y}, thickness, balance, az/bz {z, h}, openings[]
 * - opening: type (door/window/opening), t (positie van het midden langs de muur, 0..1),
 *   width, z (onderkant), z_height (hoogte), mirrored [x, y]
 * - de y-as van het bestand wordt onze z-as (in het bovenaanzicht naar beneden).
 *
 * Alles wat we niet herkennen, melden we in het importoverzicht in plaats van te raden.
 */

export type FmlUnit = 'cm' | 'mm' | 'm';
export const FML_UNIT_FACTOR: Record<FmlUnit, number> = { mm: 0.001, cm: 0.01, m: 1 };

type Raw = Record<string, unknown>;
const isObj = (x: unknown): x is Raw => !!x && typeof x === 'object' && !Array.isArray(x);
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const pt = (x: unknown): { x: number; y: number } | null =>
  isObj(x) && num(x.x) !== null && num(x.y) !== null ? { x: x.x as number, y: x.y as number } : null;

export class FmlError extends Error {}

export interface FmlLabel {
  text: string;
  x: number;
  y: number;
}

export interface FmlFloorAnalysis {
  index: number;
  name: string;
  level: number;
  height: number | null;
  designName: string;
  designCount: number;
  wallCount: number;
  invalidWalls: number;
  thicknesses: number[];
  heights: number[];
  missingThickness: number;
  missingHeight: number;
  offCenterWalls: number;
  raisedWalls: number;
  slopedWalls: number;
  openings: Record<string, number>;
  unknownOpeningTypes: string[];
  openingsMissingHeight: number;
  openingsMissingSill: number;
  labels: FmlLabel[];
  areasInFile: number;
  itemsInFile: number;
  linesInFile: number;
  dimensionsInFile: number;
  surfacesInFile: number;
  /** Ruimtes afgeleid uit de muren (bestandseenheden voor de contour). */
  detectedRooms: { names: string[]; areaCenterline: number; areaFloor: number }[];
  exteriorWalls: number;
  interiorWalls: number;
  bbox: { minX: number; maxX: number; minY: number; maxY: number } | null;
  totalWallLength: number;
  /** Lengte van iedere muur in bestandseenheden, in bestandsvolgorde. */
  wallLengths: number[];
  maxWindowWidth: number | null;
}

export interface FmlAnalysis {
  name: string;
  detectedUnit: FmlUnit;
  unitEvidence: string[];
  defaultWallHeight: number | null;
  floors: FmlFloorAnalysis[];
  notes: string[];
}

export interface FmlImportOptions {
  unit: FmlUnit;
  /** In bestandseenheden; alleen gebruikt waar het bestand niets opgeeft. */
  fallbackWallHeight: number;
  fallbackWallThickness: number;
  fallbackDoorHeight: number;
  fallbackWindowHeight: number;
  fallbackWindowSill: number;
  floorIndices: number[];
  createRooms: boolean;
  useLabelsAsNames: boolean;
  importGuides: boolean;
}

export interface FmlImportResult {
  floors: Floor[];
  elements: DesignElement[];
  warnings: string[];
}

function designOf(floor: Raw): Raw | null {
  const designs = arr(floor.designs).filter(isObj);
  return designs[0] ?? null;
}

function parseRoot(raw: unknown): Raw {
  if (!isObj(raw)) throw new FmlError('Dit is geen geldig FML-bestand: de inhoud is geen JSON-object.');
  if (arr(raw.floors).length === 0) throw new FmlError('Dit FML-bestand bevat geen verdiepingen.');
  return raw;
}

export function parseFmlText(text: string): Raw {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new FmlError('Dit bestand kon niet worden gelezen. Een FML-bestand van Floorplanner is JSON-tekst.');
  }
  return parseRoot(raw);
}

const uniqueSorted = (xs: number[]) => [...new Set(xs)].sort((a, b) => a - b);

/** Analyseert het bestand zonder iets te veranderen. */
export function analyzeFml(rawInput: unknown): FmlAnalysis {
  const raw = parseRoot(rawInput);
  const settings = isObj(raw.settings) ? raw.settings : {};
  const notes: string[] = [];
  const evidence: string[] = [];
  let detectedUnit: FmlUnit = 'cm';

  if (settings.useMetric === true) evidence.push('Instelling useMetric staat aan (metrisch).');
  const defaultWallHeight = num(settings.wallHeight);

  const floors = arr(raw.floors)
    .filter(isObj)
    .map((floor, index): FmlFloorAnalysis => {
      const design = designOf(floor) ?? {};
      const walls = arr(design.walls).filter(isObj);
      const valid = walls.filter((w) => pt(w.a) && pt(w.b));
      const thicknesses = valid.map((w) => num(w.thickness)).filter((x): x is number => x !== null);
      const heights = valid.flatMap((w) => [num(isObj(w.az) ? w.az.h : null), num(isObj(w.bz) ? w.bz.h : null)]).filter((x): x is number => x !== null);
      const openings: Record<string, number> = {};
      const unknown = new Set<string>();
      let missH = 0;
      let missSill = 0;
      for (const w of valid) {
        for (const o of arr(w.openings).filter(isObj)) {
          const t = String(o.type ?? 'onbekend');
          openings[t] = (openings[t] ?? 0) + 1;
          if (!['door', 'window', 'opening'].includes(t)) unknown.add(t);
          if (num(o.z_height) === null) missH += 1;
          if (num(o.z) === null) missSill += 1;
        }
      }

      const xs = valid.flatMap((w) => [pt(w.a)!.x, pt(w.b)!.x]);
      const ys = valid.flatMap((w) => [pt(w.a)!.y, pt(w.b)!.y]);
      const bbox = xs.length ? { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) } : null;

      // Ruimtes afleiden (in bestandseenheden, met een tolerantie van 0,5).
      const tempWalls = valid.map((w, i) => fileWall(w, i));
      const detection = detectRooms(tempWalls, 0.5);
      const labels = arr(design.labels)
        .filter(isObj)
        .map((l) => ({ text: String(l.text ?? '').trim(), x: num(l.x) ?? NaN, y: num(l.y) ?? NaN }))
        .filter((l) => l.text && Number.isFinite(l.x) && Number.isFinite(l.y));

      return {
        index,
        name: typeof floor.name === 'string' && floor.name ? floor.name : `Verdieping ${index + 1}`,
        level: num(floor.level) ?? index,
        height: num(floor.height),
        designName: typeof design.name === 'string' ? design.name : '',
        designCount: arr(floor.designs).length,
        wallCount: valid.length,
        invalidWalls: walls.length - valid.length,
        thicknesses: uniqueSorted(thicknesses),
        heights: uniqueSorted(heights),
        missingThickness: valid.length - thicknesses.length,
        missingHeight: valid.filter((w) => !isObj(w.az) || num(w.az.h) === null).length,
        offCenterWalls: valid.filter((w) => num(w.balance) !== null && num(w.balance) !== 0.5).length,
        raisedWalls: valid.filter((w) => (isObj(w.az) && (num(w.az.z) ?? 0) !== 0) || (isObj(w.bz) && (num(w.bz.z) ?? 0) !== 0)).length,
        slopedWalls: valid.filter((w) => isObj(w.az) && isObj(w.bz) && num(w.az.h) !== num(w.bz.h)).length,
        openings,
        unknownOpeningTypes: [...unknown],
        openingsMissingHeight: missH,
        openingsMissingSill: missSill,
        labels,
        areasInFile: arr(design.areas).length,
        itemsInFile: arr(design.items).length,
        linesInFile: arr(design.lines).length,
        dimensionsInFile: arr(design.dimensions).length,
        surfacesInFile: arr(design.surfaces).length,
        detectedRooms: detection.rooms.map((r) => {
          const names = labels.filter((l) => roomContaining({ x: l.x, z: l.y }, [r.centerline]) === 0).map((l) => l.text);
          return {
            names,
            // In bestandseenheden²; de interface rekent om met de gekozen eenheid.
            areaCenterline: polygonArea(r.centerline),
            areaFloor: polygonArea(r.floor),
          };
        }),
        exteriorWalls: tempWalls.filter((w) => detection.exteriorWallIds.has(w.id)).length,
        interiorWalls: tempWalls.filter((w) => !detection.exteriorWallIds.has(w.id)).length,
        bbox,
        totalWallLength: tempWalls.reduce((s, w) => s + distance(w.a, w.b), 0),
        wallLengths: tempWalls.map((w) => distance(w.a, w.b)),
        maxWindowWidth:
          valid
            .flatMap((w) => arr(w.openings).filter(isObj))
            .filter((o) => o.type === 'window')
            .map((o) => num(o.width) ?? 0)
            .reduce((m, x) => Math.max(m, x), 0) || null,
      };
    });

  // Eenheid bepalen aan de hand van plausibele maten.
  const allThick = floors.flatMap((f) => f.thicknesses);
  const allHeights = floors.flatMap((f) => f.heights).concat(defaultWallHeight ?? []);
  const medianHeight = allHeights.length ? allHeights.sort((a, b) => a - b)[Math.floor(allHeights.length / 2)] : null;
  if (medianHeight !== null) {
    if (medianHeight > 150 && medianHeight < 600) {
      detectedUnit = 'cm';
      evidence.push(`Wandhoogte ${medianHeight} past bij centimeters (${medianHeight / 100} m).`);
    } else if (medianHeight > 1500 && medianHeight < 6000) {
      detectedUnit = 'mm';
      evidence.push(`Wandhoogte ${medianHeight} past bij millimeters.`);
    } else if (medianHeight > 1.5 && medianHeight < 6) {
      detectedUnit = 'm';
      evidence.push(`Wandhoogte ${medianHeight} past bij meters.`);
    }
  }
  if (allThick.length) evidence.push(`Wanddiktes ${Math.min(...allThick)} tot ${Math.max(...allThick)} in dezelfde eenheid.`);

  if (floors.some((f) => f.designCount > 1)) notes.push('Een verdieping bevat meerdere ontwerpen; alleen het eerste wordt geïmporteerd.');
  return { name: typeof raw.name === 'string' && raw.name ? raw.name : 'Geïmporteerde woning', detectedUnit, unitEvidence: evidence, defaultWallHeight, floors, notes };
}

/** Muur in bestandscoördinaten, alleen voor analyse. */
function fileWall(w: Raw, i: number): WallElement {
  const a = pt(w.a)!;
  const b = pt(w.b)!;
  return {
    id: `fml_${i}`,
    type: 'wall',
    name: '',
    floorId: '',
    a: { x: a.x, z: a.y },
    b: { x: b.x, z: b.y },
    thickness: num(w.thickness) ?? 0,
    height: 0,
    faces: { left: emptyFinish(), right: emptyFinish() },
  };
}

const KIND: Record<string, OpeningKind> = { door: 'door', window: 'window', opening: 'passage' };

export function defaultFmlOptions(analysis: FmlAnalysis): FmlImportOptions {
  const f = FML_UNIT_FACTOR[analysis.detectedUnit];
  const height = analysis.defaultWallHeight ?? analysis.floors[0]?.heights[0] ?? 2.6 / f;
  return {
    unit: analysis.detectedUnit,
    fallbackWallHeight: height,
    fallbackWallThickness: 0.1 / f,
    fallbackDoorHeight: 2.11 / f,
    fallbackWindowHeight: 1.3 / f,
    fallbackWindowSill: 0.85 / f,
    floorIndices: analysis.floors.map((x) => x.index),
    createRooms: true,
    useLabelsAsNames: true,
    importGuides: true,
  };
}

/** Zet het bestand om naar bewerkbare verdiepingen en elementen. */
export function convertFml(rawInput: unknown, options: FmlImportOptions): FmlImportResult {
  const raw = parseRoot(rawInput);
  const f = FML_UNIT_FACTOR[options.unit];
  const m = (value: number) => Math.round(value * f * 10000) / 10000;
  const P = (p: { x: number; y: number }): Vec2 => ({ x: m(p.x), z: m(p.y) });
  const warnings: string[] = [];
  const floors: Floor[] = [];
  const elements: DesignElement[] = [];

  const rawFloors = arr(raw.floors).filter(isObj);
  const selected = rawFloors
    .map((floor, index) => ({ floor, index, level: num(floor.level) ?? index }))
    .filter((x) => options.floorIndices.includes(x.index))
    .sort((p, q) => p.level - q.level);

  let elevation = 0;
  for (const { floor, index } of selected) {
    const design = designOf(floor);
    const floorHeight = num(floor.height) ?? options.fallbackWallHeight;
    const target = createFloor(typeof floor.name === 'string' && floor.name ? floor.name : `Verdieping ${index + 1}`, m(elevation), m(floorHeight));
    floors.push(target);
    elevation += floorHeight;
    if (!design) {
      warnings.push(`${target.name}: geen ontwerp gevonden.`);
      continue;
    }

    const walls: WallElement[] = [];
    arr(design.walls)
      .filter(isObj)
      .forEach((w, i) => {
        const a = pt(w.a);
        const b = pt(w.b);
        if (!a || !b) {
          warnings.push(`${target.name}: muur ${i + 1} heeft geen geldige begin- of eindpunten en is overgeslagen.`);
          return;
        }
        let pa = P(a);
        let pb = P(b);
        const thickness = num(w.thickness) ?? options.fallbackWallThickness;
        const hA = isObj(w.az) ? num(w.az.h) : null;
        const hB = isObj(w.bz) ? num(w.bz.h) : null;
        const height = Math.max(hA ?? options.fallbackWallHeight, hB ?? options.fallbackWallHeight);

        // balance 0,5 = hartlijn. Andere waarden verschuiven we en melden we.
        const balance = num(w.balance) ?? 0.5;
        if (balance !== 0.5) {
          const len = distance(pa, pb);
          if (len > 0) {
            const shift = m((balance - 0.5) * thickness);
            const nx = -(pb.z - pa.z) / len;
            const nz = (pb.x - pa.x) / len;
            pa = { x: pa.x + nx * shift, z: pa.z + nz * shift };
            pb = { x: pb.x + nx * shift, z: pb.z + nz * shift };
            warnings.push(`${target.name}: muur ${i + 1} heeft balance ${balance}; de hartlijn is verschoven. Controleer de ligging.`);
          }
        }
        if (distance(pa, pb) < 1e-4) {
          warnings.push(`${target.name}: muur ${i + 1} heeft lengte 0 en is overgeslagen.`);
          return;
        }

        const wall = createWall(target.id, pa, pb, { name: `Muur ${i + 1}`, thickness: m(thickness), height: m(height) });
        walls.push(wall);
        const len = distance(pa, pb);

        arr(w.openings)
          .filter(isObj)
          .forEach((o, j) => {
            const type = String(o.type ?? '');
            const kind = KIND[type];
            if (!kind) warnings.push(`${target.name}: opening ${j + 1} in muur ${i + 1} heeft onbekend type “${type}” en is als doorgang geïmporteerd.`);
            const t = num(o.t);
            const width = num(o.width);
            if (t === null || width === null) {
              warnings.push(`${target.name}: opening ${j + 1} in muur ${i + 1} mist positie of breedte en is overgeslagen.`);
              return;
            }
            const k = kind ?? 'passage';
            const sill = num(o.z) ?? (k === 'window' ? options.fallbackWindowSill : 0);
            const h = num(o.z_height) ?? (k === 'window' ? options.fallbackWindowHeight : options.fallbackDoorHeight);
            const mirrored = arr(o.mirrored);
            elements.push(
              createOpening(target.id, wall.id, k, Math.round(t * len * 10000) / 10000, {
                name: k === 'door' ? 'Deur' : k === 'window' ? 'Raam' : 'Doorgang',
                width: m(width),
                sill: m(sill),
                height: m(h),
                hingeAtEnd: mirrored[0] === 1,
                opensToRight: mirrored[1] === 1,
              }),
            );
          });
      });
    elements.push(...walls);

    // Labels: de namen van de ruimtes.
    const labels = arr(design.labels)
      .filter(isObj)
      .map((l) => ({ text: String(l.text ?? '').trim(), p: pt(l) }))
      .filter((l): l is { text: string; p: { x: number; y: number } } => !!l.text && !!l.p);

    // Ruimtes: uit het bestand als die er zijn, anders afgeleid uit de muren.
    const fileAreas = arr(design.areas).filter(isObj);
    if (fileAreas.length > 0) {
      fileAreas.forEach((area, i) => {
        const poly = arr(area.poly).map(pt).filter((p): p is { x: number; y: number } => !!p);
        if (poly.length < 3) {
          warnings.push(`${target.name}: ruimte ${i + 1} in het bestand heeft geen bruikbare contour en is overgeslagen.`);
          return;
        }
        elements.push(createArea(target.id, poly.map(P), { name: typeof area.name === 'string' && area.name ? area.name : `Ruimte ${i + 1}` }));
      });
    } else if (options.createRooms) {
      const detection = detectRooms(walls);
      detection.rooms.forEach((room, i) => {
        const names = options.useLabelsAsNames
          ? labels.filter((l) => roomContaining(P(l.p), [room.centerline]) === 0).map((l) => l.text)
          : [];
        elements.push(createArea(target.id, room.floor, { name: names.length ? names.join(' / ') : `Ruimte ${i + 1}` }));
      });
    }

    if (arr(design.items).length > 0) {
      warnings.push(`${target.name}: ${arr(design.items).length} objecten gevonden. Het objectformaat van FML wordt nog niet ondersteund; ze zijn niet geïmporteerd.`);
    }

    if (options.importGuides) {
      arr(design.lines)
        .filter(isObj)
        .forEach((line, i) => {
          const a = pt(line.a);
          const b = pt(line.b);
          if (!a || !b) return;
          const guide: GuideElement = {
            id: createId('guide'),
            type: 'guide',
            name: `Hulplijn ${i + 1}`,
            floorId: target.id,
            a: P(a),
            b: P(b),
            dashed: String(line.type ?? '').includes('dash'),
            color: typeof line.color === 'string' ? line.color : '#6b7480',
          };
          elements.push(guide);
        });
    }

    arr(design.dimensions)
      .filter(isObj)
      .forEach((d, i) => {
        const a = pt(d.a);
        const b = pt(d.b);
        if (!a || !b) {
          warnings.push(`${target.name}: maatlijn ${i + 1} heeft een onbekend formaat en is overgeslagen.`);
          return;
        }
        elements.push({ id: createId('dim'), type: 'dimension', name: `Maatlijn ${i + 1}`, floorId: target.id, a: P(a), b: P(b), offset: 0.3 });
      });
  }

  return { floors, elements, warnings };
}
