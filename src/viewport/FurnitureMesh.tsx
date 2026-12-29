import { useEffect, useMemo, useState } from 'react';
import { Html, Line } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { footprintCorners, footprintOf, snapToWall } from '../core/furniture';
import { snapTo } from '../core/units';
import type { Product } from '../model/product';
import type { FurnitureElement } from '../model/types';
import { useProjectStore } from '../store/projectStore';
import { dragOrigin } from '../store/transient';
import { useUiStore } from '../store/uiStore';
import { getProductTemplate, instantiate } from './modelCache';
import { buildParametric } from './parametricBuilder';
import { useFloorScene } from './sceneData';
import { VIEW_COLORS } from './theme';
import { useGroundDrag } from './useGroundDrag';
import { useSlotMaterials } from './useSurfaceMaterial';
import { buildCustom } from './customBuilder';
import { designSlotDefaults } from '../model/customProduct';

const originalMaterials = new WeakMap<THREE.Mesh, THREE.Material | THREE.Material[]>();

/** Het 3D-object van een product op de maten van het geplaatste exemplaar. */
export function useFurnitureObject(product: Product | undefined, f: Pick<FurnitureElement, 'width' | 'depth' | 'height' | 'slotOverrides'>) {
  const [template, setTemplate] = useState<THREE.Object3D | null>(null);
  const [error, setError] = useState<string | null>(null);
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    setTemplate(null);
    setError(null);
    if (!product) return;
    const promise = getProductTemplate(product);
    if (!promise) return;
    let cancelled = false;
    promise
      .then((t) => !cancelled && (setTemplate(t), invalidate()))
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [product, invalidate]);

  const overridesKey = JSON.stringify(f.slotOverrides);
  // Maatwerk: het ontwerp levert per onderdeel een standaardmateriaal en nerfrichting; het exemplaar kan afwijken.
  const defaults = useMemo(() => (product?.model?.kind === 'custom' ? designSlotDefaults(product.model.design) : null), [product]);
  const merged = useMemo(() => {
    if (!defaults) return f.slotOverrides;
    const out: Record<string, { materialId?: string | null; color?: string }> = { ...defaults.materials };
    for (const [k, v] of Object.entries(f.slotOverrides)) if (v && v.materialId !== undefined) out[k] = { ...out[k], ...v };
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaults, overridesKey]);
  const slotMaterials = useSlotMaterials(merged, defaults?.rotations);
  const result = useMemo(() => {
    if (!product?.model) return { object: null, error };
    if (product.model.kind === 'custom') {
      // Maatwerk staat altijd op ware grootte; afwijkende maten schalen het ontwerp niet (bewerk het in de editor).
      const obj = buildCustom(product.model.design);
      obj.traverse((o) => {
        const mesh = o as THREE.Mesh;
        const color = mesh.isMesh ? f.slotOverrides[mesh.userData.slot as string]?.color : undefined;
        if (color) (mesh.material as THREE.MeshStandardMaterial).color.set(color);
      });
      return { object: obj as THREE.Object3D, error: null };
    }
    if (product.model.kind === 'parametric') {
      const colors = Object.fromEntries(product.slots.map((s) => [s.id, f.slotOverrides[s.id]?.color ?? s.color]));
      return { object: buildParametric(product.model.shape, product.model.params, { width: f.width, depth: f.depth, height: f.height }, colors) as THREE.Object3D, error: null };
    }
    if (!template || !product.width || !product.depth || !product.height) return { object: null, error };
    const obj = instantiate(template, f.slotOverrides);
    const wrapper = new THREE.Group();
    wrapper.add(obj);
    // Alleen afwijken van de productmaat als dat expliciet is gekozen (sizeLocked = false).
    obj.scale.set(f.width / product.width, f.height / product.height, f.depth / product.depth);
    return { object: wrapper as THREE.Object3D, error: null };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product, template, f.width, f.depth, f.height, overridesKey, error]);

  // Materiaal per onderdeel; alleen voor dit exemplaar (andere exemplaren van hetzelfde product veranderen niet).
  useMemo(() => {
    result.object?.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      // Een mesh kan meerdere materialen hebben: per materiaal een eigen slot.
      const slots = (mesh.userData.slots as string[] | undefined) ?? [mesh.userData.slot as string];
      if (!originalMaterials.has(mesh)) originalMaterials.set(mesh, mesh.material);
      const orig = originalMaterials.get(mesh)!;
      const list = Array.isArray(orig) ? orig : [orig];
      const next = list.map((m, i) => (slots[i] ? slotMaterials.get(slots[i]) : undefined) ?? m);
      mesh.material = Array.isArray(orig) ? next : next[0];
    });
  }, [result.object, slotMaterials]);
  return result;
}

