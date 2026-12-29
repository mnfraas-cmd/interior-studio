import {
  cabinetModule,
  compartment,
  partFootprint,
  partVertical,
  presetConfig,
  type CabinetConfig,
  type CabinetModule,
  type CustomPart,
} from '../model/custom';
import type { FurnitureElement, Vec2 } from '../model/types';
import { convexOverlap, footprintCorners, footprintOf, localToWorld, rotationFacing } from './furniture';
import type { FaceSurface } from './surfaces';
import type { WallGeometry } from './walls';

/**
 * Maatwerk rondom de bestaande architectuur: een kast tegen een wandzijde, rondom een
 * deur of doorgang, en controle op botsingen met muren, openingen en meubels.
 *
 * Lokale x op het wandvlak loopt van links naar rechts zoals de kijker het vlak ziet.
 */

export interface AroundOpeningOptions {
  /** Begin en eind van de kast op het vlak (lokale x). */
  start: number;
  end: number;
  depth: number;
  /** Diepte van het deel boven de doorgang (mag ondieper). */
  upperDepth: number;
  /** Speling tussen kast en kozijn, aan beide kanten en boven. */
  clearance: number;
  /** Totale kasthoogte (bijv. tot het plafond). */
  height: number;
  /** Maximale breedte van één kastmodule. */
  maxModule: number;
}

function splitModules(width: number, max: number, hingeFirst: 'left' | 'right', height: number): CabinetModule[] {
  if (width < 0.15) return [];
  const n = Math.max(1, Math.ceil(width / max - 1e-9));
  const w = Math.round((width / n) * 100000) / 100000;
  return Array.from({ length: n }, (_, i) => cabinetModule(w, [compartment('door', height, { shelves: Math.max(1, Math.round(height / 0.4) - 1), hinge: i % 2 === 0 ? hingeFirst : hingeFirst === 'left' ? 'right' : 'left' })]));
}

/**
 * Kastconfiguratie rondom één opening op dit vlak, op basis van de werkelijke ruimte.
 * Geeft ook terug waar het midden van de kast op het vlak ligt.
 */
export function aroundOpeningConfig(face: FaceSurface, openingId: string, o: AroundOpeningOptions): { config: CabinetConfig; xCenter: number; warnings: string[] } {
  const warnings: string[] = [];
  const op = face.openings.find((x) => x.openingId === openingId);
  const start = Math.max(0, Math.min(o.start, face.length));
  const end = Math.max(start, Math.min(o.end, face.length));
  const height = Math.min(o.height, face.height);
  if (o.height > face.height + 1e-6) warnings.push(`De kast is ingekort tot de wandhoogte (${Math.round(face.height * 100)} cm).`);
  const base = presetConfig('aroundOpening', height) as CabinetConfig;
  base.depth = o.depth;
  if (!op) {
    base.modules = splitModules(end - start, o.maxModule, 'left', height - base.base.height);
    return { config: base, xCenter: (start + end) / 2, warnings: [...warnings, 'De opening ligt niet op deze wandzijde.'] };
  }
  const g0 = Math.max(start, op.x0 - o.clearance);
  const g1 = Math.min(end, op.x1 + o.clearance);
  const carcass = height - base.base.height;
  const left = splitModules(g0 - start, o.maxModule, 'left', carcass);
  const right = splitModules(end - g1, o.maxModule, 'right', carcass);
  if (g0 - start > 0 && g0 - start < 0.15) warnings.push(`Links van de opening is ${Math.round((g0 - start) * 100)} cm over: te smal voor een kast, daar komt niets.`);
  if (end - g1 > 0 && end - g1 < 0.15) warnings.push(`Rechts van de opening is ${Math.round((end - g1) * 100)} cm over: te smal voor een kast, daar komt niets.`);
  const bridgeBottom = op.top + o.clearance;
  const bridgeH = height - bridgeBottom;
  const gap = cabinetModule(g1 - g0, [compartment('door', Math.max(0.1, bridgeH))], {
    kind: 'gap',
    bridge: bridgeH >= 0.2,
    bridgeBottom,
    depth: Math.min(o.depth, o.upperDepth),
  });
  if (bridgeH < 0.2) warnings.push('Boven de opening is minder dan 20 cm ruimte: geen bovenkast.');
  // Ruimte die links/rechts te smal was, gaat naar de doorgang zodat de kast precies tot de grenzen loopt.
  const leftW = left.reduce((s, m) => s + m.width, 0);
  const rightW = right.reduce((s, m) => s + m.width, 0);
  const gapStart = start + leftW;
  gap.width = Math.round((end - rightW - gapStart) * 100000) / 100000;
  base.modules = [...left, gap, ...right];
  return { config: base, xCenter: (start + end) / 2, warnings };
}

