import { useCallback } from 'react';
import { formatLength, parseLength } from '../core/units';
import { useProjectStore } from '../store/projectStore';
import { ValueInput } from './ValueInput';

interface Props {
  value: number | null;
  onCommit: (meters: number) => void;
  min?: number;
  max?: number;
  ariaLabel: string;
  placeholder?: string;
}

/** Lengte-invoer in de gekozen eenheid. Accepteert ook "120 cm" of "1,2 m". */
export function LengthInput({ value, onCommit, min, max, ariaLabel, placeholder }: Props) {
  const unit = useProjectStore((s) => s.project.settings.displayUnit);
  const gridSize = useProjectStore((s) => s.project.settings.gridSize);
  const format = useCallback((v: number) => formatLength(v, unit, false), [unit]);
  const parse = useCallback((text: string) => parseLength(text, unit), [unit]);
  return (
    <ValueInput
      value={value}
      format={format}
      parse={parse}
      onCommit={onCommit}
      min={min}
      max={max}
      step={gridSize}
      suffix={unit}
      ariaLabel={ariaLabel}
      placeholder={placeholder}
    />
  );
}
