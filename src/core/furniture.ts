import type { FurnitureElement, Vec2 } from '../model/types';
import { add, closestOnSegment, dot, scale, sub } from './vec';
import { pointAt, type WallGeometry } from './walls';

/**
 * Rekenwerk voor geplaatste producten in het grondvlak.
 *
 * Rotatie volgt Three.js (rotation.y): lokaal (x, z) → (x·cos + z·sin, −x·sin + z·cos).
 * De voorkant van een product wijst lokaal naar +z, de achterkant naar −z.
 */

export interface Footprint {
  center: Vec2;
  rotation: number;
  halfW: number;
  halfD: number;
}

export const localToWorld = (p: Vec2, rotation: number): Vec2 => ({
  x: p.x * Math.cos(rotation) + p.z * Math.sin(rotation),
  z: -p.x * Math.sin(rotation) + p.z * Math.cos(rotation),
});

/** Richting waarin de voorkant wijst. */
export const frontDirection = (rotation: number) => localToWorld({ x: 0, z: 1 }, rotation);
/** Rotatie waarbij de voorkant in richting `dir` wijst. */
export const rotationFacing = (dir: Vec2) => Math.atan2(dir.x, dir.z);

export function footprintOf(f: Pick<FurnitureElement, 'position' | 'rotation' | 'width' | 'depth'>): Footprint {
  return { center: f.position, rotation: f.rotation, halfW: f.width / 2, halfD: f.depth / 2 };
}

export function footprintCorners(fp: Footprint): Vec2[] {
  return [
    { x: -fp.halfW, z: -fp.halfD },
    { x: fp.halfW, z: -fp.halfD },
    { x: fp.halfW, z: fp.halfD },
    { x: -fp.halfW, z: fp.halfD },
  ].map((p) => add(fp.center, localToWorld(p, fp.rotation)));
}

function axesOf(poly: Vec2[]): Vec2[] {
  return poly.map((p, i) => {
    const q = poly[(i + 1) % poly.length];
    const e = sub(q, p);
    const len = Math.hypot(e.x, e.z) || 1;
    return { x: -e.z / len, z: e.x / len };
  });
}

/**
 * Overlappen twee convexe polygonen? (Separating Axis Theorem.)
 * Een kleine marge voorkomt meldingen bij precies tegen elkaar aan staan.
 */
export function convexOverlap(a: Vec2[], b: Vec2[], margin = 0.002): boolean {
  for (const axis of [...axesOf(a), ...axesOf(b)]) {
    const pa = a.map((p) => dot(p, axis));
    const pb = b.map((p) => dot(p, axis));
    if (Math.max(...pa) <= Math.min(...pb) + margin || Math.max(...pb) <= Math.min(...pa) + margin) return false;
  }
  return true;
}

export interface WallSnap {
  position: Vec2;
  rotation: number;
  wallId: string;
}

/**
 * Snapping aan muren: ligt de achterkant (of bij gedraaide producten een zijkant)
 * binnen `reach` van een wandvlak, dan komt het product er strak tegenaan te staan
 * met de voorkant de ruimte in.
 */
export function snapToWall(
  position: Vec2,
  rotation: number,
  width: number,
  depth: number,
  walls: WallGeometry[],
  reach = 0.25,
): WallSnap | null {
  let best: (WallSnap & { gap: number }) | null = null;
  for (const g of walls) {
    for (const side of ['left', 'right'] as const) {
      const sign = side === 'left' ? 1 : -1;
      const { u0, u1 } = g.faces[side];
      const s = (sign * g.frame.thickness) / 2;
      const a = pointAt(g.frame, Math.min(u0, u1), s);
      const b = pointAt(g.frame, Math.max(u0, u1), s);
      const normal = scale(g.frame.n, sign);
      const hit = closestOnSegment(position, a, b);
      if (hit.t <= 0 || hit.t >= 1) continue;
      const along = dot(sub(position, hit.point), normal);
      if (along <= 0) continue; // aan de andere kant van het wandvlak
      // Welke maat staat haaks op de muur? Kies de kant die het dichtst bij de huidige draaiing ligt.
      const facing = rotationFacing(normal);
      // Voorkeur: achterkant tegen de muur. Anders de huidige kwartslag behouden (bijv. zijkant tegen de muur).
      const current = ((Math.round((rotation - facing) / (Math.PI / 2)) % 4) + 4) % 4;
      for (const turns of [0, current]) {
        const sideways = turns % 2 === 1;
        const halfToWall = (sideways ? width : depth) / 2;
        const gap = along - halfToWall;
        if (Math.abs(gap) > reach) continue;
        if (!best || Math.abs(gap) < Math.abs(best.gap) - 1e-9) {
          best = { position: add(hit.point, scale(normal, halfToWall)), rotation: facing + (turns * Math.PI) / 2, wallId: g.wall.id, gap };
        }
        break;
      }
    }
  }
  return best ? { position: best.position, rotation: best.rotation, wallId: best.wallId } : null;
}

/** Snijpunt van een straal met een segment; geeft de afstand langs de straal of null. */
function raySegment(origin: Vec2, dir: Vec2, a: Vec2, b: Vec2): number | null {
  const e = sub(b, a);
  const denom = dir.x * e.z - dir.z * e.x;
  if (Math.abs(denom) < 1e-12) return null;
  const w = sub(a, origin);
  const t = (w.x * e.z - w.z * e.x) / denom;
  const u = (w.x * dir.z - w.z * dir.x) / denom;
  return t >= -1e-4 && u >= 0 && u <= 1 ? Math.max(0, t) : null;
}

export interface Clearance {
  direction: 'voor' | 'achter' | 'links' | 'rechts';
  /** Vrije ruimte vanaf de rand van het product tot de dichtstbijzijnde muur of het dichtstbijzijnde meubel. */
  distance: number;
  from: Vec2;
  to: Vec2;
  target: 'muur' | 'meubel';
}

/** Vrije ruimte rondom een product, gemeten haaks vanaf het midden van iedere zijde. */
export function clearances(
  f: Pick<FurnitureElement, 'position' | 'rotation' | 'width' | 'depth'>,
  wallPolygons: Vec2[][],
  furniturePolygons: Vec2[][],
  maxDistance = 10,
): Clearance[] {
  const dirs: { d: Clearance['direction']; local: Vec2; half: number }[] = [
    { d: 'voor', local: { x: 0, z: 1 }, half: f.depth / 2 },
    { d: 'achter', local: { x: 0, z: -1 }, half: f.depth / 2 },
    { d: 'rechts', local: { x: 1, z: 0 }, half: f.width / 2 },
    { d: 'links', local: { x: -1, z: 0 }, half: f.width / 2 },
  ];
  const out: Clearance[] = [];
  for (const { d, local, half } of dirs) {
    const dir = localToWorld(local, f.rotation);
    const from = add(f.position, scale(dir, half));
    let best: { t: number; target: Clearance['target'] } | null = null;
    for (const [polys, target] of [
      [wallPolygons, 'muur'],
      [furniturePolygons, 'meubel'],
    ] as const) {
      for (const poly of polys) {
        for (let i = 0; i < poly.length; i += 1) {
          const t = raySegment(from, dir, poly[i], poly[(i + 1) % poly.length]);
          if (t !== null && (!best || t < best.t)) best = { t, target };
        }
      }
    }
    if (best && best.t <= maxDistance) out.push({ direction: d, distance: best.t, from, to: add(from, scale(dir, best.t)), target: best.target });
  }
  return out;
}
