import type * as THREE from 'three';
import type { SurfaceTarget } from '../model/surfaceTarget';
import { useProjectStore } from '../store/projectStore';

/**
 * Van raycast-treffers naar een oppervlak. De meshes dragen hun herkomst in userData:
 * wandvlak { wallId, side }, 2D-muur { wallId2d }, vloer { areaId }, plafond { ceilingOf },
 * maatwerk { blockId }, meubel { furnitureId } met onderdelen { slot }.
 */
export function pickSurfaceFromHits(hits: THREE.Intersection[]): SurfaceTarget | null {
  for (const hit of hits) {
    const d = hit.object.userData as Record<string, unknown>;
    if (typeof d.wallId === 'string' && (d.side === 'left' || d.side === 'right')) return { kind: 'wall', wallId: d.wallId, side: d.side };
    if (typeof d.wallId2d === 'string') {
      const wall = useProjectStore.getState().project.elements.find((e) => e.id === d.wallId2d);
      if (wall?.type !== 'wall') continue;
      // In 2D: de zijde waar je op klikt (links of rechts van de hartlijn a → b).
      const dx = wall.b.x - wall.a.x;
      const dz = wall.b.z - wall.a.z;
      const cross = dx * (hit.point.z - wall.a.z) - dz * (hit.point.x - wall.a.x);
      return { kind: 'wall', wallId: wall.id, side: cross > 0 ? 'left' : 'right' };
    }
    if (typeof d.ceilingOf === 'string') return { kind: 'ceiling', areaId: d.ceilingOf };
    if (typeof d.areaId === 'string') return { kind: 'floor', areaId: d.areaId };
    if (typeof d.blockId === 'string') return { kind: 'block', blockId: d.blockId };
    // Meubel: zoek het onderdeel; het onzichtbare klikvlak telt niet als onderdeel.
    let o: THREE.Object3D | null = hit.object;
    const slotsArr = d.slots as string[] | undefined;
    let slot: string | null = slotsArr && hit.face ? slotsArr[hit.face.materialIndex] ?? slotsArr[0] : typeof d.slot === 'string' ? d.slot : null;
    while (o && typeof o.userData.furnitureId !== 'string') o = o.parent;
    if (o) {
      const furnitureId = o.userData.furnitureId as string;
      if (!slot) {
        const next = hits.find((h) => {
          let p: THREE.Object3D | null = h.object;
          while (p && p !== o) p = p.parent;
          return p === o && typeof h.object.userData.slot === 'string';
        });
        slot = (next?.object.userData.slot as string | undefined) ?? null;
      }
      if (!slot) {
        const f = useProjectStore.getState().project.elements.find((e) => e.id === furnitureId);
        const product = f?.type === 'furniture' ? useProjectStore.getState().project.products.find((p) => p.id === f.productId) : undefined;
        slot = product?.slots[0]?.id ?? null;
      }
      if (slot) return { kind: 'slot', furnitureId, slot };
    }
  }
  return null;
}
