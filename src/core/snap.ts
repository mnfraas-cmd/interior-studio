import type { Vec2 } from '../model/types';
import { snapTo } from './units';
import { add, closestOnSegment, distance, normalize, scale, sub } from './vec';
import type { WallGeometry } from './walls';

/**
 * Snapping bij tekenen en bewerken, in volgorde van voorrang:
 * 1. eindpunten (muren, vloerpunten, maatlijnen),
 * 2. hoeken van wandcontouren (binnen- en buitenhoeken),
 * 3. de hartlijn van een muur,
 * 4. hoeken in stappen van 15° vanaf het vorige punt, met lengte op het raster,
 * 5. het raster.
 */

export type SnapKind = 'endpoint' | 'corner' | 'wall' | 'angle' | 'grid' | 'free';

export interface SnapResult {
  point: Vec2;
  raw: Vec2;
  kind: SnapKind;
  wallId?: string;
}

export interface SnapContext {
  enabled: boolean;
  gridSize: number;
  /** Zoekafstand in meters (komt overeen met ongeveer 10 pixels op het scherm). */
  tolerance: number;
  walls: WallGeometry[];
  points: Vec2[];
  /** Vorig punt bij het tekenen, voor hoeksnapping. */
  from?: Vec2;
  /** Muren die worden versleept; daar snappen we niet op. */
  excludeWallIds?: Set<string>;
}

export const ANGLE_STEP = Math.PI / 12;
const ANGLE_TOLERANCE = (4 * Math.PI) / 180;

export function snapPoint(raw: Vec2, ctx: SnapContext): SnapResult {
  if (!ctx.enabled) return { point: raw, raw, kind: 'free' };
  const walls = ctx.walls.filter((w) => !ctx.excludeWallIds?.has(w.wall.id));

  const found: { best: SnapResult | null; dist: number } = { best: null, dist: ctx.tolerance };
  const consider = (p: Vec2, kind: SnapKind, wallId?: string) => {
    const d = distance(p, raw);
    if (d <= found.dist) {
      found.dist = d;
      found.best = { point: p, raw, kind, wallId };
    }
  };

  for (const w of walls) {
    consider(w.wall.a, 'endpoint', w.wall.id);
    consider(w.wall.b, 'endpoint', w.wall.id);
  }
  for (const p of ctx.points) consider(p, 'endpoint');
  if (found.best) return found.best;

  found.dist = ctx.tolerance;
  for (const w of walls) for (const c of w.footprint) consider(c, 'corner', w.wall.id);
  if (found.best) return found.best;

  // Op de hartlijn, binnen de muurdikte of de zoekafstand.
  let wallHit: SnapResult | null = null;
  let wallDist = Infinity;
  for (const w of walls) {
    const hit = closestOnSegment(raw, w.wall.a, w.wall.b);
    const reach = Math.max(ctx.tolerance, w.wall.thickness / 2);
    if (hit.dist <= reach && hit.dist < wallDist) {
      wallDist = hit.dist;
      wallHit = { point: hit.point, raw, kind: 'wall', wallId: w.wall.id };
    }
  }
  if (wallHit) return wallHit;

  if (ctx.from) {
    const delta = sub(raw, ctx.from);
    const len = Math.hypot(delta.x, delta.z);
    if (len > 1e-6) {
      const angle = Math.atan2(delta.z, delta.x);
      const snapped = Math.round(angle / ANGLE_STEP) * ANGLE_STEP;
      if (Math.abs(snapped - angle) <= ANGLE_TOLERANCE) {
        const dir = { x: Math.cos(snapped), z: Math.sin(snapped) };
        const l = snapTo(len, ctx.gridSize);
        return { point: add(ctx.from, scale(dir, l)), raw, kind: 'angle' };
      }
    }
  }

  return { point: { x: snapTo(raw.x, ctx.gridSize), z: snapTo(raw.z, ctx.gridSize) }, raw, kind: 'grid' };
}

/** Punt op exact `length` meter van `from`, in de richting van `toward`. */
export function pointAtLength(from: Vec2, toward: Vec2, length: number): Vec2 {
  const dir = normalize(sub(toward, from));
  if (dir.x === 0 && dir.z === 0) return { x: from.x + length, z: from.z };
  return add(from, scale(dir, length));
}

export const SNAP_LABELS: Record<SnapKind, string> = {
  endpoint: 'Eindpunt',
  corner: 'Hoek',
  wall: 'Op muur',
  angle: 'Hoek 15°',
  grid: 'Raster',
  free: '',
};
