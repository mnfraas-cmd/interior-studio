import { useEffect, useMemo } from 'react';
import type { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { solidFootprintPieces, type WallGeometry } from '../core/walls';
import { translateWall } from '../model/edit';
import type { WallSide } from '../model/types';
import { useProjectStore } from '../store/projectStore';
import { dragOrigin } from '../store/transient';
import { useUiStore } from '../store/uiStore';
import { buildFaceGeometry, buildRevealGeometry, flatShapeGeometry } from './geometryBuilders';
import { VIEW_COLORS } from './theme';
import { useGroundDrag } from './useGroundDrag';
import { useFloorScene } from './sceneData';
import { faceKey } from '../core/surfaces';
import { useSurfaceMaterial } from './useSurfaceMaterial';
import { snapTo } from '../core/units';

interface Props {
  geometry: WallGeometry;
  floorElevation: number;
  /** Weergavehoogte in 3D (lager bij doorsnede). */
  displayHeight: number;
}

function useDisposable<T extends THREE.BufferGeometry | THREE.BufferGeometry[]>(factory: () => T, deps: unknown[]): T {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const value = useMemo(factory, deps);
  useEffect(() => () => (Array.isArray(value) ? value.forEach((g) => g.dispose()) : value.dispose()), [value]);
  return value;
}

export function WallMesh({ geometry, floorElevation, displayHeight }: Props) {
  const wall = geometry.wall;
  const selected = useUiStore((s) => s.selectedId === wall.id);
  const selectedFace = useUiStore((s) => (s.selectedId === wall.id ? s.selectedFace : null));
  const is2d = useUiStore((s) => s.viewMode === '2d');
  const scene = useFloorScene();
  const origin = (side: WallSide) => (side === 'left' ? Math.min(geometry.faces.left.u0, geometry.faces.left.u1) : -Math.max(geometry.faces.right.u0, geometry.faces.right.u1));
  const leftMaterial = useSurfaceMaterial(scene.finishes.get(faceKey(wall.id, 'left')), { kind: 'face', origin: origin('left') });
  const rightMaterial = useSurfaceMaterial(scene.finishes.get(faceKey(wall.id, 'right')), { kind: 'face', origin: origin('right') });

  const drag = useGroundDrag({
    enabled: true,
    floorElevation,
    label: `${wall.name} verplaatsen`,
    onSelect: () => useUiStore.getState().select(wall.id),
    onMove: (start, current) => {
      const { snapping } = useUiStore.getState();
      const { gridSize } = useProjectStore.getState().project.settings;
      let dx = current.x - start.x;
      let dz = current.z - start.z;
      if (snapping) {
        dx = snapTo(dx, gridSize);
        dz = snapTo(dz, gridSize);
      }
      const origin = dragOrigin();
      useProjectStore.getState().updateTransient((draft) => translateWall(draft, origin, wall.id, { x: dx, z: dz }));
    },
  });

  const key = JSON.stringify([geometry.footprint, geometry.openings.map((o) => [o.u0, o.u1, o.bottom, o.top]), geometry.faces, displayHeight]);

  const pieces2d = useDisposable(() => solidFootprintPieces(geometry).map(flatShapeGeometry), [key]);
  const faces = useDisposable(
    () => [buildFaceGeometry(geometry, 'left', displayHeight), buildFaceGeometry(geometry, 'right', displayHeight)],
    [key],
  );
  const reveals = useDisposable(() => buildRevealGeometry(geometry, displayHeight), [key]);
  const top = useDisposable(() => flatShapeGeometry(geometry.footprint), [key]);
  const outline = useMemo(() => {
    const pts = geometry.footprint.map((p) => new THREE.Vector3(p.x, 0, p.z));
    return new THREE.BufferGeometry().setFromPoints([...pts, pts[0]]);
  }, [geometry.footprint]);
  useEffect(() => () => outline.dispose(), [outline]);

  const selectFace = (side: WallSide) => (event: ThreeEvent<PointerEvent>) => {
    if (useUiStore.getState().tool !== 'select' || event.button !== 0) return;
    drag.onPointerDown(event);
    useUiStore.getState().select(wall.id, side);
  };

  if (is2d) {
    const color = selected ? VIEW_COLORS.accent : VIEW_COLORS.wall2d;
    return (
      <group position={[0, floorElevation + 0.02, 0]} {...drag}>
        {pieces2d.map((g, i) => (
          <mesh key={i} geometry={g} renderOrder={3} userData={{ wallId2d: wall.id }}>
            <meshBasicMaterial color={color} />
          </mesh>
        ))}
        {selected && (
          <lineLoop geometry={outline} position={[0, 0.001, 0]}>
            <lineBasicMaterial color={VIEW_COLORS.accent} />
          </lineLoop>
        )}
      </group>
    );
  }

  const faceColor = (side: WallSide) =>
    selectedFace === side ? VIEW_COLORS.accent : selected ? VIEW_COLORS.wallSelected3d : VIEW_COLORS.wall3d;

  return (
    <group position={[0, floorElevation, 0]}>
      {(['left', 'right'] as const).map((side, i) => (
        <mesh
          key={side}
          geometry={faces[i]}
          userData={{ wallId: wall.id, side }}
          onPointerDown={selectFace(side)}
          onPointerMove={drag.onPointerMove}
          onPointerUp={drag.onPointerUp}
          onPointerCancel={drag.onPointerCancel}
        >
          {(side === 'left' ? leftMaterial : rightMaterial) ? (
            <primitive object={(side === 'left' ? leftMaterial : rightMaterial)!} attach="material" />
          ) : (
            <meshStandardMaterial color={faceColor(side)} />
          )}
        </mesh>
      ))}
      {(['left', 'right'] as const).map((side, i) =>
        (side === 'left' ? leftMaterial : rightMaterial) && (selectedFace === side || (selected && !selectedFace)) ? (
          <mesh key={`hl-${side}`} geometry={faces[i]} raycast={() => null}>
            <meshBasicMaterial color={VIEW_COLORS.accent} transparent opacity={selectedFace === side ? 0.22 : 0.1} depthWrite={false} polygonOffset polygonOffsetFactor={-2} />
          </mesh>
        ) : null,
      )}
      <mesh geometry={reveals} {...drag}>
        <meshStandardMaterial color={selected ? VIEW_COLORS.wallSelected3d : VIEW_COLORS.reveal3d} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={top} position={[0, displayHeight, 0]} {...drag}>
        <meshStandardMaterial color={selected ? VIEW_COLORS.accent : VIEW_COLORS.wallTop3d} />
      </mesh>
    </group>
  );
}
