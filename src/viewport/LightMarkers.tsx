import { useMemo } from 'react';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { kelvinToHex } from '../core/lightColor';
import { snapTo } from '../core/units';
import { lightKindInfo, resolveLight, type LightElement } from '../model/lighting';
import type { FurnitureElement } from '../model/types';
import { useProjectStore } from '../store/projectStore';
import { dragOrigin } from '../store/transient';
import { useUiStore } from '../store/uiStore';
import { useVisualStore } from '../store/visualStore';
import { useRenderStore } from '../store/renderStore';
import { useFloorScene } from './sceneData';
import { useGroundDrag } from './useGroundDrag';

/** Lampen als symbool in de werkruimte: selecteren en verslepen (2D en 3D). */
export function LightMarkers() {
  const lights = useProjectStore((s) => s.project.lights);
  const elements = useProjectStore((s) => s.project.elements);
  const { floor } = useFloorScene();
  const navigation = useVisualStore((s) => s.navigation);
  const rendering = useRenderStore((s) => s.status === 'rendering');
  const furniture = useMemo(() => new Map(elements.filter((e): e is FurnitureElement => e.type === 'furniture').map((f) => [f.id, f])), [elements]);
  if (navigation !== 'orbit' || rendering) return null;
  return (
    <>
      {lights.map((l) => {
        const r = resolveLight(l, furniture);
        if (!r || r.floorId !== floor.id) return null;
        return <Marker key={l.id} light={l} x={r.position.x} z={r.position.z} y={floor.elevation + r.elevation} floorElevation={floor.elevation} />;
      })}
    </>
  );
}

function Marker({ light, x, z, y, floorElevation }: { light: LightElement; x: number; z: number; y: number; floorElevation: number }) {
  const selected = useUiStore((s) => s.selectedId === light.id);
  const is2d = useUiStore((s) => s.viewMode === '2d');
  const realistic = useVisualStore((s) => s.quality !== 'design');
  const color = light.spec.on ? light.spec.color ?? kelvinToHex(light.spec.kelvin) : '#777777';
  const drag = useGroundDrag({
    enabled: !light.furnitureId,
    floorElevation,
    label: `${light.name} verplaatsen`,
    onSelect: () => useUiStore.getState().select(light.id),
    onMove: (start, current) => {
      const original = dragOrigin().lights?.find((l) => l.id === light.id);
      if (!original) return;
      const grid = useProjectStore.getState().project.settings.gridSize;
      const snap = useUiStore.getState().snapping;
      const dx = snap ? snapTo(current.x - start.x, Math.min(grid, 0.05)) : current.x - start.x;
      const dz = snap ? snapTo(current.z - start.z, Math.min(grid, 0.05)) : current.z - start.z;
      useProjectStore.getState().updateTransient((draft) => {
        const t = draft.lights.find((l) => l.id === light.id);
        if (t) t.position = { x: original.position.x + dx, z: original.position.z + dz };
      });
    },
  });
  if (is2d) {
    return (
      <group position={[x, floorElevation + 2.95, z]} {...drag} userData={{ lightId: light.id }}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.11, 24]} />
          <meshBasicMaterial color={selected ? '#c7955b' : '#2b2b2b'} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 0]}>
          <circleGeometry args={[0.075, 24]} />
          <meshBasicMaterial color={color} />
        </mesh>
        <Html center position={[0, 0.01, 0.2]} zIndexRange={[4, 0]} style={{ pointerEvents: 'none' }}>
          <div className="light-label">{light.name}</div>
        </Html>
      </group>
    );
  }
  return (
    <group position={[x, y, z]} {...drag} userData={{ lightId: light.id }}>
      {/* Grotere, onzichtbare klikzone; in Ontwerpen een gekleurd bolletje. */}
      <mesh userData={{ noShadow: true }}>
        <sphereGeometry args={[realistic ? 0.09 : 0.07, 16, 12]} />
        <meshBasicMaterial color={color} transparent opacity={realistic ? (selected ? 0.25 : 0) : 1} depthWrite={false} />
      </mesh>
      {selected && (
        <mesh userData={{ noShadow: true }} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.12, 0.008, 8, 32]} />
          <meshBasicMaterial color="#c7955b" side={THREE.DoubleSide} />
        </mesh>
      )}
      {selected && !realistic && (
        <Html center position={[0, 0.22, 0]} zIndexRange={[4, 0]} style={{ pointerEvents: 'none' }}>
          <div className="light-label">{light.name} · {lightKindInfo(light.spec.kind).label}</div>
        </Html>
      )}
    </group>
  );
}
