import { furnitureOpeningConflicts } from './customPlacement';
import { convexOverlap, footprintCorners, footprintOf } from './furniture';
import { pointInPolygon } from './polygon';
import { allFaceSurfaces } from './surfaces';
import { computeWallGeometries } from './walls';
import type { Product } from '../model/product';
import type { AreaElement, DesignElement, FurnitureElement, OpeningElement, WallElement } from '../model/types';

/**
 * Een geplaatst product vervangen door een alternatief (fase 7). Het nieuwe exemplaar krijgt
 * altijd de werkelijke maten van het nieuwe product. Positie: het midden behouden, of de
 * achterkant (bijvoorbeeld tegen de muur). Oriëntatie: behouden of terug naar 0.
 */

export type AnchorMode = 'center' | 'back';

export function replacedElement(f: FurnitureElement, product: Product, opts: { anchor: AnchorMode; keepRotation: boolean }): FurnitureElement | null {
  if (!product.width || !product.depth || !product.height) return null;
  const rotation = opts.keepRotation ? f.rotation : 0;
  let position = { ...f.position };
  if (opts.anchor === 'back') {
    // Achterkant op dezelfde plek: verschuif langs de (oude) diepterichting.
    const shift = (product.depth - f.depth) / 2;
    position = { x: f.position.x + Math.sin(f.rotation) * shift, z: f.position.z + Math.cos(f.rotation) * shift };
  }
  return {
    ...f,
    productId: product.id,
    name: product.name,
    position,
    rotation,
    width: product.width,
    depth: product.depth,
    height: product.height,
    sizeLocked: true,
    // Andere materiaalslots: aanpassingen van het oude product gelden niet meer.
    slotOverrides: {},
  };
}

/** Wat botst er met het (vervangende) meubel? Lege lijst = past. */
export function placementConflicts(candidate: FurnitureElement, elements: DesignElement[], floorHeight: number): string[] {
  const onFloor = elements.filter((e) => e.floorId === candidate.floorId);
  const walls = onFloor.filter((e): e is WallElement => e.type === 'wall');
  const openings = onFloor.filter((e): e is OpeningElement => e.type === 'opening');
  const geoms = [...computeWallGeometries(walls, openings).values()];
  const poly = footprintCorners(footprintOf(candidate));
  const out: string[] = [];
  for (const g of geoms) if (candidate.elevation < g.wall.height && convexOverlap(poly, g.footprint)) out.push(`overlapt muur “${g.wall.name}”`);
  for (const o of onFloor) {
    if (o.type !== 'furniture' || o.id === candidate.id || o.height < 0.03) continue;
    const vertical = candidate.elevation < o.elevation + o.height && o.elevation < candidate.elevation + candidate.height;
    if (vertical && convexOverlap(poly, footprintCorners(footprintOf(o)))) out.push(`overlapt “${o.name}”`);
  }
  out.push(...furnitureOpeningConflicts(candidate, allFaceSurfaces(geoms)).map((m) => m.replace(/^.*?:\s*/, '')));
  if (candidate.elevation + candidate.height > floorHeight + 1e-6) out.push('hoger dan de verdieping');
  const areas = onFloor.filter((e): e is AreaElement => e.type === 'area');
  if (areas.length && !poly.every((p) => areas.some((a) => pointInPolygon(p, a.points)))) out.push('steekt buiten de ruimte');
  return [...new Set(out)];
}
