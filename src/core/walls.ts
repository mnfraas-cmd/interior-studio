import type { OpeningElement, Vec2, WallElement, WallSide } from '../model/types';
import { clipHalfPlane } from './polygon';
import {
  add,
  closestOnSegment,
  cross,
  distance,
  dot,
  intersectLines,
  leftNormal,
  normalize,
  scale,
  sub,
} from './vec';

/**
 * Wandgeometrie: aansluitingen, contouren en wandvlakken.
 *
 * Een muur is een hartlijn a → b met een dikte. Uiteinden die samenvallen
 * met uiteinden van andere muren worden in verstek gezet; een uiteinde dat
 * op een andere muur uitkomt (T-aansluiting) wordt afgekapt op het wandvlak
 * van die muur. Alles is in meters; u is de afstand langs de muur vanaf a.
 */

export const JOIN_TOLERANCE = 0.005;

export interface WallFrame {
  a: Vec2;
  b: Vec2;
  /** Eenheidsrichting a → b. */
  d: Vec2;
  /** Linkernormaal. */
  n: Vec2;
  length: number;
  thickness: number;
}

export type EndKind = 'free' | 'joined' | 'tee';

export interface WallEnd {
  kind: EndKind;
  /** Hoekpunt aan de linkerzijde van de muur (niet van de uitgaande richting). */
  left: Vec2;
  right: Vec2;
  /** Knooppunt dat in de contour wordt opgenomen bij drie of meer muren. */
  center?: Vec2;
}

export interface OpeningSpan {
  opening: OpeningElement;
  u0: number;
  u1: number;
  bottom: number;
  top: number;
}

export interface WallGeometry {
  wall: WallElement;
  frame: WallFrame;
  start: WallEnd;
  end: WallEnd;
  /** Bovenaanzicht van de muur, inclusief verstek. */
  footprint: Vec2[];
  /** Bereik langs de muur van ieder wandvlak. */
  faces: Record<WallSide, { u0: number; u1: number }>;
  openings: OpeningSpan[];
}

export function wallFrame(wall: WallElement): WallFrame {
  const delta = sub(wall.b, wall.a);
  const d = normalize(delta);
  return { a: wall.a, b: wall.b, d, n: leftNormal(d), length: Math.hypot(delta.x, delta.z), thickness: wall.thickness };
}

export const uAlong = (frame: WallFrame, p: Vec2) => dot(sub(p, frame.a), frame.d);
export const pointAt = (frame: WallFrame, u: number, s = 0): Vec2 => add(add(frame.a, scale(frame.d, u)), scale(frame.n, s));

interface EndRef {
  wall: WallElement;
  frame: WallFrame;
  atStart: boolean;
  /** Uitgaande richting vanaf het knooppunt, de muur in. */
  out: Vec2;
}

function endRef(wall: WallElement, frame: WallFrame, atStart: boolean): EndRef {
  return { wall, frame, atStart, out: atStart ? frame.d : scale(frame.d, -1) };
}

/** Randen van een muur gezien vanaf een uiteinde: links en rechts van de uitgaande richting. */
function edgesFrom(point: Vec2, ref: EndRef) {
  const nOut = leftNormal(ref.out);
  const half = ref.wall.thickness / 2;
  return {
    left: { p: add(point, scale(nOut, half)), d: ref.out },
    right: { p: add(point, scale(nOut, -half)), d: ref.out },
  };
}

function squareEnd(point: Vec2, ref: EndRef): { leftOut: Vec2; rightOut: Vec2 } {
  const e = edgesFrom(point, ref);
  return { leftOut: e.left.p, rightOut: e.right.p };
}

/** Accepteert een verstekpunt alleen als het niet absurd ver weg ligt (zeer scherpe hoeken). */
function reasonable(point: Vec2 | null, origin: Vec2, maxThickness: number): Vec2 | null {
  if (!point) return null;
  return distance(point, origin) <= Math.max(maxThickness * 4, 0.05) ? point : null;
}

function toWallSides(ref: EndRef, leftOut: Vec2, rightOut: Vec2) {
  // Aan het begin valt 'links van uitgaand' samen met de linkerzijde van de muur, aan het eind met de rechter.
  return ref.atStart ? { left: leftOut, right: rightOut } : { left: rightOut, right: leftOut };
}

