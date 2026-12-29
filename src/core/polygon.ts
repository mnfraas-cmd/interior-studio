import type { Vec2 } from '../model/types';
import { cross, sub } from './vec';

/** Gesigneerde oppervlakte (shoelace). Positief bij tegen de klok in, in een x-rechts/z-omhoog-assenstelsel. */
export function signedArea(points: Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const p = points[i];
    const q = points[(i + 1) % points.length];
    sum += p.x * q.z - q.x * p.z;
  }
  return sum / 2;
}

export const polygonArea = (points: Vec2[]) => Math.abs(signedArea(points));

export function perimeter(points: Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const p = points[i];
    const q = points[(i + 1) % points.length];
    sum += Math.hypot(q.x - p.x, q.z - p.z);
  }
  return sum;
}

export function centroid(points: Vec2[]): Vec2 {
  const a = signedArea(points);
  if (Math.abs(a) < 1e-9) {
    const n = points.length || 1;
    return { x: points.reduce((s, p) => s + p.x, 0) / n, z: points.reduce((s, p) => s + p.z, 0) / n };
  }
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < points.length; i += 1) {
    const p = points[i];
    const q = points[(i + 1) % points.length];
    const f = p.x * q.z - q.x * p.z;
    cx += (p.x + q.x) * f;
    cz += (p.z + q.z) * f;
  }
  return { x: cx / (6 * a), z: cz / (6 * a) };
}

export function pointInPolygon(p: Vec2, points: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const a = points[i];
    const b = points[j];
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

/**
 * Een punt dat zeker binnen de polygoon ligt (voor labels), ook bij L-vormen.
 * Probeert eerst het zwaartepunt, daarna een raster van kandidaten.
 */
export function interiorPoint(points: Vec2[]): Vec2 {
  const c = centroid(points);
  if (pointInPolygon(c, points)) return c;
  const xs = points.map((p) => p.x);
  const zs = points.map((p) => p.z);
  const [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  let best = c;
  let bestScore = -Infinity;
  for (let i = 1; i < 12; i += 1) {
    for (let j = 1; j < 12; j += 1) {
      const q = { x: minX + ((maxX - minX) * i) / 12, z: minZ + ((maxZ - minZ) * j) / 12 };
      if (!pointInPolygon(q, points)) continue;
      const score = -Math.hypot(q.x - c.x, q.z - c.z);
      if (score > bestScore) {
        bestScore = score;
        best = q;
      }
    }
  }
  return best;
}

/**
 * Knipt een polygoon af op het halfvlak dot(p - origin, normal) >= 0
 * (Sutherland–Hodgman). Werkt voor convexe en licht concave wandcontouren.
 */
export function clipHalfPlane(points: Vec2[], origin: Vec2, normal: Vec2): Vec2[] {
  const out: Vec2[] = [];
  const side = (p: Vec2) => (p.x - origin.x) * normal.x + (p.z - origin.z) * normal.z;
  for (let i = 0; i < points.length; i += 1) {
    const p = points[i];
    const q = points[(i + 1) % points.length];
    const sp = side(p);
    const sq = side(q);
    if (sp >= 0) out.push(p);
    if (sp >= 0 !== sq >= 0) {
      const t = sp / (sp - sq);
      out.push({ x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t });
    }
  }
  return out;
}

/** True als de polygoon met de klok mee loopt in het (x, z)-vlak. */
export const isClockwise = (points: Vec2[]) => signedArea(points) < 0;

/** Verwijdert dubbele en collineaire punten. */
export function simplifyPolygon(points: Vec2[], tol = 1e-6): Vec2[] {
  const out: Vec2[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.z - last.z) > tol) out.push(p);
  }
  if (out.length > 1 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].z - out[out.length - 1].z) <= tol) out.pop();
  let changed = true;
  while (changed && out.length > 3) {
    changed = false;
    for (let i = 0; i < out.length; i += 1) {
      const a = out[(i - 1 + out.length) % out.length];
      const b = out[i];
      const c = out[(i + 1) % out.length];
      if (Math.abs(cross(sub(b, a), sub(c, b))) < tol) {
        out.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return out;
}
