import { useRef } from 'react';
import { Html, Line } from '@react-three/drei';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { snapPoint, SNAP_LABELS, type SnapResult } from '../core/snap';
import { add, distance, leftNormal, normalize, scale, sub } from '../core/vec';
import { OPENING_DEFAULTS } from '../model/factory';
import type { Vec2 } from '../model/types';
import { useDrawStore } from '../store/drawStore';
import { useProjectStore } from '../store/projectStore';
import { useUiStore, type Tool } from '../store/uiStore';
import { DimensionLine } from './DimensionMesh';
import { useFloorScene } from './sceneData';
import { VIEW_COLORS } from './theme';
import { designMaterials } from '../ui/custom/customActions';
import { applyToolPoint, finishArea, placementFor, placeProductAt, wallAt } from './toolActions';
import { useLibraryStore } from '../store/libraryStore';
import { footprintCorners } from '../core/furniture';
import { getMetersPerPixel } from './usePixelSize';

const DRAW_TOOLS: Tool[] = ['wall', 'rect', 'area', 'dimension', 'door', 'window', 'passage', 'calibrate', 'place'];
type P3 = [number, number, number];

/**
 * Onzichtbaar vloervlak dat klikken en bewegen opvangt voor de tekengereedschappen,
 * plus de voorvertoning en de snap-indicator.
 */