function computeEnd(ref: EndRef, all: { wall: WallElement; frame: WallFrame }[], tol: number): WallEnd {
  const point = ref.atStart ? ref.wall.a : ref.wall.b;

  // Andere muren met een uiteinde op dit punt.
  const others: EndRef[] = [];
  for (const o of all) {
    if (o.wall.id === ref.wall.id) continue;
    if (distance(o.wall.a, point) <= tol) others.push(endRef(o.wall, o.frame, true));
    else if (distance(o.wall.b, point) <= tol) others.push(endRef(o.wall, o.frame, false));
  }

  if (others.length > 0) {
    const node = [ref, ...others].sort((p, q) => Math.atan2(p.out.z, p.out.x) - Math.atan2(q.out.z, q.out.x));
    const i = node.indexOf(ref);
    const next = node[(i + 1) % node.length];
    const prev = node[(i - 1 + node.length) % node.length];
    const own = edgesFrom(point, ref);
    const maxT = Math.max(...node.map((r) => r.wall.thickness));
    const square = squareEnd(point, ref);

    const nextEdges = edgesFrom(point, next);
    const prevEdges = edgesFrom(point, prev);
    const leftOut =
      reasonable(intersectLines(own.left.p, own.left.d, nextEdges.right.p, nextEdges.right.d), point, maxT) ??
      square.leftOut;
    const rightOut =
      reasonable(intersectLines(own.right.p, own.right.d, prevEdges.left.p, prevEdges.left.d), point, maxT) ??
      square.rightOut;

    return { kind: 'joined', ...toWallSides(ref, leftOut, rightOut), center: node.length >= 3 ? point : undefined };
  }

  // T-aansluiting: het uiteinde ligt op de hartlijn van een andere muur.
  for (const o of all) {
    if (o.wall.id === ref.wall.id) continue;
    const hit = closestOnSegment(point, o.wall.a, o.wall.b);
    if (hit.dist > tol || hit.t <= 1e-6 || hit.t >= 1 - 1e-6) continue;
    const farEnd = ref.atStart ? ref.wall.b : ref.wall.a;
    const side = Math.sign(cross(o.frame.d, sub(farEnd, o.wall.a))) || 1;
    const facePoint = add(o.wall.a, scale(o.frame.n, (side * o.wall.thickness) / 2));
    const own = edgesFrom(point, ref);
    const l = intersectLines(own.left.p, own.left.d, facePoint, o.frame.d);
    const r = intersectLines(own.right.p, own.right.d, facePoint, o.frame.d);
    if (l && r) return { kind: 'tee', ...toWallSides(ref, l, r) };
  }

  const square = squareEnd(point, ref);
  return { kind: 'free', ...toWallSides(ref, square.leftOut, square.rightOut) };
}

export function openingSpans(wall: WallElement, frame: WallFrame, openings: OpeningElement[]): OpeningSpan[] {
  return openings
    .filter((o) => o.wallId === wall.id)
    .map((o) => ({
      opening: o,
      u0: Math.max(0, o.offset - o.width / 2),
      u1: Math.min(frame.length, o.offset + o.width / 2),
      bottom: Math.max(0, o.sill),
      top: Math.min(wall.height, o.sill + o.height),
    }))
    .filter((s) => s.u1 - s.u0 > 1e-4 && s.top - s.bottom > 1e-4)
    .sort((p, q) => p.u0 - q.u0);
}

/** Berekent de geometrie van alle muren op één verdieping. */
export function computeWallGeometries(
  walls: WallElement[],
  openings: OpeningElement[] = [],
  tol = JOIN_TOLERANCE,
): Map<string, WallGeometry> {
  const prepared = walls
    .map((wall) => ({ wall, frame: wallFrame(wall) }))
    .filter((w) => w.frame.length > 1e-6 && w.wall.thickness > 0);
  const result = new Map<string, WallGeometry>();

  for (const { wall, frame } of prepared) {
    const start = computeEnd(endRef(wall, frame, true), prepared, tol);
    const end = computeEnd(endRef(wall, frame, false), prepared, tol);
    const footprint: Vec2[] = [start.right, end.right];
    if (end.center) footprint.push(end.center);
    footprint.push(end.left, start.left);
    if (start.center) footprint.push(start.center);

    result.set(wall.id, {
      wall,
      frame,
      start,
      end,
      footprint,
      faces: {
        left: { u0: uAlong(frame, start.left), u1: uAlong(frame, end.left) },
        right: { u0: uAlong(frame, start.right), u1: uAlong(frame, end.right) },
      },
      openings: openingSpans(wall, frame, openings),
    });
  }
  return result;
}

