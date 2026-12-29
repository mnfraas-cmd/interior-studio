import { jsPDF } from 'jspdf';
import { getAssetBlob } from '../../persistence/assetCache';
import type { Painter } from '../../core/planDrawing';
import type { Vec2 } from '../../model/types';

/**
 * Kleine opmaaklaag boven jsPDF voor rustige, redactionele documenten (fase 7).
 * Standaardlettertypen (Helvetica en Times) zitten in elke PDF-lezer; tekst blijft selecteerbaar.
 * Maten in millimeters.
 */

export const INK = '#2b2722';
export const SOFT = '#8b847a';
export const LINE = '#e2dcd2';
export const ACCENT = '#9c7445';
export const PAPER = '#fbfaf7';

export type PageFormat = 'a4' | 'a3';
export type Orientation = 'portrait' | 'landscape';

const rgb = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

/** Tekens die de standaardlettertypen niet kennen vervangen. */
export const safe = (s: string) => s.replace(/★/g, '*').replace(/[≈]/g, '~').replace(/[\u2009\u202f]/g, ' ').replace(/[^\x20-\x7e\u00a0-\u00ff€‘’“”–—…•·×²³]/g, '');

export class Doc {
  readonly pdf: jsPDF;
  readonly W: number;
  readonly H: number;
  readonly m: number;
  y = 0;
  private pageNo = 0;
  readonly footerLeft: string;

  constructor(format: PageFormat, orientation: Orientation, footerLeft = '') {
    this.pdf = new jsPDF({ unit: 'mm', format, orientation, compress: true });
    this.W = this.pdf.internal.pageSize.getWidth();
    this.H = this.pdf.internal.pageSize.getHeight();
    this.m = format === 'a3' ? 22 : 16;
    this.footerLeft = footerLeft;
  }

  get scale() {
    return this.W / 210 > 1.3 ? 1.25 : 1;
  }

  /** Nieuwe pagina met sectiekop (klein label + grote titel). */
  page(label?: string, title?: string, background = PAPER): void {
    if (this.pageNo > 0) this.pdf.addPage();
    this.pageNo += 1;
    this.fill(background);
    this.pdf.rect(0, 0, this.W, this.H, 'F');
    this.y = this.m;
    if (label || title) {
      if (label) {
        this.font('helvetica', 'normal', 7.5, ACCENT);
        this.pdf.text(safe(label.toUpperCase()), this.m, this.y + 3, { charSpace: 0.6 });
      }
      if (title) {
        this.font('times', 'normal', 24 * this.scale, INK);
        this.pdf.text(safe(title), this.m, this.y + 14 * this.scale);
      }
      this.y += 22 * this.scale;
      this.stroke(LINE);
      this.pdf.setLineWidth(0.25);
      this.pdf.line(this.m, this.y, this.W - this.m, this.y);
      this.y += 7;
    }
  }

  fill(hex: string) {
    this.pdf.setFillColor(...rgb(hex));
  }
  stroke(hex: string) {
    this.pdf.setDrawColor(...rgb(hex));
  }
  font(family: 'helvetica' | 'times', style: 'normal' | 'bold' | 'italic', size: number, color = INK) {
    this.pdf.setFont(family, style);
    this.pdf.setFontSize(size);
    this.pdf.setTextColor(...rgb(color));
  }

  /** Ruimte reserveren; nieuwe pagina (met dezelfde kop) als het niet past. */
  ensure(h: number, label?: string, title?: string) {
    if (this.y + h > this.H - this.m - 8) this.page(label, title ? `${title} (vervolg)` : undefined);
  }

  /** Doorlopende tekst; geeft de gebruikte hoogte terug. */
  paragraph(text: string, x: number, width: number, size = 9.5, color = INK, family: 'helvetica' | 'times' = 'helvetica', style: 'normal' | 'italic' | 'bold' = 'normal', lineH = 1.45): number {
    this.font(family, style, size, color);
    const lines = this.pdf.splitTextToSize(safe(text), width) as string[];
    const lh = (size * 0.3528) * lineH;
    lines.forEach((l, i) => this.pdf.text(l, x, this.y + lh * (i + 0.8)));
    return lines.length * lh;
  }

