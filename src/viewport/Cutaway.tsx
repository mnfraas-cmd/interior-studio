import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { create } from 'zustand';
import { dot, normalize } from '../core/vec';
import { wallFrame } from '../core/walls';
import type { WallElement } from '../model/types';
import { useUiStore } from '../store/uiStore';
import { useFloorScene } from './sceneData';

/** Hoogte waarop verlaagde muren worden getoond, in meters. */
export const LOW_WALL_HEIGHT = 0.9;
export const CUT_WALL_HEIGHT = 0.12;

interface CutawayState {
  key: string;
  lowered: Set<string>;
  set: (ids: string[]) => void;
}

export const useCutawayStore = create<CutawayState>()((set, get) => ({
  key: '',
  lowered: new Set(),
  set: (ids) => {
    const key = [...ids].sort().join(',');
    if (key !== get().key) set({ key, lowered: new Set(ids) });
  },
}));

/**
 * Bepaalt welke muren tussen de camera en het kijkpunt staan.
 * Die worden in de 3D-weergave verlaagd, zodat je het interieur ziet.
 */
export function frontWalls(walls: WallElement[], camera: THREE.Vector3, target: THREE.Vector3): string[] {
  const view = normalize({ x: camera.x - target.x, z: camera.z - target.z });
  if (Math.hypot(camera.x - target.x, camera.z - target.z) < 1e-3) return [];
  // Bijna recht van boven: niets verbergen.
  const horizontal = Math.hypot(camera.x - target.x, camera.z - target.z);
  if (Math.atan2(camera.y - target.y, horizontal) > THREE.MathUtils.degToRad(72)) return [];
  return walls
    .filter((w) => {
      const f = wallFrame(w);
      const mid = { x: (w.a.x + w.b.x) / 2 - target.x, z: (w.a.z + w.b.z) / 2 - target.z };
      const facing = Math.abs(dot(f.n, view)) > 0.3;
      return facing && dot(mid, view) > 0.4;
    })
    .map((w) => w.id);
}

export function CutawayController() {
  const scene = useFloorScene();
  const mode = useUiStore((s) => s.wallDisplay);
  const is3d = useUiStore((s) => s.viewMode === '3d');
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as {
    target: THREE.Vector3;
    addEventListener: (t: 'change', f: () => void) => void;
    removeEventListener: (t: 'change', f: () => void) => void;
  } | null;
  const setLowered = useCutawayStore((s) => s.set);

  useEffect(() => {
    if (!is3d || mode !== 'cutaway' || !controls?.target) {
      setLowered([]);
      return;
    }
    const update = () => setLowered(frontWalls(scene.walls, camera.position, controls.target));
    update();
    controls.addEventListener('change', update);
    return () => controls.removeEventListener('change', update);
  }, [is3d, mode, controls, camera, scene.walls, setLowered]);

  return null;
}
