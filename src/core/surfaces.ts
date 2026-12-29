import type { SurfaceFinish, Vec2, WallSide } from '../model/types';
import { normalizeFinish } from '../model/types';
import { faceRects, pointAt, type WallGeometry } from './walls';

/**
 * Wandvlakken als zelfstandige oppervlakken: lengte, hoogte, netto oppervlak en de
 * aansluiting op het volgende vlak (voor behang dat doorloopt rondom een hoek).
 *
 * Lokale x loopt van links naar rechts zoals de kijker het vlak ziet; de UV-coördinaat
 * van de 3D-geometrie is `origin + x` (zie viewport/geometryBuilders.ts).
 */

export interface FaceSurface {
  wallId: string;
  side: WallSide;
  name: string;
  /** Eindpunten links en rechts gezien vanaf de kijker. */
  left: Vec2;
  right: Vec2;
  length: number;
  height: number;
  /** UV-u van de linkerrand. */
  origin: number;
  grossArea: number;
  netArea: number;
  /** Openingen in lokale vlakcoördinaten. */
  openings: { x0: number; x1: number; bottom: number; top: number; openingId: string }[];
  finish: SurfaceFinish;
}

export function faceSurface(g: WallGeometry, side: WallSide): FaceSurface {
  const { u0, u1 } = g.faces[side];
  const lo = Math.min(u0, u1);
  const hi = Math.max(u0, u1);
  const s = side === 'left' ? g.frame.thickness / 2 : -g.frame.thickness / 2;
  const height = g.wall.height;
  const length = hi - lo;
  const rects = faceRects(lo, hi, height, g.openings);
  const net = rects.reduce((sum, r) => sum + (r.u1 - r.u0) * (r.v1 - r.v0), 0);
  // Linkerrand: links = lage u; rechts = hoge u (de rechterzijde kijkt de andere kant op).
  const leftU = side === 'left' ? lo : hi;
  const rightU = side === 'left' ? hi : lo;
  const toLocal = (u: number) => (side === 'left' ? u - lo : hi - u);
  const openings = g.openings
    .filter((o) => o.u1 > lo + 1e-6 && o.u0 < hi - 1e-6)
    .map((o) => {
      const a = toLocal(Math.max(o.u0, lo));
      const b = toLocal(Math.min(o.u1, hi));
      return { x0: Math.min(a, b), x1: Math.max(a, b), bottom: o.bottom, top: Math.min(o.top, height), openingId: o.opening.id };
    })
    .sort((a, b) => a.x0 - b.x0);
  return {
    wallId: g.wall.id,
    side,
    name: `${g.wall.name} · ${side === 'left' ? 'linkerzijde' : 'rechterzijde'}`,
    left: pointAt(g.frame, leftU, s),
    right: pointAt(g.frame, rightU, s),
    length,
    height,
    origin: side === 'left' ? lo : -hi,
    grossArea: length * height,
    netArea: net,
    openings,
    finish: normalizeFinish(g.wall.faces?.[side]),
  };
}

export function allFaceSurfaces(geometries: Iterable<WallGeometry>): FaceSurface[] {
  const out: FaceSurface[] = [];
  for (const g of geometries) for (const side of ['left', 'right'] as const) out.push(faceSurface(g, side));
  return out;
}

const close = (a: Vec2, b: Vec2, tol = 0.02) => Math.hypot(a.x - b.x, a.z - b.z) <= tol;

export const faceKey = (wallId: string, side: WallSide) => `${wallId}:${side}`;

/**
 * Doorlopend patroon rondom hoeken.
 *
 * Een vlak met `continuous` sluit aan op het vlak links ervan (zelfde materiaal, rechterrand
 * van dat vlak valt samen met de linkerrand van dit vlak). Het patroon loopt dan door alsof de
 * wanden één lange wand zijn: de aanzet van dit vlak = aanzet van het vorige vlak − diens lengte.
 *
 * Geeft per vlak de effectieve afwerking terug. Een vlak zonder `continuous` begint opnieuw.
 */
export function effectiveFinishes(faces: FaceSurface[]): Map<string, SurfaceFinish> {
  const result = new Map<string, SurfaceFinish>();
  const byKey = new Map(faces.map((f) => [faceKey(f.wallId, f.side), f]));
  const predecessor = (f: FaceSurface): FaceSurface | null => {
    if (!f.finish.continuous || !f.finish.materialId) return null;
    return faces.find((o) => o !== f && o.finish.materialId === f.finish.materialId && close(o.right, f.left)) ?? null;
  };
  const visiting = new Set<string>();
  const resolve = (f: FaceSurface): SurfaceFinish => {
    const key = faceKey(f.wallId, f.side);
    const known = result.get(key);
    if (known) return known;
    visiting.add(key);
    const prev = predecessor(f);
    let finish = f.finish;
    // Een gesloten rondgang (alle vlakken doorlopend) begint bij het vlak waar de kring sluit.
    if (prev && byKey.has(faceKey(prev.wallId, prev.side)) && !visiting.has(faceKey(prev.wallId, prev.side))) {
      const p = resolve(prev);
      finish = { ...f.finish, stripStart: (p.stripStart ?? 0) - prev.length, offsetU: p.offsetU, offsetV: p.offsetV, rotation: p.rotation };
    }
    visiting.delete(key);
    result.set(key, finish);
    return finish;
  };
  for (const f of faces) resolve(f);
  return result;
}
