import { useMemo } from 'react';
import { floorTransitions } from '../core/floorTransitions';
import { useProjectStore } from '../store/projectStore';
import { useUiStore } from '../store/uiStore';
import { useFloorScene } from './sceneData';

/** Overgangsprofielen (geborsteld aluminium, 4 mm hoog) in deuren tussen twee verschillende vloeren. */
export function TransitionProfiles() {
  const enabled = useProjectStore((s) => s.project.settings.transitionProfiles === true);
  const is2d = useUiStore((s) => s.viewMode === '2d');
  const { elements, floor } = useFloorScene();
  const list = useMemo(() => (enabled ? floorTransitions(elements, floor.id) : []), [enabled, elements, floor.id]);
  if (!enabled || is2d) return null;
  return (
    <group position={[0, floor.elevation, 0]}>
      {list.map((t) => (
        <mesh key={t.openingId} position={[t.center.x, 0.004, t.center.z]} rotation={[0, -Math.atan2(t.dir.z, t.dir.x), 0]} castShadow receiveShadow userData={{ transitionOf: t.openingId }}>
          <boxGeometry args={[t.width, 0.005, t.depth + 0.04]} />
          <meshStandardMaterial color="#b9b9b6" metalness={0.85} roughness={0.38} />
        </mesh>
      ))}
    </group>
  );
}
