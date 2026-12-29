import { Html, Line } from '@react-three/drei';
import { formatLength } from '../core/units';
import { add, distance, leftNormal, normalize, scale, sub } from '../core/vec';
import type { ThreeEvent } from '@react-three/fiber';
import type { DimensionElement, Vec2 } from '../model/types';
import { useProjectStore } from '../store/projectStore';
import { useUiStore } from '../store/uiStore';
import { VIEW_COLORS } from './theme';

type P3 = [number, number, number];

/** Maatlijn met hulplijnen, eindstreepjes en de maat in de gekozen eenheid. */
export function DimensionLine({ a, b, offset, color, selected, onPointerDown, elevation = 0 }: {
  a: Vec2;
  b: Vec2;
  offset: number;
  color?: string;
  selected?: boolean;
  onPointerDown?: (e: ThreeEvent<PointerEvent>) => void;
  elevation?: number;
}) {
  const unit = useProjectStore((s) => s.project.settings.displayUnit);
  const d = normalize(sub(b, a));
  const n = leftNormal(d);
  const a2 = add(a, scale(n, offset));
  const b2 = add(b, scale(n, offset));
  const y = elevation + 0.05;
  const P = (p: Vec2): P3 => [p.x, y, p.z];
  const tick = 0.06;
  const diag = normalize(add(d, n));
  const c = color ?? (selected ? VIEW_COLORS.accent : VIEW_COLORS.dimension);
  const mid = scale(add(a2, b2), 0.5);
  return (
    <group>
      <Line points={[P(a2), P(b2)]} color={c} lineWidth={1.3} />
      <Line points={[P(add(a, scale(n, Math.sign(offset) * 0.03))), P(add(a2, scale(n, Math.sign(offset) * 0.05)))]} color={c} lineWidth={0.8} />
      <Line points={[P(add(b, scale(n, Math.sign(offset) * 0.03))), P(add(b2, scale(n, Math.sign(offset) * 0.05)))]} color={c} lineWidth={0.8} />
      <Line points={[P(add(a2, scale(diag, -tick))), P(add(a2, scale(diag, tick)))]} color={c} lineWidth={1.6} />
      <Line points={[P(add(b2, scale(diag, -tick))), P(add(b2, scale(diag, tick)))]} color={c} lineWidth={1.6} />
      {onPointerDown && (
        <mesh position={[mid.x, y, mid.z]} rotation={[-Math.PI / 2, 0, -Math.atan2(d.z, d.x)]} onPointerDown={onPointerDown}>
          <planeGeometry args={[Math.max(distance(a, b), 0.01), 0.12]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}
      <Html position={P(mid)} center zIndexRange={[8, 0]} style={{ pointerEvents: 'none' }}>
        <div className={`dimension-label${selected ? '' : ' quiet'}`}>{formatLength(distance(a, b), unit)}</div>
      </Html>
    </group>
  );
}

export function DimensionMesh({ dim, floorElevation }: { dim: DimensionElement; floorElevation: number }) {
  const selected = useUiStore((s) => s.selectedId === dim.id);
  return (
    <DimensionLine
      a={dim.a}
      b={dim.b}
      offset={dim.offset}
      selected={selected}
      elevation={floorElevation}
      onPointerDown={(e) => {
        if (useUiStore.getState().tool !== 'select' || e.button !== 0) return;
        e.stopPropagation();
        useUiStore.getState().select(dim.id);
      }}
    />
  );
}
