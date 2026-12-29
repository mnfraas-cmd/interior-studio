import { useEffect, useMemo, useState } from 'react';
import { useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import type { Material } from '../model/materials';
import type { SurfaceFinish } from '../model/types';
import { useMaterialStore } from '../store/materialStore';
import { useProjectStore } from '../store/projectStore';
import { SurfaceMaterialHandle, type SurfaceContext } from './surfaceMaterial';

/** Het materiaal zoals het in het open project staat (de projectkopie), anders uit de bibliotheek. */
export function useMaterialById(id: string | null | undefined): Material | undefined {
  const fromProject = useProjectStore((s) => (id ? s.project.materials.find((m) => m.id === id) : undefined));
  const fromLibrary = useMaterialStore((s) => (id && !fromProject ? s.materials.find((m) => m.id === id) : undefined));
  return fromProject ?? fromLibrary;
}

/**
 * Three.js-materiaal voor een oppervlak met een bibliotheekmateriaal, of null zonder materiaal.
 * `override` laat een ander materiaal zien zonder het project te wijzigen (vergelijken).
 */
export function useSurfaceMaterial(finish: SurfaceFinish | null | undefined, ctx: SurfaceContext, override?: Material | null): THREE.Material | null {
  const fromStore = useMaterialById(finish?.materialId);
  const material = override === undefined ? fromStore : override ?? undefined;
  const invalidate = useThree((s) => s.invalidate);
  const [, setTick] = useState(0);
  const handle = useMemo(() => (material ? new SurfaceMaterialHandle() : null), [!!material]);
  useEffect(() => () => handle?.dispose(), [handle]);
  const ctxKey = JSON.stringify(ctx);
  const finishKey = JSON.stringify(finish ?? null);
  useEffect(() => {
    if (!handle || !material) return;
    handle.update(material, finish ?? null, ctx, () => {
      setTick((t) => t + 1);
      invalidate();
    });
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle, material, finishKey, ctxKey, invalidate]);
  return handle?.material ?? null;
}

/**
 * Materialen per meubelonderdeel (materiaalslot) van één geplaatst exemplaar.
 * Box-projectie in meters, want meubelmodellen hebben geen fysieke UV's.
 */
export function useSlotMaterials(overrides: Record<string, { materialId?: string | null } | undefined>, rotations: Record<string, number> = {}): Map<string, THREE.Material> {
  const projectMaterials = useProjectStore((s) => s.project.materials);
  const libraryMaterials = useMaterialStore((s) => s.materials);
  const invalidate = useThree((s) => s.invalidate);
  const [tick, setTick] = useState(0);
  const key = JSON.stringify(Object.entries(overrides).map(([k, v]) => [k, v?.materialId ?? null]));
  const rotKey = JSON.stringify(rotations);
  const handles = useMemo(() => {
    const map = new Map<string, { handle: SurfaceMaterialHandle; id: string }>();
    for (const [slot, o] of Object.entries(overrides)) if (o?.materialId) map.set(slot, { handle: new SurfaceMaterialHandle(), id: o.materialId });
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => () => handles.forEach((h) => h.handle.dispose()), [handles]);
  useEffect(() => {
    for (const [slot, { handle, id }] of handles) {
      const m = projectMaterials.find((x) => x.id === id) ?? libraryMaterials.find((x) => x.id === id);
      // Nerfrichting per onderdeel: draaiing van het patroon op het onderdeel.
      if (m) handle.update(m, { materialId: id, offsetU: 0, offsetV: 0, rotation: rotations[slot] ?? 0 }, { kind: 'box' }, () => (setTick((t) => t + 1), invalidate()));
    }
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handles, projectMaterials, libraryMaterials, invalidate, rotKey]);
  return useMemo(() => {
    const out = new Map<string, THREE.Material>();
    for (const [slot, { handle, id }] of handles) if (projectMaterials.some((x) => x.id === id) || libraryMaterials.some((x) => x.id === id)) out.set(slot, handle.material);
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handles, projectMaterials, libraryMaterials, tick]);
}
