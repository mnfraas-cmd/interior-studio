import { Edges } from '@react-three/drei';
import type { BlockElement } from '../model/types';
import { useUiStore } from '../store/uiStore';
import { DimensionLabel } from './DimensionLabel';
import { VIEW_COLORS } from './theme';
import { useElementDrag } from './useElementDrag';
import { useSurfaceMaterial } from './useSurfaceMaterial';

interface Props {
  block: BlockElement;
  floorElevation: number;
}

export function BlockMesh({ block, floorElevation }: Props) {
  const selected = useUiStore((s) => s.selectedId === block.id);
  const is2d = useUiStore((s) => s.viewMode === '2d');
  const handlers = useElementDrag(block, floorElevation);
  const top = block.elevation + block.height;
  const material = useSurfaceMaterial(block.finish, { kind: 'box' });

  return (
    <group
      position={[block.position.x, floorElevation + block.elevation, block.position.z]}
      rotation={[0, block.rotation, 0]}
      {...handlers}
    >
      <mesh position={[0, block.height / 2, 0]} castShadow receiveShadow userData={{ blockId: block.id }}>
        <boxGeometry args={[block.width, block.height, block.depth]} />
        {is2d ? <meshBasicMaterial color={block.color} /> : material ? <primitive object={material} attach="material" /> : <meshStandardMaterial color={block.color} />}
        <Edges color={selected ? VIEW_COLORS.accent : '#5c564d'} lineWidth={selected ? 2 : 1} />
      </mesh>
      {is2d && selected && (
        <>
          <DimensionLabel position={[0, top + 0.01, -(block.depth / 2 + 0.2)]} length={block.width} />
          <DimensionLabel position={[-(block.width / 2 + 0.3), top + 0.01, 0]} length={block.depth} />
        </>
      )}
    </group>
  );
}
