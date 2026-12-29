import type { Vec2 } from '../model/types';

/** Kleine vectorhulpjes voor het grondvlak (x, z). */

export const v = (x: number, z: number): Vec2 => ({ x, z });
export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, z: a.z + b.z });
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, z: a.z - b.z });
export const scale = (a: Vec2, s: number): Vec2 => ({ x: a.x * s, z: a.z * s });
export const dot = (a: Vec2, b: Vec2) => a.x * b.x + a.z * b.z;
export const cross = (a: Vec2, b: Vec2) => a.x * b.z - a.z * b.x;
export const length = (a: Vec2) => Math.hypot(a.x, a.z);
export const distance = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z);
export const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
export const samePoint = (a: Vec2, b: Vec2, tol = 1e-4) => distance(a, b) <= tol;

export function normalize(a: Vec2): Vec2 {
  const l = length(a);
  return l === 0 ? { x: 0, z: 0 } : { x: a.x / l, z: a.z / l };
}

/** Linkernormaal van een richting: (-dz, dx). */
export const leftNormal = (d: Vec2): Vec2 => ({ x: -d.z, z: d.x });

/** Snijpunt van twee oneindige lijnen p + t·r en q + u·s; null als ze (bijna) evenwijdig zijn. */
export function intersectLines(p: Vec2, r: Vec2, q: Vec2, s: Vec2): Vec2 | null {
  const denom = cross(r, s);
  if (Math.abs(denom) < 1e-9) return null;
  const t = cross(sub(q, p), s) / denom;
  return add(p, scale(r, t));
}

/** Dichtstbijzijnde punt op segment ab, met de parameter t (0..1). */
export function closestOnSegment(p: Vec2, a: Vec2, b: Vec2): { point: Vec2; t: number; dist: number } {
  const ab = sub(b, a);
  const len2 = dot(ab, ab);
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), ab) / len2));
  const point = add(a, scale(ab, t));
  return { point, t, dist: distance(p, point) };
}

export function rotate(p: Vec2, angle: number): Vec2 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: p.x * c - p.z * s, z: p.x * s + p.z * c };
}