interface Props {
  furniture: FurnitureElement;
  product: Product | undefined;
  floorElevation: number;
  overlapping: boolean;
}

export function FurnitureMesh({ furniture: f, product, floorElevation, overlapping }: Props) {
  const selected = useUiStore((s) => s.selectedId === f.id);
  const is2d = useUiStore((s) => s.viewMode === '2d');
  const scene = useFloorScene();
  const { object, error } = useFurnitureObject(product, f);

  const drag = useGroundDrag({
    enabled: true,
    floorElevation,
    label: `${f.name} verplaatsen`,
    onSelect: () => useUiStore.getState().select(f.id),
    onMove: (start, current) => {
      const original = dragOrigin().elements.find((e) => e.id === f.id);
      if (!original || original.type !== 'furniture') return;
      let position = { x: original.position.x + current.x - start.x, z: original.position.z + current.z - start.z };
      let rotation = original.rotation;
      if (useUiStore.getState().snapping) {
        const grid = useProjectStore.getState().project.settings.gridSize;
        const wallSnap = snapToWall(position, rotation, f.width, f.depth, [...scene.geometries.values()], 0.2);
        if (wallSnap) ({ position, rotation } = wallSnap);
        else position = { x: snapTo(position.x, Math.min(grid, 0.05)), z: snapTo(position.z, Math.min(grid, 0.05)) };
      }
      useProjectStore.getState().updateTransient((draft) => {
        const t = draft.elements.find((e) => e.id === f.id);
        if (t && t.type === 'furniture') {
          t.position = { x: Math.round(position.x * 10000) / 10000, z: Math.round(position.z * 10000) / 10000 };
          t.rotation = rotation;
        }
      });
    },
  });

  const corners = footprintCorners(footprintOf(f));
  const outline = [...corners, corners[0]].map((p) => [p.x, floorElevation + 0.045 + (is2d ? f.elevation + f.height : 0), p.z] as [number, number, number]);
  const outlineColor = overlapping ? '#d0574b' : selected ? VIEW_COLORS.accent : is2d ? '#4a4843' : null;
  const fallback = !object;

  return (
    <group>
      <group position={[f.position.x, floorElevation + f.elevation, f.position.z]} rotation={[0, f.rotation, 0]} {...drag} userData={{ furnitureId: f.id }}>
        {object && <primitive object={object} />}
        {fallback && (
          <mesh position={[0, f.height / 2, 0]}>
            <boxGeometry args={[f.width, f.height, f.depth]} />
            <meshStandardMaterial color={error ? '#e2b4ad' : '#d9d1c4'} transparent opacity={0.85} />
          </mesh>
        )}
        {/* Onzichtbaar klikvlak over het hele grondvlak, zodat ook open meubels (stoelen) goed te pakken zijn. */}
        <mesh position={[0, f.height / 2, 0]}>
          <boxGeometry args={[f.width, f.height, f.depth]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
        {is2d && (
          <mesh position={[0, f.height + 0.01, f.depth / 2 - 0.02]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[Math.min(0.12, f.width / 3), 0.02]} />
            <meshBasicMaterial color={selected ? VIEW_COLORS.accent : '#4a4843'} />
          </mesh>
        )}
      </group>
      {outlineColor && <Line points={outline} color={outlineColor} lineWidth={selected || overlapping ? 2.2 : 1} />}
      {is2d && selected && (
        <Html position={[f.position.x, floorElevation + f.elevation + f.height + 0.05, f.position.z]} center zIndexRange={[6, 0]} style={{ pointerEvents: 'none' }}>
          <div className="area-label selected">
            <strong>{f.name}</strong>
          </div>
        </Html>
      )}
    </group>
  );
}
