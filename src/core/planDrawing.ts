import { footprintCorners, footprintOf } from './furniture';
import { interiorPoint, polygonArea } from './polygon';
import { computeWallGeometries, solidFootprintPieces } from './walls';
import { kelvinToHex } from './lightColor';
import { resolveLight, type LightElement } from '../model/lighting';
import type { Material } from '../model/materials';
import type { Product } from '../model/product';
import type { AreaElement, DesignElement, FurnitureElement, OpeningElement, Vec2, WallElement } from '../model/types';

/**
 * Vectortekening van een plattegrond (fase 7), voor de vergelijkingsmodus, de presentatie-PDF
 * en voorvertoningen. Werkt op de ontwerpstaat van een variant; een "schilder" zet de vormen om
 * naar een canvas of een PDF. Coördinaten in meters (x naar rechts, z naar beneden).
 */

export interface Painter {
  polygon(points: Vec2[], style: { fill?: string; stroke?: string; width?: number; dash?: number[] }): void;
  line(a: Vec2, b: Vec2, style: { stroke: string; width: number; dash?: number[] }): void;
  circle(c: Vec2, r: number, style: { fill?: string; stroke?: string; width?: number }): void;
  /** Boog van hoek `start` naar `end` (radialen), altijd langs de kortste kant. */
  /** Tekst; `size` in meters (wordt geschaald zoals de tekening). */
  text(p: Vec2, text: string, style: { size: number; color: string; align?: 'left' | 'center' | 'right'; bold?: boolean }): void;
  arc(c: Vec2, r: number, start: number, end: number, style: { stroke: string; width: number; dash?: number[] }): void;
}

export type PlanKind = 'architecture' | 'furnished' | 'lighting';

export interface PlanOptions {
  kind: PlanKind;
  floorId: string;
  elements: DesignElement[];
  lights: LightElement[];
  products: Product[];
  materials: Material[];
  /** Vloeren inkleuren met de materiaalkleur (alleen inrichtingsplattegrond). */
  floorColors?: boolean;
}

export interface PlanLegendItem {
  number: number;
  name: string;
  detail: string;
  color?: string;
}

