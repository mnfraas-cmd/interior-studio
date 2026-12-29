import { useMemo } from 'react';
import { Line } from '@react-three/drei';
import * as THREE from 'three';
import { snapTo } from '../core/units';
import { dot, sub } from '../core/vec';
import { pointAt, type OpeningSpan, type WallGeometry } from '../core/walls';
import { clampOpenings } from '../model/edit';
import { useProjectStore } from '../store/projectStore';
import { dragOrigin } from '../store/transient';
import { useUiStore } from '../store/uiStore';
import { VIEW_COLORS } from './theme';
import { TreatmentMesh } from './TreatmentMesh';
import { useGroundDrag } from './useGroundDrag';

interface Props {
  span: OpeningSpan;
  geometry: WallGeometry;
  floorElevation: number;
  displayHeight: number;
}

type P3 = [number, number, number];

/** Deur, raam of doorgang: symbool in 2D, kozijn en glas in 3D. Versleepbaar langs de muur. */
export function OpeningMesh({ span, geometry, floorElevation, displayHeight }: Props) {
  const { opening } = span;
  const { frame } = geometry;
  const selected = useUiStore((s) => s.selectedId === opening.id);
  const is2d = useUiStore((s) => s.viewMode === '2d');
  const half = frame.thickness / 2;

  const drag = useGroundDrag({
    enabled: true,
    floorElevation,
    label: `${opening.name} verplaatsen`,
    onSelect: () => useUiStore.getState().select(opening.id),
    onMove: (start, current) => {
      const original = dragOrigin().elements.find((e) => e.id === opening.id);
      if (!original || original.type !== 'opening') return;
      let offset = original.offset + dot(sub(current, start), frame.d);
      if (useUiStore.getState().snapping) offset = snapTo(offset, Math.min(0.01, useProjectStore.getState().project.settings.gridSize));
      useProjectStore.getState().updateTransient((draft) => {
        const target = draft.elements.find((e) => e.id === opening.id);
        if (target && target.type === 'opening') target.offset = offset;
        clampOpenings(draft, [opening.wallId]);
      });
    },
  });

  const color = selected ? VIEW_COLORS.accent : VIEW_COLORS.dimension;
  const angle = Math.atan2(frame.d.z, frame.d.x);
  const center = pointAt(frame, (span.u0 + span.u1) / 2);
  const width = span.u1 - span.u0;

  const symbol = useMemo(() => {
    const y = 0.03;
    const P = (u: number, s: number): P3 => {
      const p = pointAt(frame, u, s);
      return [p.x, y, p.z];
    };
    const lines: { points: P3[]; dashed?: boolean; width?: number }[] = [];
    if (opening.kind === 'window') {
      lines.push({ points: [P(span.u0, half), P(span.u1, half), P(span.u1, -half), P(span.u0, -half), P(span.u0, half)] });
      lines.push({ points: [P(span.u0, 0), P(span.u1, 0)], width: 2 });
    } else if (opening.kind === 'door') {
      const hingeU = opening.hingeAtEnd ? span.u1 : span.u0;
      const freeU = opening.hingeAtEnd ? span.u0 : span.u1;
      const sideS = opening.opensToRight ? -half : half;
      const dirS = opening.opensToRight ? -1 : 1;
      const leaf = P(hingeU, sideS + dirS * width);
      lines.push({ points: [P(hingeU, sideS), leaf], width: 2 });
      const arc: P3[] = [];
      for (let i = 0; i <= 24; i += 1) {
        const t = (i / 24) * (Math.PI / 2);
        const du = (freeU - hingeU) * Math.sin(t);
        const ds = dirS * width * Math.cos(t);
        arc.push(P(hingeU + du, sideS + ds));
      }
      lines.push({ points: arc, dashed: true });
      lines.push({ points: [P(span.u0, half), P(span.u0, -half)] }, { points: [P(span.u1, half), P(span.u1, -half)] });
    } else {
      lines.push({ points: [P(span.u0, half), P(span.u0, -half)] }, { points: [P(span.u1, half), P(span.u1, -half)] });
      lines.push({ points: [P(span.u0, 0), P(span.u1, 0)], dashed: true });
    }
    return lines;
  }, [frame, span.u0, span.u1, opening.kind, opening.hingeAtEnd, opening.opensToRight, half, width]);

  if (is2d) {
    return (
      <group position={[0, floorElevation + 0.02, 0]}>
        {/* Onzichtbaar vlak om te kunnen klikken en slepen. */}
        <mesh position={[center.x, 0.035, center.z]} rotation={[-Math.PI / 2, 0, -angle]} {...drag}>
          <planeGeometry args={[width, Math.max(frame.thickness, 0.12)]} />
          <meshBasicMaterial color={VIEW_COLORS.accent} transparent opacity={selected ? 0.25 : 0} depthWrite={false} />
        </mesh>
        {symbol.map((l, i) => (
          <Line key={i} points={l.points} color={color} lineWidth={l.width ?? 1.2} dashed={l.dashed} dashSize={0.05} gapSize={0.04} />
        ))}
      </group>
    );
  }

  const top = Math.min(span.top, displayHeight);
  if (top <= span.bottom) return null;
  const h = top - span.bottom;
  const frameT = 0.045;
  const yMid = span.bottom + h / 2;
  const frameColor = selected ? VIEW_COLORS.accent : VIEW_COLORS.frame;

  return (
    <group position={[center.x, floorElevation, center.z]} rotation={[0, -angle, 0]} {...drag}>
      {opening.kind !== 'passage' && (
        <>
          <mesh position={[-width / 2 + frameT / 2, yMid, 0]}>
            <boxGeometry args={[frameT, h, frame.thickness * 0.6]} />
            <meshStandardMaterial color={frameColor} />
          </mesh>
          <mesh position={[width / 2 - frameT / 2, yMid, 0]}>
            <boxGeometry args={[frameT, h, frame.thickness * 0.6]} />
            <meshStandardMaterial color={frameColor} />
          </mesh>
          {span.top <= displayHeight && (
            <mesh position={[0, top - frameT / 2, 0]}>
              <boxGeometry args={[width, frameT, frame.thickness * 0.6]} />
              <meshStandardMaterial color={frameColor} />
            </mesh>
          )}
        </>
      )}
      {opening.kind === 'window' && (
        <>
          <mesh position={[0, span.bottom + frameT / 2, 0]}>
            <boxGeometry args={[width, frameT, frame.thickness * 0.6]} />
            <meshStandardMaterial color={frameColor} />
          </mesh>
          <mesh position={[0, yMid, 0]}>
            <planeGeometry args={[width - frameT * 2, h - frameT * 2]} />
            <meshStandardMaterial color={VIEW_COLORS.glass} transparent opacity={0.35} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
        </>
      )}
      {opening.treatment && opening.kind !== 'passage' && <TreatmentMesh opening={opening} frame={frame} centerX={center.x} centerZ={center.z} />}
      {opening.kind === 'passage' && (
        <mesh position={[0, yMid, 0]}>
          <boxGeometry args={[width, h, frame.thickness]} />
          <meshBasicMaterial transparent opacity={selected ? 0.15 : 0} color={VIEW_COLORS.accent} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}