  /** Tabel met kop; rijen lopen door op een volgende pagina. */
  table(cols: { title: string; width: number; align?: 'left' | 'right' }[], rows: (string | { text: string; link?: string; bold?: boolean; color?: string })[][], opts: { label?: string; title?: string; size?: number; zebra?: boolean } = {}) {
    const size = opts.size ?? 8.5;
    const lh = size * 0.3528 * 1.35;
    const x0 = this.m;
    const header = () => {
      this.font('helvetica', 'bold', size - 0.5, SOFT);
      let x = x0;
      for (const c of cols) {
        this.pdf.text(safe(c.title.toUpperCase()), c.align === 'right' ? x + c.width - 1 : x + 1, this.y + 4, { align: c.align === 'right' ? 'right' : 'left', charSpace: 0.2 });
        x += c.width;
      }
      this.y += 6.5;
      this.stroke(INK);
      this.pdf.setLineWidth(0.3);
      this.pdf.line(x0, this.y - 1.5, x0 + cols.reduce((s, c) => s + c.width, 0), this.y - 1.5);
    };
    header();
    rows.forEach((row, ri) => {
      const cells = row.map((cell, i) => {
        const c = typeof cell === 'string' ? { text: cell } : cell;
        this.font('helvetica', c.bold ? 'bold' : 'normal', size);
        return { ...c, lines: this.pdf.splitTextToSize(safe(c.text), cols[i].width - 2) as string[] };
      });
      const h = Math.max(...cells.map((c) => c.lines.length)) * lh + 2.5;
      if (this.y + h > this.H - this.m - 8) {
        this.page(opts.label, opts.title ? `${opts.title} (vervolg)` : undefined);
        header();
      }
      if (opts.zebra && ri % 2 === 1) {
        this.fill('#f3efe8');
        this.pdf.rect(x0, this.y - 1, cols.reduce((s, c) => s + c.width, 0), h, 'F');
      }
      let x = x0;
      cells.forEach((c, i) => {
        this.font('helvetica', c.bold ? 'bold' : 'normal', size, c.color ?? (c.link ? ACCENT : INK));
        c.lines.forEach((l, li) => this.pdf.text(l, cols[i].align === 'right' ? x + cols[i].width - 1 : x + 1, this.y + lh * (li + 0.9), { align: cols[i].align === 'right' ? 'right' : 'left' }));
        if (c.link) this.pdf.link(x, this.y - 1, cols[i].width, h, { url: c.link });
        x += cols[i].width;
      });
      this.y += h;
      this.stroke(LINE);
      this.pdf.setLineWidth(0.15);
      this.pdf.line(x0, this.y - 0.5, x0 + cols.reduce((s, c) => s + c.width, 0), this.y - 0.5);
    });
    this.y += 3;
  }

