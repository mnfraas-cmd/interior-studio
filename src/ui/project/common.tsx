import type { ReactNode } from 'react';
import { useProjectStore } from '../../store/projectStore';
import { useAssetUrl } from '../useAssetUrl';

const EUR = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2 });
export const euro = (v: number | null | undefined) => (v === null || v === undefined ? '—' : EUR.format(v));
export const euro0 = (v: number | null | undefined) => (v === null || v === undefined ? '—' : new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(v));
export const num = (v: number, d = 1) => v.toFixed(d).replace('.', ',');

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <header className="pp-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      <div className="pp-actions">{children}</div>
    </header>
  );
}

/** Variant kiezen voor een overzicht; standaard de actieve. */
export function VariantSelect({ value, onChange, label = 'Variant' }: { value: string; onChange: (id: string) => void; label?: string }) {
  const variants = useProjectStore((s) => s.project.variants);
  const active = useProjectStore((s) => s.project.activeVariantId);
  return (
    <label className="pp-select">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        {variants.map((v) => (
          <option key={v.id} value={v.id}>
            {v.name}
            {v.id === active ? ' (actief)' : ''}
            {v.final ? ' ★ definitief' : ''}
          </option>
        ))}
      </select>
    </label>
  );
}

/** De variant die een overzicht standaard toont: het definitieve ontwerp, anders de actieve variant. */
export function defaultVariantId(p: { variants: { id: string; final: boolean }[]; activeVariantId: string }): string {
  return p.variants.find((v) => v.final)?.id ?? p.activeVariantId;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="pp-empty">
      <h3>{title}</h3>
      {children}
    </div>
  );
}

export function AssetImg({ id, alt, className, fallback }: { id: string | null | undefined; alt: string; className?: string; fallback?: string }) {
  const url = useAssetUrl(id ?? undefined);
  if (!url) return <div className={`asset-ph ${className ?? ''}`} style={fallback ? { background: fallback } : undefined} aria-label={alt} />;
  return <img src={url} alt={alt} className={className} draggable={false} />;
}

export function Kpi({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: 'warn' | 'ok' | 'muted' }) {
  return (
    <div className={`kpi${tone ? ` ${tone}` : ''}`}>
      <span className="kpi-label">{label}</span>
      <strong>{value}</strong>
      {note && <span className="kpi-note">{note}</span>}
    </div>
  );
}

/** Horizontale staven, één reeks (één kleur), met waarde rechts en hover-titel. */
export function Bars({ data, format, empty = 'Geen gegevens' }: { data: { label: string; value: number; note?: string }[]; format: (v: number) => string; empty?: string }) {
  const max = Math.max(1e-9, ...data.map((d) => Math.abs(d.value)));
  if (!data.length) return <p className="muted small">{empty}</p>;
  return (
    <div className="bars" role="table">
      {data.map((d) => (
        <div key={d.label} className="bar-row" role="row" title={`${d.label}: ${format(d.value)}${d.note ? ` · ${d.note}` : ''}`}>
          <span className="bar-label" role="cell">{d.label}</span>
          <span className="bar-track" role="cell">
            <span className="bar-fill" style={{ width: `${(Math.max(0, d.value) / max) * 100}%` }} />
          </span>
          <span className="bar-value" role="cell">
            {format(d.value)}
            {d.note && <em>{d.note}</em>}
          </span>
        </div>
      ))}
    </div>
  );
}

export function downloadText(text: string, filename: string, type = 'text/csv;charset=utf-8') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
