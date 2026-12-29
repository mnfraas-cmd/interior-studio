import type { ButtonHTMLAttributes, ReactNode } from 'react';

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  tip: string;
  tipPos?: 'top' | 'left' | 'right' | 'bottom';
  pressed?: boolean;
  label?: ReactNode;
  children: ReactNode;
  variant?: 'danger';
}

export function IconButton({ tip, tipPos, pressed, label, children, variant, className, ...rest }: Props) {
  return (
    <button
      type="button"
      className={['icon-btn', label ? 'labeled' : '', variant ?? '', className ?? ''].join(' ').trim()}
      data-tip={tip}
      data-tip-pos={tipPos === 'bottom' ? undefined : tipPos}
      aria-label={tip.split('\n')[0]}
      aria-pressed={pressed}
      {...rest}
    >
      {children}
      {label && <span>{label}</span>}
    </button>
  );
}
