import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

interface Props {
  /** null = onbekend: het veld blijft leeg tot er iets wordt ingevuld. */
  value: number | null;
  format: (value: number) => string;
  parse: (text: string) => number | null;
  onCommit: (value: number) => void;
  min?: number;
  max?: number;
  /** Stap voor pijltje omhoog/omlaag (Shift = ×10). */
  step?: number;
  suffix?: string;
  ariaLabel: string;
  placeholder?: string;
}

/**
 * Numeriek invoerveld dat pas doorvoert bij Enter of als het veld de focus
 * verliest. Zo levert iedere wijziging precies één undo-stap op.
 * Ongeldige invoer wordt gemarkeerd en teruggezet.
 */
export function ValueInput({ value, format, parse, onCommit, min, max, step, suffix, ariaLabel, placeholder }: Props) {
  const show = (v: number | null) => (v === null ? '' : format(v));
  const [text, setText] = useState(show(value));
  const focused = useRef(false);
  const [invalid, setInvalid] = useState(false);

  // Externe wijzigingen (undo, slepen, andere eenheid) tonen, behalve tijdens het typen.
  useEffect(() => {
    if (!focused.current) setText(value === null ? '' : format(value));
  }, [value, format]);

  const clampValue = (v: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));

  const commit = (raw: string) => {
    if (raw.trim() === '' && value === null) return;
    const parsed = parse(raw);
    if (parsed === null) {
      setInvalid(true);
      setText(show(value));
      window.setTimeout(() => setInvalid(false), 900);
      return;
    }
    const next = clampValue(parsed);
    setText(format(next));
    if (next !== value) onCommit(next);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      commit(text);
      (event.target as HTMLInputElement).blur();
    } else if (event.key === 'Escape') {
      setText(show(value));
      (event.target as HTMLInputElement).blur();
    } else if (step && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      const base = parse(text) ?? value ?? 0;
      const delta = (event.shiftKey ? step * 10 : step) * (event.key === 'ArrowUp' ? 1 : -1);
      const next = clampValue(Math.round((base + delta) * 10000) / 10000);
      setText(format(next));
      onCommit(next);
    }
  };

  return (
    <div className="input-wrap">
      <input
        className={`input${invalid ? ' invalid' : ''}`}
        aria-label={ariaLabel}
        aria-invalid={invalid}
        value={text}
        placeholder={placeholder}
        onFocus={(e) => {
          focused.current = true;
          e.target.select();
        }}
        onBlur={() => {
          focused.current = false;
          commit(text);
        }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        spellCheck={false}
      />
      {suffix && <span className="suffix">{suffix}</span>}
    </div>
  );
}
