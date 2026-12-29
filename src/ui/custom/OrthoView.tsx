import { partFootprint, partVertical, type CustomPart } from '../../model/custom';
import { formatLength } from '../../core/units';

/**
 * Orthografisch aanzicht (voor, zij of boven) als SVG, met maatlijnen.
 * Iedere vorm wordt als omhullende van zijn geprojecteerde hoekpunten getekend, van ver naar
 * dichtbij, zodat wat vooraan staat bovenop ligt.
 */

export type ViewKind = 'front' | 'side' | 'top';
export const VIEW_LABELS: Record<ViewKind, string> = { front: 'Vooraanzicht', side: 'Zijaanzicht (rechts)', top: 'Bovenaanzicht' };

type P2 = [number, number];

function hull(points: P2[]): P2[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: P2[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: P2[] = [];
  for (const p of [...pts].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** Projectie: schermcoördinaten (x naar rechts, y omhoog) en diepte (groter = dichter bij de kijker). */
export function project(p: CustomPart, view: ViewKind): { poly: P2[]; depth: number } {
  const fp = partFootprint(p, 20);
  const [y0, y1] = partVertical(p);
  const pts3 = fp.flatMap(([x, z]) => [[x, y0, z], [x, y1, z]] as [number, number, number][]);
  let pts: P2[];
  let depth: number;
  if (view === 'front') {
    pts = pts3.map(([x, y]) => [x, y]);
    depth = Math.max(...pts3.map((q) => q[2]));
  } else if (view === 'side') {
    // Gezien van rechts (vanaf +x): de voorkant (+z) staat links.
    pts = pts3.map(([, y, z]) => [-z, y]);
    depth = Math.max(...pts3.map((q) => q[0]));
  } else {
    // Van boven: x naar rechts, voorkant (+z) onderaan.
    pts = pts3.map(([x, , z]) => [x, -z]);
    depth = y1;
  }
  return { poly: hull(pts), depth };
}

interface Props {
  view: ViewKind;
  parts: CustomPart[];
  selected: string[];
  onSelect: (id: string | null, add: boolean) => void;
  colorOf: (p: CustomPart) => string;
  unit: 'mm' | 'cm' | 'm';
  /** Extra maatketen in het vooraanzicht (bijv. modulebreedtes): grenzen in x. */
  chain?: number[];
}

export function OrthoView({ view, parts, selected, onSelect, colorOf, unit, chain }: Props) {
  const shapes = parts.map((p) => ({ p, ...project(p, view) })).sort((a, b) => a.depth - b.depth);
  const all = shapes.flatMap((s) => s.poly);
  if (!all.length) return <div className="ortho-empty">Geen onderdelen</div>;
  const minX = Math.min(...all.map((q) => q[0]));
  const maxX = Math.max(...all.map((q) => q[0]));
  const minY = Math.min(...all.map((q) => q[1]));
  const maxY = Math.max(...all.map((q) => q[1]));
  const span = Math.max(maxX - minX, maxY - minY, 0.2);
  const pad = span * 0.16;
  const fs = span * 0.035;
  // SVG-y loopt omlaag: spiegel y.
  const vb = `${minX - pad} ${-maxY - pad} ${maxX - minX + 2 * pad} ${maxY - minY + 2 * pad}`;
  const sel = new Set(selected);
  const tick = span * 0.012;
  const dimH = (x0: number, x1: number, y: number, label: string, key: string) => (
    <g key={key} className="dim">
      <line x1={x0} x2={x1} y1={y} y2={y} />
      <line x1={x0} x2={x0} y1={y - tick} y2={y + tick} />
      <line x1={x1} x2={x1} y1={y - tick} y2={y + tick} />
      <text x={(x0 + x1) / 2} y={y - tick * 1.2} fontSize={fs} textAnchor="middle">{label}</text>
    </g>
  );
  const dimV = (y0: number, y1: number, x: number, label: string, key: string) => (
    <g key={key} className="dim">
      <line x1={x} x2={x} y1={y0} y2={y1} />
      <line x1={x - tick} x2={x + tick} y1={y0} y2={y0} />
      <line x1={x - tick} x2={x + tick} y1={y1} y2={y1} />
      <text x={x - tick * 1.5} y={(y0 + y1) / 2} fontSize={fs} textAnchor="middle" transform={`rotate(-90 ${x - tick * 1.5} ${(y0 + y1) / 2})`}>{label}</text>
    </g>
  );
  const selShapes = shapes.filter((s) => sel.has(s.p.id));
  return (
    <svg className="ortho" viewBox={vb} preserveAspectRatio="xMidYMid meet" onPointerDown={(e) => e.target === e.currentTarget && onSelect(null, false)}>
      {view !== 'top' && <line className="floor-line" x1={minX - pad} x2={maxX + pad} y1={-0} y2={0} />}
      {shapes.map(({ p, poly }) => (
        <polygon
          key={p.id}
          points={poly.map(([x, y]) => `${x},${-y}`).join(' ')}
          className={`part${sel.has(p.id) ? ' selected' : ''}${p.role === 'glass' ? ' glass' : ''}`}
          style={{ fill: colorOf(p) }}
          onPointerDown={(e) => {
            e.stopPropagation();
            onSelect(p.id, e.shiftKey || e.metaKey);
          }}
        >
          <title>{p.name}</title>
        </polygon>
      ))}
      {dimH(minX, maxX, -minY + pad * 0.55, formatLength(maxX - minX, unit), 'w')}
      {dimV(-maxY, -minY, minX - pad * 0.55, formatLength(maxY - minY, unit), 'h')}
      {view === 'front' && chain && chain.length > 2 &&
        chain.slice(0, -1).map((x0, i) => dimH(x0, chain[i + 1], -maxY - pad * 0.4, formatLength(chain[i + 1] - x0, unit), `c${i}`))}
      {selShapes.length === 1 && (() => {
        const q = selShapes[0].poly;
        const x0 = Math.min(...q.map((v) => v[0]));
        const x1 = Math.max(...q.map((v) => v[0]));
        const y0 = Math.min(...q.map((v) => v[1]));
        const y1 = Math.max(...q.map((v) => v[1]));
        return (
          <g className="sel-dim">
            <text x={(x0 + x1) / 2} y={-y1 - tick} fontSize={fs * 0.9} textAnchor="middle">
              {formatLength(x1 - x0, unit, false)} × {formatLength(y1 - y0, unit)}
            </text>
          </g>
        );
      })()}
    </svg>
  );
}
