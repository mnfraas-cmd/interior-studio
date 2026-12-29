import { useProjectStore } from './projectStore';
import { useUiStore } from './uiStore';
import type { DesignElement, Floor, Underlay } from '../model/types';

/** De actieve verdieping; valt terug op de eerste als de keuze niet (meer) bestaat. */
export function useActiveFloor(): Floor {
  const floors = useProjectStore((s) => s.project.floors);
  const activeId = useUiStore((s) => s.activeFloorId);
  return floors.find((f) => f.id === activeId) ?? floors[0];
}

export function useSelectedElement(): DesignElement | null {
  const elements = useProjectStore((s) => s.project.elements);
  const selectedId = useUiStore((s) => s.selectedId);
  return elements.find((e) => e.id === selectedId) ?? null;
}

export function useSelectedUnderlay(): Underlay | null {
  const underlays = useProjectStore((s) => s.project.underlays);
  const selectedId = useUiStore((s) => s.selectedId);
  return underlays.find((u) => u.id === selectedId) ?? null;
}