export function ToolLayer() {
  const tool = useUiStore((s) => s.tool);
  const snapping = useUiStore((s) => s.snapping);
  const scene = useFloorScene();
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const controls = useThree((s) => s.controls) as unknown as { target?: THREE.Vector3 } | null;
  const points = useDrawStore((s) => s.points);
  const cursor = useDrawStore((s) => s.cursor);
  const calibration = useDrawStore((s) => s.calibration);
  const thickness = useUiStore((s) => s.wallThickness);
  const elevation = scene.floor.elevation;
  const placingId = useUiStore((s) => s.placingProductId);
  const placing = useLibraryStore((s) => s.products.find((p) => p.id === placingId));
  const down = useRef<{ x: number; y: number } | null>(null);
  const clicks = useRef<{ x: number; y: number }[]>([]);

  if (!DRAW_TOOLS.includes(tool)) return null;

  const tolerance = () => 10 * getMetersPerPixel(camera, size.height, controls?.target);
  const opening = tool === 'door' || tool === 'window' || tool === 'passage';

  const snap = (raw: Vec2): SnapResult => {
    if (tool === 'calibrate' || tool === 'place') return { point: raw, raw, kind: 'free' };
    const last = points[points.length - 1];
    return snapPoint(raw, {
      enabled: snapping,
      gridSize: useProjectStore.getState().project.settings.gridSize,
      tolerance: tolerance(),
      walls: [...scene.geometries.values()],
      points: [...scene.snapPoints, ...points],
      from: tool === 'rect' || opening ? undefined : last,
    });
  };

  const toPoint = (e: ThreeEvent<PointerEvent | MouseEvent>): Vec2 => ({ x: e.point.x, z: e.point.z });

  const onMove = (e: ThreeEvent<PointerEvent>) => {
    useDrawStore.getState().setCursor(snap(toPoint(e)));
  };
  const onDown = (e: ThreeEvent<PointerEvent>) => {
    if (e.button === 0) down.current = { x: e.clientX, y: e.clientY };
  };
  const onUp = (e: ThreeEvent<PointerEvent>) => {
    const start = down.current;
    down.current = null;
    if (!start || e.button !== 0 || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5) return;
    e.stopPropagation();
    clicks.current = [...clicks.current.slice(-1), { x: e.clientX, y: e.clientY }];
    const result = snap(toPoint(e));
    if (tool === 'place') {
      if (placing) placeProductAt(placing, result.raw, designMaterials(placing));
      useUiStore.getState().startPlacing(null);
      return;
    }
    applyToolPoint(opening ? result.raw : result.point, tolerance());
  };
  const onDouble = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    // Alleen een echte dubbelklik op dezelfde plek; twee snelle klikken op verschillende plekken zijn twee punten.
    const [p, q] = clicks.current;
    if (!p || !q || Math.hypot(p.x - q.x, p.y - q.y) > 6) return;
    if (tool === 'area') finishArea();
    else useDrawStore.getState().reset();
  };

  const y = elevation + 0.06;
  const P = (p: Vec2): P3 => [p.x, y, p.z];
  const c = cursor?.point;
  const last = points[points.length - 1];

  let preview: JSX.Element | null = null;
  if (c && tool === 'wall' && last) {
    const d = normalize(sub(c, last));
    const n = scale(leftNormal(d), thickness / 2);
    const quad = [add(last, n), add(c, n), sub(c, n), sub(last, n), add(last, n)].map(P);
    preview = (
      <>
        <Line points={quad} color={VIEW_COLORS.preview} lineWidth={1.5} />
        {distance(last, c) > 0.01 && <DimensionLine a={last} b={c} offset={thickness / 2 + 0.25} color={VIEW_COLORS.preview} selected elevation={elevation} />}
      </>
    );
  } else if (c && tool === 'rect' && last) {
    const corners = [last, { x: c.x, z: last.z }, c, { x: last.x, z: c.z }, last];
    preview = (
      <>
        <Line points={corners.map(P)} color={VIEW_COLORS.preview} lineWidth={1.5} />
        <DimensionLine a={corners[0]} b={corners[1]} offset={c.z > last.z ? 0.3 : -0.3} color={VIEW_COLORS.preview} selected elevation={elevation} />
        <DimensionLine a={corners[1]} b={corners[2]} offset={c.x > last.x ? 0.3 : -0.3} color={VIEW_COLORS.preview} selected elevation={elevation} />
      </>
    );
  } else if (tool === 'area' && points.length) {
    const path = [...points, ...(c ? [c] : [])];
    preview = (
      <>
        <Line points={path.map(P)} color={VIEW_COLORS.preview} lineWidth={1.5} />
        {c && points.length >= 2 && <Line points={[P(c), P(points[0])]} color={VIEW_COLORS.preview} lineWidth={1} dashed dashSize={0.08} gapSize={0.06} />}
      </>
    );
  } else if (c && tool === 'dimension' && last) {
    preview = <DimensionLine a={last} b={c} offset={0.3} color={VIEW_COLORS.preview} selected elevation={elevation} />;
  } else if (c && opening) {
    const target = wallAt(cursor!.raw, tolerance());
    if (target) {
      const w = target.wall;
      const len = distance(w.a, w.b);
      const width = Math.min(OPENING_DEFAULTS[tool as 'door'].width, len);
      const u = Math.min(Math.max(target.u, width / 2), len - width / 2);
      const d = normalize(sub(w.b, w.a));
      const n = scale(leftNormal(d), w.thickness / 2 + 0.02);
      const p0 = add(w.a, scale(d, u - width / 2));
      const p1 = add(w.a, scale(d, u + width / 2));
      preview = <Line points={[add(p0, n), add(p1, n), sub(p1, n), sub(p0, n), add(p0, n)].map(P)} color={VIEW_COLORS.preview} lineWidth={2.5} />;
    }
  } else if (c && tool === 'place' && placing?.width && placing.depth) {
    const at = placementFor(placing, c);
    const corners = footprintCorners({ center: at.position, rotation: at.rotation, halfW: placing.width / 2, halfD: placing.depth / 2 });
    const front = { x: at.position.x + Math.sin(at.rotation) * placing.depth * 0.5, z: at.position.z + Math.cos(at.rotation) * placing.depth * 0.5 };
    preview = (
      <>
        <Line points={[...corners, corners[0]].map(P)} color={at.snapped ? VIEW_COLORS.snap : VIEW_COLORS.preview} lineWidth={2} />
        <Line points={[P(at.position), P(front)]} color={VIEW_COLORS.preview} lineWidth={1.5} />
        <Html position={P(at.position)} center style={{ pointerEvents: 'none' }} zIndexRange={[9, 0]}>
          <div className="snap-label">{placing.name}{at.snapped ? ' · tegen muur' : ''}</div>
        </Html>
      </>
    );
  } else if (tool === 'calibrate' && calibration.length) {
    const end = calibration[1] ?? c;
    preview = end ? <Line points={[P(calibration[0]), P(end)]} color={VIEW_COLORS.snap} lineWidth={2} /> : null;
  }

  return (
    <group>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, elevation, 0]}
        onPointerMove={onMove}
        onPointerDown={onDown}
        onPointerUp={onUp}
        onDoubleClick={onDouble}
        onPointerLeave={() => useDrawStore.getState().setCursor(null)}
      >
        <planeGeometry args={[2000, 2000]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {points.map((p, i) => (
        <mesh key={i} position={P(p)} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.04, 16]} />
          <meshBasicMaterial color={VIEW_COLORS.preview} depthTest={false} />
        </mesh>
      ))}
      {calibration.map((p, i) => (
        <mesh key={`c${i}`} position={P(p)} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.04, 0.07, 24]} />
          <meshBasicMaterial color={VIEW_COLORS.snap} depthTest={false} />
        </mesh>
      ))}
      {preview}
      {c && tool !== 'place' && <SnapIndicator result={cursor!} y={y} />}
    </group>
  );
}

export function SnapIndicator({ result, y }: { result: SnapResult; y: number }) {
  const label = SNAP_LABELS[result.kind];
  return (
    <group position={[result.point.x, y + 0.01, result.point.z]}>
      <mesh rotation={[-Math.PI / 2, 0, Math.PI / 4]}>
        <ringGeometry args={[0.035, 0.055, 4]} />
        <meshBasicMaterial color={result.kind === 'free' || result.kind === 'grid' ? VIEW_COLORS.preview : VIEW_COLORS.snap} depthTest={false} />
      </mesh>
      {label && (
        <Html position={[0, 0, 0]} style={{ pointerEvents: 'none', transform: 'translate(10px, 8px)' }} zIndexRange={[9, 0]}>
          <div className="snap-label">{label}</div>
        </Html>
      )}
    </group>
  );
}