/** Positie en draaiing voor een meubel met de achterkant tegen dit vlak. */
export function placementOnFace(face: FaceSurface, xCenter: number, depth: number): { position: Vec2; rotation: number } {
  const dir = { x: (face.right.x - face.left.x) / face.length, z: (face.right.z - face.left.z) / face.length };
  // Naar de kijker toe (links van links → rechts, van bovenaf).
  const normal = { x: -dir.z, z: dir.x };
  const r = (v: number) => Math.round(v * 10000) / 10000;
  return {
    position: { x: r(face.left.x + dir.x * xCenter + normal.x * (depth / 2)), z: r(face.left.z + dir.z * xCenter + normal.z * (depth / 2)) },
    rotation: rotationFacing(normal),
  };
}

export interface ConflictScene {
  faces: FaceSurface[];
  walls: WallGeometry[];
  furniture: FurnitureElement[];
  floorHeight: number;
}

/** Grondvlak van een onderdeel in wereldcoördinaten. */
export function partWorldFootprint(p: CustomPart, place: { position: Vec2; rotation: number }): Vec2[] {
  return partFootprint(p, 12).map(([x, z]) => {
    const w = localToWorld({ x, z }, place.rotation);
    return { x: place.position.x + w.x, z: place.position.z + w.z };
  });
}

/**
 * Botsingen van een (maatwerk)meubel met de architectuur en andere meubels, per onderdeel:
 * - hoger dan het plafond;
 * - onderdeel in een muur;
 * - onderdeel voor een raam, deur of doorgang (binnen 60 cm voor het vlak);
 * - onderdeel in een ander meubel.
 */
export function designConflicts(parts: CustomPart[], place: { position: Vec2; rotation: number; elevation: number }, scene: ConflictScene, ignoreId?: string): string[] {
  const out = new Set<string>();
  const top = Math.max(...parts.map((p) => partVertical(p)[1])) + place.elevation;
  if (top > scene.floorHeight + 0.001) out.add(`Het ontwerp is ${Math.round(top * 100)} cm hoog; de verdieping is ${Math.round(scene.floorHeight * 100)} cm.`);
  const others = scene.furniture.filter((f) => f.id !== ignoreId && f.height >= 0.03);
  for (const p of parts) {
    const fp = partWorldFootprint(p, place);
    const [y0, y1] = partVertical(p).map((v) => v + place.elevation);
    for (const w of scene.walls) {
      if (y0 < w.wall.height && convexOverlap(fp, w.footprint, 0.003)) out.add(`${p.name} steekt in ${w.wall.name}.`);
    }
    for (const face of scene.faces) {
      if (!face.openings.length) continue;
      const dir = { x: (face.right.x - face.left.x) / face.length, z: (face.right.z - face.left.z) / face.length };
      const n = { x: -dir.z, z: dir.x };
      const xs = fp.map((q) => (q.x - face.left.x) * dir.x + (q.z - face.left.z) * dir.z);
      const ds = fp.map((q) => (q.x - face.left.x) * n.x + (q.z - face.left.z) * n.z);
      if (Math.max(...ds) <= 0.001 || Math.min(...ds) > 0.6) continue;
      for (const o of face.openings) {
        const hx = Math.min(Math.max(...xs), o.x1) - Math.max(Math.min(...xs), o.x0);
        const hy = Math.min(y1, o.top) - Math.max(y0, o.bottom);
        if (hx > 0.01 && hy > 0.01) out.add(`${p.name} staat voor een opening in ${face.name.split(' · ')[0]}.`);
      }
    }
    for (const f of others) {
      const vertical = y0 < f.elevation + f.height && f.elevation < y1;
      if (vertical && convexOverlap(fp, footprintCorners(footprintOf(f)))) out.add(`${p.name} overlapt met ${f.name}.`);
    }
  }
  return [...out];
}

/** Openingen die door een gewoon meubel (rechthoekig grondvlak) worden geblokkeerd. */
export function furnitureOpeningConflicts(f: FurnitureElement, faces: FaceSurface[]): string[] {
  const box: CustomPart = {
    id: f.id, name: f.name, shape: 'box', role: 'free', size: [f.width, f.height, f.depth], position: [0, f.height / 2, 0], rotationY: 0, mirror: false, radius: 0, polygon: [], materialId: null, color: '', grain: 'horizontal', groupId: null,
  };
  return designConflicts([box], { position: f.position, rotation: f.rotation, elevation: f.elevation }, { faces, walls: [], furniture: [], floorHeight: Infinity }).filter((m) => m.includes('opening'));
}
