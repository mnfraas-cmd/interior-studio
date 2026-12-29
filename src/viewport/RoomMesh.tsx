import { Edges } from '@react-three/drei';
import { roomWalls } from '../core/geometry';
import type { RoomElement } from '../model/types';
import { useUiStore } from '../store/uiStore';
import { DimensionLabel } from './DimensionLabel';
import { VIEW_COLORS } from './theme';
import { useElementDrag } from './useElementDrag';

/** Rechthoekige kamer uit fase 1. Kan in het eigenschappenpaneel worden omgezet naar losse muren. */
export function RoomMesh({ room, floorElevation }: { room: RoomElement; floorElevation: number }) {
  const selected = useUiStore((s) => s.selectedId === room.id);
  const is2d = useUiStore((s) => s.viewMode === '2d');
  const handlers = useElementDrag(room, floorElevation);
  const walls = roomWalls(room);
  const t = room.wallThickness;

  return (
    <group position={[room.position.x, floorElevation, room.position.z]} {...handlers}>
      <mesh position={[0, -room.floorThickness / 2, 0]}>
        <boxGeometry args={[room.width, room.floorThickness, room.depth]} />
        {is2d ? <meshBasicMaterial color={VIEW_COLORS.floor2d} /> : <meshStandardMaterial color={VIEW_COLORS.floor3d} />}
        {selected && <Edges color={VIEW_COLORS.accent} />}
      </mesh>
      {walls.map((wall) => (
        <mesh key={wall.key} position={wall.center}>
          <boxGeometry args={wall.size} />
          {is2d ? <meshBasicMaterial color={selected ? VIEW_COLORS.accent : VIEW_COLORS.wall2d} /> : <meshStandardMaterial color={VIEW_COLORS.wall3d} />}
          {!is2d && <Edges color={selected ? VIEW_COLORS.accent : '#c9c4bb'} />}
        </mesh>
      ))}
      {is2d && selected && (
        <>
          <DimensionLabel position={[0, room.height + 0.01, -(room.depth / 2 + t + 0.25)]} length={room.width} />
          <DimensionLabel position={[-(room.width / 2 + t + 0.35), room.height + 0.01, 0]} length={room.depth} />
        </>
      )}
    </group>
  );
}
