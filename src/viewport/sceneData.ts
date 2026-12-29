import { createContext, useContext, useMemo } from 'react';
import { computeWallGeometries, type WallGeometry } from '../core/walls';
import { allFaceSurfaces, effectiveFinishes, type FaceSurface } from '../core/surfaces';
import type { SurfaceFinish } from '../model/types';
import type { AreaElement, DesignElement, Floor, OpeningElement, Vec2, WallElement } from '../model/types';
import { useProjectStore } from '../store/projectStore';
import { useActiveFloor } from '../store/selectors';

/** Alles wat de weergave van de actieve verdieping nodig heeft, één keer berekend per wijziging. */
export interface FloorScene {
  floor: Floor;
  elements: DesignElement[];
  walls: WallElement[];
  openings: OpeningElement[];
  areas: AreaElement[];
  geometries: Map<string, WallGeometry>;
  /** Punten waarop gesnapt kan worden naast de muren (vloerpunten, maatlijnen). */
  snapPoints: Vec2[];
  /** Alle wandvlakken met hun effectieve afwerking (behang dat doorloopt rondom hoeken). */
  faces: FaceSurface[];
  finishes: Map<string, SurfaceFinish>;
}

export function useFloorSceneData(): FloorScene {
  const elements = useProjectStore((s) => s.project.elements);
  const floor = useActiveFloor();
  return useMemo(() => {
    const onFloor = elements.filter((e) => e.floorId === floor.id);
    const walls = onFloor.filter((e): e is WallElement => e.type === 'wall');
    const openings = onFloor.filter((e): e is OpeningElement => e.type === 'opening');
    const areas = onFloor.filter((e): e is AreaElement => e.type === 'area');
    const snapPoints: Vec2[] = [];
    for (const e of onFloor) {
      if (e.type === 'area') snapPoints.push(...e.points);
      if (e.type === 'dimension' || e.type === 'guide') snapPoints.push(e.a, e.b);
    }
    const geometries = computeWallGeometries(walls, openings);
    const faces = allFaceSurfaces(geometries.values());
    return { floor, elements: onFloor, walls, openings, areas, geometries, snapPoints, faces, finishes: effectiveFinishes(faces) };
  }, [elements, floor]);
}

export const FloorSceneContext = createContext<FloorScene | null>(null);

export function useFloorScene(): FloorScene {
  const scene = useContext(FloorSceneContext);
  if (!scene) throw new Error('FloorSceneContext ontbreekt');
  return scene;
}
