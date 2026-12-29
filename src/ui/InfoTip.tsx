import { Info } from 'lucide-react';

export function InfoTip({ text, position = 'left' }: { text: string; position?: 'top' | 'left' | 'right' }) {
  return (
    <span className="info-icon" data-tip={text} data-tip-pos={position} data-tip-wrap="" tabIndex={0} aria-label={text}>
      <Info size={13} />
    </span>
  );
}