/** Contour van een muur, afgeknipt op een stuk langs de muur (u van lo tot hi). */
export function clipFootprint(geometry: WallGeometry, lo: number, hi: number): Vec2[] {
  const { frame } = geometry;
  let poly = geometry.footprint;
  if (Number.isFinite(lo)) poly = clipHalfPlane(poly, pointAt(frame, lo), frame.d);
  if (Number.isFinite(hi)) poly = clipHalfPlane(poly, pointAt(frame, hi), scale(frame.d, -1));
  return poly;
}

/** De dichte stukken van de contour in het bovenaanzicht, met de openingen eruit gesneden. */
export function solidFootprintPieces(geometry: WallGeometry): Vec2[][] {
  const pieces: Vec2[][] = [];
  let lo = -Infinity;
  for (const span of mergeSpans(geometry.openings)) {
    pieces.push(clipFootprint(geometry, lo, span.u0));
    lo = span.u1;
  }
  pieces.push(clipFootprint(geometry, lo, Infinity));
  return pieces.filter((p) => p.length >= 3);
}

function mergeSpans(spans: OpeningSpan[]): { u0: number; u1: number }[] {
  const merged: { u0: number; u1: number }[] = [];
  for (const s of spans) {
    const last = merged[merged.length - 1];
    if (last && s.u0 <= last.u1) last.u1 = Math.max(last.u1, s.u1);
    else merged.push({ u0: s.u0, u1: s.u1 });
  }
  return merged;
}

export interface FaceRect {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

/**
 * Verdeelt een wandvlak in rechthoeken zonder de openingen.
 * Het vlak loopt van faceU0 tot faceU1 en van 0 tot de wandhoogte.
 */
export function faceRects(faceU0: number, faceU1: number, height: number, spans: OpeningSpan[]): FaceRect[] {
  const lo = Math.min(faceU0, faceU1);
  const hi = Math.max(faceU0, faceU1);
  const cuts = new Set<number>([lo, hi]);
  for (const s of spans) {
    if (s.u0 > lo && s.u0 < hi) cuts.add(s.u0);
    if (s.u1 > lo && s.u1 < hi) cuts.add(s.u1);
  }
  const xs = [...cuts].sort((p, q) => p - q);
  const rects: FaceRect[] = [];
  for (let i = 0; i < xs.length - 1; i += 1) {
    const u0 = xs[i];
    const u1 = xs[i + 1];
    if (u1 - u0 < 1e-6) continue;
    const mid = (u0 + u1) / 2;
    const holes = spans
      .filter((s) => s.u0 <= mid && s.u1 >= mid)
      .map((s) => [s.bottom, s.top] as const)
      .sort((p, q) => p[0] - q[0]);
    let v = 0;
    for (const [b, t] of holes) {
      if (b > v + 1e-6) rects.push({ u0, u1, v0: v, v1: b });
      v = Math.max(v, t);
    }
    if (height > v + 1e-6) rects.push({ u0, u1, v0: v, v1: height });
  }
  return rects;
}

export interface FaceInfo {
  side: WallSide;
  length: number;
  grossArea: number;
  netArea: number;
}

/** Afmetingen van een wandvlak: lengte, bruto en netto oppervlak (zonder openingen). */
export function faceInfo(geometry: WallGeometry, side: WallSide): FaceInfo {
  const { u0, u1 } = geometry.faces[side];
  const h = geometry.wall.height;
  const rects = faceRects(u0, u1, h, geometry.openings);
  const length = Math.abs(u1 - u0);
  return {
    side,
    length,
    grossArea: length * h,
    netArea: rects.reduce((sum, r) => sum + (r.u1 - r.u0) * (r.v1 - r.v0), 0),
  };
}
