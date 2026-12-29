import { useRef } from 'react';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { snapPoint } from '../core/snap';
import { distance } from '../core/vec';
import { JOIN_TOLERANCE } from '../core/walls';
import { moveJoinedPoint } from '../model/edit';
import type { Vec2 } from '../model/types';
import { useDrawStore } from '../store/drawStore';
import { useProjectStore } from '../store/projectStore';
import { useSelectedElement } from '../store/selectors';
import { dragOrigin } from '../store/transient';
import { useUiStore } from '../store/uiStore';
import { useFloorScene } from './sceneData';
import { VIEW_COLORS } from './theme';
import { getMetersPerPixel } from './usePixelSize';

const HANDLE_PX = 11;

interface HandleProps {
  point: Vec2;
  elevation: number;
  /** Wordt aangeroepen met het (gesnapte) nieuwe punt. */
  onDrag: (p: Vec2) => void;
  /** Muren die meebewegen; daar wordt niet op gesnapt. */
  movingWallIds: Set<string>;
  label: string;
  tip: string;
}

/** Een versleepbaar punt met een vaste schermgrootte. */
function Handle({ point, elevation, onDrag, movingWallIds, label }: HandleProps) {
  const ref = useRef<THREE.Mesh>(null);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const controls = useThree((s) => s.controls) as unknown as { enabled: boolean; target?: THREE.Vector3 } | null;
  const scene = useFloorScene();
  const dragging = useRef<number | null>(null);
  const plane = useRef(new THREE.Plane(new THREE.Vector3(0, 1, 0), -elevation));
  const hit = useRef(new THREE.Vector3());

  useFrame(() => {
    if (!ref.current) return;
    const s = HANDLE_PX * getMetersPerPixel(camera, size.height, controls?.target);
    ref.current.scale.setScalar(s);
  });

  const down = (e: ThreeEvent<PointerEvent>) => {
    if (e.button !== 0 || useUiStore.getState().tool !== 'select') return;
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    dragging.current = e.pointerId;
    if (controls) controls.enabled = false;
    useProjectStore.getState().beginTransient();
    useUiStore.getState().setDragging(true);
  };
  const move = (e: ThreeEvent<PointerEvent>) => {
    if (dragging.current !== e.pointerId) return;
    e.stopPropagation();
    if (!e.ray.intersectPlane(plane.current, hit.current)) return;
    const raw = { x: hit.current.x, z: hit.current.z };
    const { snapping } = useUiStore.getState();
    const result = snapPoint(raw, {
      enabled: snapping,
      gridSize: useProjectStore.getState().project.settings.gridSize,
      tolerance: 10 * getMetersPerPixel(camera, size.height, controls?.target),
      walls: [...scene.geometries.values()],
      points: scene.snapPoints.filter((p) => distance(p, point) > JOIN_TOLERANCE),
      excludeWallIds: movingWallIds,
    });
    useDrawStore.getState().setCursor(result);
    onDrag(result.point);
  };
  const up = (e: ThreeEvent<PointerEvent>) => {
    if (dragging.current !== e.pointerId) return;
    e.stopPropagation();
    dragging.current = null;
    if (controls) controls.enabled = true;
    useDrawStore.getState().setCursor(null);
    useProjectStore.getState().endTransient(label);
    useUiStore.getState().setDragging(false);
  };

  return (
    <mesh
      ref={ref}
      position={[point.x, elevation + 0.08, point.z]}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      renderOrder={20}
    >
      <boxGeometry args={[1, 0.2, 1]} />
      <meshBasicMaterial color="#ffffff" depthTest={false} />
      <lineSegments renderOrder={21}>
        <edgesGeometry args={[new THREE.BoxGeometry(1, 0.2, 1)]} />
        <lineBasicMaterial color={VIEW_COLORS.accent} depthTest={false} />
      </lineSegments>
    </mesh>
  );
}

/** Bewerkpunten van het geselecteerde element: muureinden, vloerpunten, maatlijnpunten. */
export function SelectionHandles() {
  const element = useSelectedElement();
  const tool = useUiStore((s) => s.tool);
  const scene = useFloorScene();
  if (!element || tool !== 'select' || element.floorId !== scene.floor.id) return null;
  const elevation = scene.floor.elevation;

  if (element.type === 'wall') {
    // Welke muren delen dit punt? Die bewegen mee en worden niet als snapdoel gebruikt.
    const sharing = (p: Vec2) =>
      new Set(scene.walls.filter((w) => distance(w.a, p) <= JOIN_TOLERANCE || distance(w.b, p) <= JOIN_TOLERANCE).map((w) => w.id));
    return (
      <>
        {(['a', 'b'] as const).map((key) => (
          <Handle
            key={key}
            point={element[key]}
            elevation={elevation}
            movingWallIds={sharing(element[key])}
            label={`${element.name}: punt verplaatsen`}
            tip="Sleep om het muurpunt te verplaatsen"
            onDrag={(p) => {
              const origin = dragOrigin();
              const original = origin.elements.find((e) => e.id === element.id);
              if (!original || original.type !== 'wall') return;
              useProjectStore.getState().updateTransient((draft) => moveJoinedPoint(draft, origin, element.floorId, original[key], p));
            }}
          />
        ))}
      </>
    );
  }

  if (element.type === 'area') {
    return (
      <>
        {element.points.map((pt, i) => (
          <Handle
            key={i}
            point={pt}
            elevation={elevation}
            movingWallIds={new Set()}
            label={`${element.name}: punt verplaatsen`}
            tip="Sleep om het vloerpunt te verplaatsen"
            onDrag={(p) =>
              useProjectStore.getState().updateTransient((draft) => {
                const t = draft.elements.find((e) => e.id === element.id);
                if (t && t.type === 'area') t.points = t.points.map((q, j) => (j === i ? p : q));
              })
            }
          />
        ))}
      </>
    );
  }

  if (element.type === 'dimension' || element.type === 'guide') {
    return (
      <>
        {(['a', 'b'] as const).map((key) => (
          <Handle
            key={key}
            point={element[key]}
            elevation={elevation}
            movingWallIds={new Set()}
            label={`${element.name}: punt verplaatsen`}
            tip="Sleep om het punt te verplaatsen"
            onDrag={(p) =>
              useProjectStore.getState().updateTransient((draft) => {
                const t = draft.elements.find((e) => e.id === element.id);
                if (t && (t.type === 'dimension' || t.type === 'guide')) t[key] = p;
              })
            }
          />
        ))}
      </>
    );
  }
  return null;
}