  /** Afbeelding passend in een kader (beeldverhouding blijft). */
  image(dataUrl: string, x: number, y: number, w: number, h: number, imgW: number, imgH: number, mode: 'contain' | 'cover' = 'contain'): { x: number; y: number; w: number; h: number } {
    const r = imgW / imgH;
    let dw = w;
    let dh = w / r;
    if ((mode === 'contain' && dh > h) || (mode === 'cover' && dh < h)) {
      dh = h;
      dw = h * r;
    }
    const dx = x + (w - dw) / 2;
    const dy = y + (h - dh) / 2;
    if (mode === 'cover') {
      // Bijsnijden via een tijdelijke uitsnede (jsPDF knipt niet): het aanroepende deel levert al bijgesneden beelden.
    }
    this.pdf.addImage(dataUrl, dataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG', dx, dy, dw, dh, undefined, 'FAST');
    return { x: dx, y: dy, w: dw, h: dh };
  }

  /** Paginanummers en voettekst op alle pagina's (behalve het voorblad). */
  finish(): Blob {
    const n = this.pdf.getNumberOfPages();
    for (let i = 2; i <= n; i += 1) {
      this.pdf.setPage(i);
      this.font('helvetica', 'normal', 7, SOFT);
      this.pdf.text(safe(this.footerLeft), this.m, this.H - this.m / 2);
      this.pdf.text(`${i} / ${n}`, this.W - this.m, this.H - this.m / 2, { align: 'right' });
    }
    return this.pdf.output('blob');
  }
}

/** Bestand uit de lokale opslag als JPEG (witte achtergrond), maximaal `max` pixels. */
export async function assetToJpeg(assetId: string | null | undefined, max = 1600, crop?: { x: number; y: number; w: number; h: number }): Promise<{ url: string; w: number; h: number } | null> {
  if (!assetId) return null;
  const blob = await getAssetBlob(assetId);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const sx = crop ? crop.x * img.naturalWidth : 0;
    const sy = crop ? crop.y * img.naturalHeight : 0;
    const sw = crop ? crop.w * img.naturalWidth : img.naturalWidth;
    const sh = crop ? crop.h * img.naturalHeight : img.naturalHeight;
    const s = Math.min(1, max / Math.max(sw, sh));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(sw * s));
    c.height = Math.max(1, Math.round(sh * s));
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return { url: c.toDataURL('image/jpeg', 0.88), w: c.width, h: c.height };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Schilder voor jsPDF (plattegrond als vectortekening). */
export class PdfPainter implements Painter {
  constructor(private pdf: jsPDF, private scale: number, private origin: Vec2, private offset: { x: number; y: number }) {}
  private X(v: Vec2): [number, number] {
    return [(v.x - this.origin.x) * this.scale + this.offset.x, (v.z - this.origin.z) * this.scale + this.offset.y];
  }
  private lw(w: number) {
    return Math.max(0.12, w * this.scale);
  }
  polygon(points: Vec2[], s: { fill?: string; stroke?: string; width?: number; dash?: number[] }) {
    if (points.length < 3) return;
    const pts = points.map((p) => this.X(p));
    const deltas = pts.slice(1).map((p, i) => [p[0] - pts[i][0], p[1] - pts[i][1]]);
    if (s.fill) this.pdf.setFillColor(...rgb(s.fill));
    if (s.stroke) {
      this.pdf.setDrawColor(...rgb(s.stroke));
      this.pdf.setLineWidth(this.lw(s.width ?? 0.01));
    }
    this.pdf.lines(deltas, pts[0][0], pts[0][1], [1, 1], s.fill && s.stroke ? 'FD' : s.fill ? 'F' : 'S', true);
  }
  line(a: Vec2, b: Vec2, s: { stroke: string; width: number; dash?: number[] }) {
    this.pdf.setDrawColor(...rgb(s.stroke));
    this.pdf.setLineWidth(this.lw(s.width));
    if (s.dash) this.pdf.setLineDashPattern(s.dash.map((d) => d * this.scale), 0);
    this.pdf.line(...this.X(a), ...this.X(b));
    if (s.dash) this.pdf.setLineDashPattern([], 0);
  }
  circle(c: Vec2, r: number, s: { fill?: string; stroke?: string; width?: number }) {
    if (s.fill) this.pdf.setFillColor(...rgb(s.fill));
    if (s.stroke) {
      this.pdf.setDrawColor(...rgb(s.stroke));
      this.pdf.setLineWidth(this.lw(s.width ?? 0.01));
    }
    this.pdf.circle(...this.X(c), r * this.scale, s.fill && s.stroke ? 'FD' : s.fill ? 'F' : 'S');
  }
  text(p: Vec2, text: string, s: { size: number; color: string; align?: 'left' | 'center' | 'right'; bold?: boolean }) {
    this.pdf.setFont('helvetica', s.bold ? 'bold' : 'normal');
    this.pdf.setFontSize(Math.max(4.5, (s.size * this.scale) / 0.3528));
    this.pdf.setTextColor(...rgb(s.color));
    this.pdf.text(safe(text), ...this.X(p), { align: s.align ?? 'left' });
  }
  arc(c: Vec2, r: number, start: number, end: number, s: { stroke: string; width: number; dash?: number[] }) {
    let d = end - start;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d <= -Math.PI) d += Math.PI * 2;
    const n = 16;
    for (let i = 0; i < n; i += 1) {
      const a0 = start + (d * i) / n;
      const a1 = start + (d * (i + 1)) / n;
      if (s.dash && i % 2 === 1) continue;
      this.line({ x: c.x + Math.cos(a0) * r, z: c.z + Math.sin(a0) * r }, { x: c.x + Math.cos(a1) * r, z: c.z + Math.sin(a1) * r }, { stroke: s.stroke, width: s.width });
    }
  }
}

export function downloadBlob(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
