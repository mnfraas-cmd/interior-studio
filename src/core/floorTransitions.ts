import type { AreaElement, DesignElement, OpeningElement, Vec2, WallElement } from '../model/types';
import { pointInPolygon } from './polygon';

export interface FloorTransition {
  openingId: string;
  center: Vec2;
  /** Richting langs de muur (eenheidsvector). */
  dir: Vec2;
  width: number;
  depth: number;
  areas: [string, string];
}

/**
 * Deuren en doorgangen waar aan weerszijden een andere vloer ligt. Daar hoort een
 * overgangsprofiel (of een bewuste naad). Ruimtes met dezelfde vloer krijgen geen profiel:
 * daar loopt het patroon door (vloer-UV's zijn wereldcoördinaten).
 */
export function floorTransitions(elements: DesignElement[], floorId: string): FloorTransition[] {
  const areas = elements.filter((e): e is AreaElement => e.type === 'area' && e.floorId === floorId);
  const walls = new Map(elements.filter((e): e is WallElement => e.type === 'wall').map((w) => [w.id, w]));
  const out: FloorTransition[] = [];
  for (const o of elements) {
    if (o.type !== 'opening' || o.floorId !== floorId || o.kind === 'window') continue;
    const op = o as OpeningElement;
    const w = walls.get(op.wallId);
    if (!w) continue;
    const dx = w.b.x - w.a.x;
    const dz = w.b.z - w.a.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) continue;
    const dir = { x: dx / len, z: dz / len };
    const n = { x: -dir.z, z: dir.x };
    const center = { x: w.a.x + dir.x * op.offset, z: w.a.z + dir.z * op.offset };
    const reach = w.thickness / 2 + 0.08;
    const side = (s: number) => areas.find((a) => pointInPolygon({ x: center.x + n.x * reach * s, z: center.z + n.z * reach * s }, a.points));
    const left = side(1);
    const right = side(-1);
    if (!left || !right || left.id === right.id) continue;
    if ((left.finish.materialId ?? null) === (right.finish.materialId ?? null)) continue;
    out.push({ openingId: op.id, center, dir, width: op.width, depth: w.thickness, areas: [left.id, right.id] });
  }
  return out;
}
