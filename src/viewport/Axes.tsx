import { Line } from '@react-three/drei';
import { VIEW_COLORS } from './theme';

/** XYZ-assen vanaf het nulpunt, 1 meter lang. */
export function Axes({ elevation }: { elevation: number }) {
  const y = elevation + 0.003;
  return (
    <group>
      <Line points={[[0, y, 0], [1, y, 0]]} color={VIEW_COLORS.axisX} lineWidth={2.5} />
      <Line points={[[0, y, 0], [0, y + 1, 0]]} color={VIEW_COLORS.axisY} lineWidth={2.5} />
      <Line points={[[0, y, 0], [0, y, 1]]} color={VIEW_COLORS.axisZ} lineWidth={2.5} />
    </group>
  );
}
