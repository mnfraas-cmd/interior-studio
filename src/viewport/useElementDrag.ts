import { snapTo, roundMeters } from '../core/units';
import { LIMITS, clamp } from '../model/limits';
import type { BlockElement, RoomElement } from '../model/types';
import { useProjectStore } from '../store/projectStore';
import { dragOrigin } from '../store/transient';
import { useUiStore } from '../store/uiStore';
import { useGroundDrag } from './useGroundDrag';

/** Verplaatsen van een kamer (fase 1) of blok, met snapping van de hoek op het raster. */
export function useElementDrag(element: RoomElement | BlockElement, floorElevation: number) {
  return useGroundDrag({
    enabled: true,
    floorElevation,
    label: `${element.name} verplaatsen`,
    onSelect: () => useUiStore.getState().select(element.id),
    onMove: (start, current) => {
      const original = dragOrigin().elements.find((e) => e.id === element.id);
      if (!original || (original.type !== 'room' && original.type !== 'block')) return;
      const origin = original.position;
      let x = origin.x + current.x - start.x;
      let z = origin.z + current.z - start.z;
      const { gridSize } = useProjectStore.getState().project.settings;
      if (useUiStore.getState().snapping) {
        const corner = element.type === 'room' || element.rotation === 0;
        const hw = corner ? element.width / 2 : 0;
        const hd = corner ? element.depth / 2 : 0;
        x = snapTo(x - hw, gridSize) + hw;
        z = snapTo(z - hd, gridSize) + hd;
      }
      x = roundMeters(clamp(x, -LIMITS.maxCoordinate, LIMITS.maxCoordinate));
      z = roundMeters(clamp(z, -LIMITS.maxCoordinate, LIMITS.maxCoordinate));
      useProjectStore.getState().updateTransient((draft) => {
        const target = draft.elements.find((e) => e.id === element.id);
        if (target && (target.type === 'room' || target.type === 'block')) target.position = { x, z };
      });
    },
  });
}
