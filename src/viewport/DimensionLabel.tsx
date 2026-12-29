import { Html } from '@react-three/drei';
import { formatLength } from '../core/units';
import { useProjectStore } from '../store/projectStore';

interface Props {
  position: [number, number, number];
  length: number;
}

/** Maatlabel in de 2D-weergave, in de gekozen eenheid. */
export function DimensionLabel({ position, length }: Props) {
  const unit = useProjectStore((s) => s.project.settings.displayUnit);
  return (
    <Html position={position} center zIndexRange={[10, 0]} style={{ pointerEvents: 'none' }}>
      <div className="dimension-label">{formatLength(length, unit)}</div>
    </Html>
  );
}
