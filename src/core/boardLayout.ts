/**
 * Automatische indelingsvoorstellen voor een moodboard (fase 7). Rekent alleen posities uit;
 * beelden houden hun verhouding (worden ingepast, niet vervormd).
 */

export type LayoutStyle = 'raster' | 'collage' | 'redactioneel';
export const LAYOUT_STYLES: { id: LayoutStyle; label: string }[] = [
  { id: 'raster', label: 'Raster' },
  { id: 'collage', label: 'Collage met hoofdbeeld' },
  { id: 'redactioneel', label: 'Redactioneel' },
];

export interface LayoutInput {
  id: string;
  kind: 'image' | 'text' | 'color' | 'note' | 'shape';
  /** Breedte / hoogte van het beeld. */
  aspect: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Past een beeld met verhouding `aspect` in een vak (gecentreerd). */
export function fit(cell: Rect, aspect: number): Rect {
  let w = cell.w;
  let h = w / aspect;
  if (h > cell.h) {
    h = cell.h;
    w = h * aspect;
  }
  return { x: cell.x + (cell.w - w) / 2, y: cell.y + (cell.h - h) / 2, w, h };
}

function grid(n: number, area: Rect, gap: number, preferCols?: number): Rect[] {
  if (n <= 0) return [];
  const cols = preferCols ?? Math.ceil(Math.sqrt(n * (area.w / area.h)));
  const rows = Math.ceil(n / cols);
  const cw = (area.w - gap * (cols - 1)) / cols;
  const ch = (area.h - gap * (rows - 1)) / rows;
  return Array.from({ length: n }, (_, i) => ({ x: area.x + (i % cols) * (cw + gap), y: area.y + Math.floor(i / cols) * (ch + gap), w: cw, h: ch }));
}

export function suggestLayout(items: LayoutInput[], W: number, H: number, style: LayoutStyle): Map<string, Rect> {
  const m = Math.round(Math.min(W, H) * 0.06);
  const gap = Math.round(Math.min(W, H) * 0.02);
  const out = new Map<string, Rect>();
  const images = items.filter((i) => i.kind === 'image');
  const texts = items.filter((i) => i.kind === 'text' || i.kind === 'note');
  const colors = items.filter((i) => i.kind === 'color');
  const colorH = colors.length ? Math.round(H * 0.16) : 0;
  const textH = texts.length ? Math.round(H * 0.12) : 0;
  const content: Rect = { x: m, y: m + (style === 'redactioneel' ? 0 : textH), w: W - 2 * m, h: H - 2 * m - colorH - (colorH ? gap : 0) - (style === 'redactioneel' ? 0 : textH) };

  if (style === 'raster' || images.length <= 1) {
    grid(images.length, content, gap).forEach((c, i) => out.set(images[i].id, fit(c, images[i].aspect)));
  } else if (style === 'collage') {
    const hero = { x: content.x, y: content.y, w: content.w * 0.58, h: content.h };
    out.set(images[0].id, fit(hero, images[0].aspect));
    const rest = { x: content.x + hero.w + gap, y: content.y, w: content.w - hero.w - gap, h: content.h };
    grid(images.length - 1, rest, gap, images.length - 1 > 3 ? 2 : 1).forEach((c, i) => out.set(images[i + 1].id, fit(c, images[i + 1].aspect)));
  } else {
    // Redactioneel: hoofdbeeld links, tekst rechtsboven, kleinere beelden eronder in kolommen.
    const heroW = content.w * 0.5;
    out.set(images[0].id, fit({ x: content.x, y: content.y, w: heroW, h: content.h }, images[0].aspect));
    const right = { x: content.x + heroW + gap * 1.5, y: content.y, w: content.w - heroW - gap * 1.5, h: content.h };
    const tH = texts.length ? Math.round(right.h * 0.28) : 0;
    texts.forEach((t, i) => out.set(t.id, { x: right.x, y: right.y + (i * tH) / texts.length, w: right.w, h: tH / texts.length - gap / 2 }));
    grid(images.length - 1, { x: right.x, y: right.y + tH + (tH ? gap : 0), w: right.w, h: right.h - tH - (tH ? gap : 0) }, gap, 2).forEach((c, i) => out.set(images[i + 1].id, fit(c, images[i + 1].aspect)));
  }
  if (style !== 'redactioneel') texts.forEach((t, i) => out.set(t.id, { x: m + (i * (W - 2 * m)) / texts.length, y: m, w: (W - 2 * m) / texts.length - gap, h: textH - gap }));
  if (colors.length) {
    const sw = Math.min(colorH * 0.9, (W - 2 * m - gap * (colors.length - 1)) / colors.length);
    colors.forEach((c, i) => out.set(c.id, { x: m + i * (sw + gap), y: H - m - colorH, w: sw, h: colorH }));
  }
  return out;
}