export interface Bounds {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export function planBounds(elements: DesignElement[], floorId: string): Bounds {
  const pts: Vec2[] = [];
  for (const e of elements) {
    if (e.floorId !== floorId) continue;
    if (e.type === 'wall') pts.push(e.a, e.b);
    else if (e.type === 'area') pts.push(...e.points);
    else if (e.type === 'furniture') pts.push(...footprintCorners(footprintOf(e)));
  }
  if (!pts.length) return { minX: -2, minZ: -2, maxX: 2, maxZ: 2 };
  const b = { minX: Math.min(...pts.map((p) => p.x)), minZ: Math.min(...pts.map((p) => p.z)), maxX: Math.max(...pts.map((p) => p.x)), maxZ: Math.max(...pts.map((p) => p.z)) };
  const pad = 0.4;
  return { minX: b.minX - pad, minZ: b.minZ - pad, maxX: b.maxX + pad, maxZ: b.maxZ + pad };
}

const INK = '#2b2722';
const SOFT = '#8b847a';

/** Tekent de plattegrond en geeft de legenda terug (genummerde meubels of lampen). */
export function drawPlan(p: Painter, o: PlanOptions): PlanLegendItem[] {
  const onFloor = o.elements.filter((e) => e.floorId === o.floorId);
  const walls = onFloor.filter((e): e is WallElement => e.type === 'wall');
  const openings = onFloor.filter((e): e is OpeningElement => e.type === 'opening');
  const areas = onFloor.filter((e): e is AreaElement => e.type === 'area');
  const furniture = onFloor.filter((e): e is FurnitureElement => e.type === 'furniture');
  const geoms = [...computeWallGeometries(walls, openings).values()];
  const legend: PlanLegendItem[] = [];

  // Vloeren
  for (const a of areas) {
    const m = o.floorColors && a.finish.materialId ? o.materials.find((x) => x.id === a.finish.materialId) : undefined;
    p.polygon(a.points, { fill: m ? tint(m.color, 0.55) : '#faf8f4' });
  }
  // Meubels
  if (o.kind === 'furnished') {
    furniture.forEach((f, i) => {
      const product = o.products.find((x) => x.id === f.productId);
      const corners = footprintCorners(footprintOf(f));
      p.polygon(corners, { fill: '#ffffff', stroke: INK, width: 0.012 });
      // Voorkant (de kant waar de rotatie 0 naar +z wijst)
      const c = Math.cos(f.rotation);
      const s = Math.sin(f.rotation);
      const front = (dx: number) => ({ x: f.position.x + dx * c + (f.depth / 2) * s, z: f.position.z - dx * s + (f.depth / 2) * c });
      p.line(front(-f.width / 2 + 0.03), front(f.width / 2 - 0.03), { stroke: SOFT, width: 0.01 });
      const n = i + 1;
      p.circle(f.position, 0.13, { fill: INK });
      p.text({ x: f.position.x, z: f.position.z + 0.045 }, String(n), { size: 0.13, color: '#ffffff', align: 'center', bold: true });
      legend.push({ number: n, name: product?.name ?? f.name, detail: `${Math.round(f.width * 100)} × ${Math.round(f.depth * 100)} × ${Math.round(f.height * 100)} cm` });
    });
  } else if (o.kind === 'lighting') {
    for (const f of furniture) p.polygon(footprintCorners(footprintOf(f)), { stroke: '#c9c3b9', width: 0.008 });
  }
  // Muren (massief) en openingen
  for (const g of geoms) for (const piece of solidFootprintPieces(g)) p.polygon(piece, { fill: INK });
  for (const g of geoms) {
    const { frame } = g;
    for (const span of g.openings) {
      const op = span.opening;
      const a = { x: frame.a.x + frame.d.x * span.u0, z: frame.a.z + frame.d.z * span.u0 };
      const b = { x: frame.a.x + frame.d.x * span.u1, z: frame.a.z + frame.d.z * span.u1 };
      const n = frame.n;
      const h = frame.thickness / 2;
      const off = (q: Vec2, k: number) => ({ x: q.x + n.x * k, z: q.z + n.z * k });
      if (op.kind === 'window') {
        p.polygon([off(a, h), off(b, h), off(b, -h), off(a, -h)], { fill: '#ffffff', stroke: INK, width: 0.01 });
        p.line(a, b, { stroke: INK, width: 0.01 });
      } else if (op.kind === 'door') {
        const sideSign = op.opensToRight ? -1 : 1;
        const hinge = op.hingeAtEnd ? b : a;
        const other = op.hingeAtEnd ? a : b;
        const w = span.u1 - span.u0;
        const leafEnd = off(hinge, sideSign * (h + w));
        p.line(off(hinge, sideSign * h), leafEnd, { stroke: INK, width: 0.012 });
        const start = Math.atan2(other.z - hinge.z, other.x - hinge.x);
        const end = Math.atan2(leafEnd.z - hinge.z, leafEnd.x - hinge.x);
        p.arc(hinge, w, start, end, { stroke: SOFT, width: 0.008, dash: [0.04, 0.03] });
      }
      // Raambekleding als dunne lijn aan de binnenkant
      if (o.kind === 'furnished' && op.treatment) {
        const t = op.treatment;
        const ext = t.mount === 'in-dag' ? 0 : t.overlap;
        const aa = { x: a.x - frame.d.x * ext, z: a.z - frame.d.z * ext };
        const bb = { x: b.x + frame.d.x * ext, z: b.z + frame.d.z * ext };
        for (const sgn of [1, -1]) {
          const inside = areas.some((ar) => pointIn(off({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, sgn * (h + 0.15)), ar.points));
          if (inside) p.line(off(aa, sgn * (h + 0.06)), off(bb, sgn * (h + 0.06)), { stroke: t.color, width: 0.03 });
        }
      }
    }
  }
  // Namen en oppervlak
  for (const a of areas) {
    const c = interiorPoint(a.points);
    p.text({ x: c.x, z: c.z - (o.kind === 'architecture' ? 0 : 0.35) }, a.name || 'Ruimte', { size: 0.17, color: INK, align: 'center', bold: true });
    p.text({ x: c.x, z: c.z - (o.kind === 'architecture' ? -0.22 : 0.13) }, `${polygonArea(a.points).toFixed(1).replace('.', ',')} m²`, { size: 0.13, color: SOFT, align: 'center' });
  }
  // Maten van de muren (bouwkundig)
  if (o.kind === 'architecture') {
    for (const g of geoms) {
      const { frame } = g;
      if (frame.length < 0.6) continue;
      const mid = { x: (frame.a.x + frame.b.x) / 2 + frame.n.x * (frame.thickness / 2 + 0.22), z: (frame.a.z + frame.b.z) / 2 + frame.n.z * (frame.thickness / 2 + 0.22) };
      p.text(mid, `${Math.round(frame.length * 100)}`, { size: 0.12, color: SOFT, align: 'center' });
    }
  }
  // Verlichting
  if (o.kind === 'lighting') {
    const fmap = new Map(o.elements.filter((e): e is FurnitureElement => e.type === 'furniture').map((f) => [f.id, f]));
    let n = 0;
    for (const l of o.lights) {
      const r = resolveLight(l, fmap);
      if (!r || r.floorId !== o.floorId) continue;
      n += 1;
      const col = l.spec.color ?? kelvinToHex(l.spec.kelvin);
      p.circle(r.position, 0.16, { fill: tint(col, 0.5), stroke: INK, width: 0.012 });
      p.line({ x: r.position.x - 0.11, z: r.position.z - 0.11 }, { x: r.position.x + 0.11, z: r.position.z + 0.11 }, { stroke: INK, width: 0.01 });
      p.line({ x: r.position.x - 0.11, z: r.position.z + 0.11 }, { x: r.position.x + 0.11, z: r.position.z - 0.11 }, { stroke: INK, width: 0.01 });
      p.text({ x: r.position.x + 0.22, z: r.position.z + 0.05 }, String(n), { size: 0.14, color: INK, bold: true });
      legend.push({ number: n, name: l.name, detail: `${l.spec.lumen} lm · ${l.spec.color ? 'eigen kleur' : `${l.spec.kelvin} K`} · ${Math.round(r.elevation * 100)} cm hoog${l.spec.on ? '' : ' · uit'}`, color: col });
    }
  }
  return legend;
}

/** Begin- en eindhoek zodat de boog met de klok mee (canvas) de kortste kant neemt. */
export function shortestArc(start: number, end: number): [number, number] {
  let d = end - start;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d <= -Math.PI) d += Math.PI * 2;
  return d >= 0 ? [start, start + d] : [start + d, start];
}

function pointIn(p: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const a = poly[i];
    const b = poly[j];
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

/** Mengt een kleur met wit (0 = kleur, 1 = wit). */
export function tint(hex: string, t: number): string {
  const h = /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#cccccc';
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  return '#' + c.map((v) => Math.round(v + (255 - v) * t).toString(16).padStart(2, '0')).join('');
}

/** Schilder voor een 2D-canvas. `scale` = pixels per meter; `origin` = linkerbovenhoek in meters. */
export class CanvasPainter implements Painter {
  constructor(private ctx: CanvasRenderingContext2D, private scale: number, private origin: Vec2, private offsetPx: { x: number; y: number } = { x: 0, y: 0 }) {}
  private X(v: Vec2) {
    return [(v.x - this.origin.x) * this.scale + this.offsetPx.x, (v.z - this.origin.z) * this.scale + this.offsetPx.y] as const;
  }
  polygon(points: Vec2[], s: { fill?: string; stroke?: string; width?: number; dash?: number[] }) {
    if (points.length < 2) return;
    const c = this.ctx;
    c.beginPath();
    points.forEach((pt, i) => (i ? c.lineTo(...this.X(pt)) : c.moveTo(...this.X(pt))));
    c.closePath();
    if (s.fill) {
      c.fillStyle = s.fill;
      c.fill();
    }
    if (s.stroke) {
      c.strokeStyle = s.stroke;
      c.lineWidth = Math.max(0.6, (s.width ?? 0.01) * this.scale);
      c.setLineDash((s.dash ?? []).map((d) => d * this.scale));
      c.stroke();
      c.setLineDash([]);
    }
  }
  line(a: Vec2, b: Vec2, s: { stroke: string; width: number; dash?: number[] }) {
    const c = this.ctx;
    c.beginPath();
    c.moveTo(...this.X(a));
    c.lineTo(...this.X(b));
    c.strokeStyle = s.stroke;
    c.lineWidth = Math.max(0.6, s.width * this.scale);
    c.setLineDash((s.dash ?? []).map((d) => d * this.scale));
    c.stroke();
    c.setLineDash([]);
  }
  circle(center: Vec2, r: number, s: { fill?: string; stroke?: string; width?: number }) {
    const c = this.ctx;
    c.beginPath();
    c.arc(...this.X(center), r * this.scale, 0, Math.PI * 2);
    if (s.fill) {
      c.fillStyle = s.fill;
      c.fill();
    }
    if (s.stroke) {
      c.strokeStyle = s.stroke;
      c.lineWidth = Math.max(0.6, (s.width ?? 0.01) * this.scale);
      c.stroke();
    }
  }
  text(pt: Vec2, text: string, s: { size: number; color: string; align?: 'left' | 'center' | 'right'; bold?: boolean }) {
    const c = this.ctx;
    const px = Math.max(7, s.size * this.scale);
    c.font = `${s.bold ? 600 : 400} ${px}px -apple-system, "Segoe UI", Inter, Helvetica, Arial, sans-serif`;
    c.fillStyle = s.color;
    c.textAlign = s.align ?? 'left';
    c.textBaseline = 'alphabetic';
    c.fillText(text, ...this.X(pt));
  }
  arc(center: Vec2, r: number, start: number, end: number, s: { stroke: string; width: number; dash?: number[] }) {
    const c = this.ctx;
    const [a0, a1] = shortestArc(start, end);
    c.beginPath();
    c.arc(...this.X(center), r * this.scale, a0, a1);
    c.strokeStyle = s.stroke;
    c.lineWidth = Math.max(0.6, s.width * this.scale);
    c.setLineDash((s.dash ?? []).map((d) => d * this.scale));
    c.stroke();
    c.setLineDash([]);
  }
}

/** Tekent een plattegrond passend in een canvas van w × h pixels; geeft de legenda terug. */
export function planToCanvas(canvas: HTMLCanvasElement, o: PlanOptions, background = '#ffffff'): PlanLegendItem[] {
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const b = planBounds(o.elements, o.floorId);
  const scale = Math.min(canvas.width / (b.maxX - b.minX), canvas.height / (b.maxZ - b.minZ));
  const offset = { x: (canvas.width - (b.maxX - b.minX) * scale) / 2, y: (canvas.height - (b.maxZ - b.minZ) * scale) / 2 };
  return drawPlan(new CanvasPainter(ctx, scale, { x: b.minX, z: b.minZ }, offset), o);
}
