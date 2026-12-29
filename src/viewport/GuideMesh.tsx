import { Line } from '@react-three/drei';
import type { GuideElement } from '../model/types';
import { useUiStore } from '../store/uiStore';
import { VIEW_COLORS } from './theme';

export function GuideMesh({ guide, floorElevation }: { guide: GuideElement; floorElevation: number }) {
  const selected = useUiStore((s) => s.selectedId === guide.id);
  const y = floorElevation + 0.03;
  return (
    <Line
      points={[
        [guide.a.x, y, guide.a.z],
        [guide.b.x, y, guide.b.z],
      ]}
      color={selected ? VIEW_COLORS.accent : guide.color}
      lineWidth={selected ? 2.5 : 1.4}
      dashed={guide.dashed}
      dashSize={0.12}
      gapSize={0.08}
      onPointerDown={(e) => {
        if (useUiStore.getState().tool !== 'select' || e.button !== 0) return;
        e.stopPropagation();
        useUiStore.getState().select(guide.id);
      }}
    />
  );
}
