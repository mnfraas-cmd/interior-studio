import { useEffect, useMemo } from 'react';
import { Html, Line } from '@react-three/drei';
import { interiorPoint, polygonArea } from '../core/polygon';
import { formatNumber, snapTo } from '../core/units';
import type { AreaElement } from '../model/types';
import { useProjectStore } from '../store/projectStore';
import { dragOrigin } from '../store/transient';
import { useUiStore } from '../store/uiStore';
import { flatShapeGeometry } from './geometryBuilders';
import { VIEW_COLORS } from './theme';
import { useGroundDrag } from './useGroundDrag';
import { useSurfaceMaterial } from './useSurfaceMaterial';
import { useFloorScene } from './sceneData';
import { useUiStore as useUi } from '../store/uiStore';
import { useVisualStore } from '../store/visualStore';

/** Vloer met vrije contour, met naam en netto oppervlak in 2D. */
export function AreaMesh({ area, floorElevation }: { area: AreaElement; floorElevation: number }) {
  const selected = useUiStore((s) => s.selectedId === area.id);
  const is2d = useUiStore((s) => s.viewMode === '2d');
  const geometry = useMemo(() => flatShapeGeometry(area.points), [area.points]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const label = useMemo(() => interiorPoint(area.points), [area.points]);
  const m2 = polygonArea(area.points);
  const floorMaterial = useSurfaceMaterial(area.finish, { kind: 'floor' });
  const ceilingMaterial = useSurfaceMaterial(area.ceiling, { kind: 'floor' });
  // In de realistische weergave altijd een plafond (alleen van onderaf zichtbaar, dus van bovenaf geen hinder).
  const realistic = useVisualStore((s) => s.quality !== 'design');
  const showCeilings = useUi((s) => s.showCeilings) || realistic;
  const { floor } = useFloorScene();

  const drag = useGroundDrag({
    enabled: true,
    floorElevation,
    label: `${area.name} verplaatsen`,
    onSelect: () => useUiStore.getState().select(area.id),
    onMove: (start, current) => {
      const original = dragOrigin().elements.find((e) => e.id === area.id);
      if (!original || original.type !== 'area') return;
      const grid = useProjectStore.getState().project.settings.gridSize;
      const snap = useUiStore.getState().snapping;
      const dx = snap ? snapTo(current.x - start.x, grid) : current.x - start.x;
      const dz = snap ? snapTo(current.z - start.z, grid) : current.z - start.z;
      useProjectStore.getState().updateTransient((draft) => {
        const t = draft.elements.find((e) => e.id === area.id);
        if (t && t.type === 'area') t.points = original.points.map((p) => ({ x: p.x + dx, z: p.z + dz }));
      });
    },
  });

  const outline = [...area.points, area.points[0]].map((p) => [p.x, 0.012, p.z] as [number, number, number]);

  return (
    <group position={[0, floorElevation, 0]}>
      <mesh geometry={geometry} position={[0, is2d ? 0.004 : 0.002, 0]} {...drag} renderOrder={1} userData={{ areaId: area.id }}>
        {is2d ? (
          <meshBasicMaterial color={selected ? VIEW_COLORS.area2dSelected : VIEW_COLORS.area2d} />
        ) : floorMaterial ? (
          <primitive object={floorMaterial} attach="material" />
        ) : (
          <meshStandardMaterial color={selected ? VIEW_COLORS.area2dSelected : VIEW_COLORS.floor3d} />
        )}
      </mesh>
      {!is2d && floorMaterial && selected && (
        <mesh geometry={geometry} position={[0, 0.003, 0]} raycast={() => null}>
          <meshBasicMaterial color={VIEW_COLORS.accent} transparent opacity={0.15} depthWrite={false} />
        </mesh>
      )}
      {!is2d && (ceilingMaterial || showCeilings) && (
        // Plafond: gespiegeld zodat het naar beneden kijkt; van bovenaf onzichtbaar.
        <mesh geometry={geometry} position={[0, floor.height, 0]} scale={[1, -1, 1]} userData={{ ceilingOf: area.id }}>
          {ceilingMaterial ? <primitive object={ceilingMaterial} attach="material" /> : <meshStandardMaterial color="#f4f2ee" />}
        </mesh>
      )}
      {selected && <Line points={outline} color={VIEW_COLORS.accent} lineWidth={2} />}
      {is2d && (
        <Html position={[label.x, 0.05, label.z]} center zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
          <div className={`area-label${selected ? ' selected' : ''}`}>
            <strong>{area.name}</strong>
            <span>{formatNumber(m2, 2)} m²</span>
          </div>
        </Html>
      )}
    </group>
  );
}
