import type { DesignElement, Project } from '../model/types';
import { useProjectStore } from './projectStore';

/** Het project zoals het was bij het begin van de huidige sleepbeweging. */
export function dragOrigin(): Project {
  const s = useProjectStore.getState();
  return s.transientStart ?? s.project;
}

export function originalElement<T extends DesignElement['type']>(id: string, type: T): Extract<DesignElement, { type: T }> | null {
  const e = dragOrigin().elements.find((x) => x.id === id);
  return e && e.type === type ? (e as Extract<DesignElement, { type: T }>) : null;
}
