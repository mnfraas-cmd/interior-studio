import type { TextureEdits } from '../model/materials';

/**
 * Textuurbewerking zonder browser-API's (testbaar): perspectiefcorrectie van een vierhoek
 * naar een rechthoek, kwartslagen, spiegelen en voorzichtige kleurcorrectie.
 *
 * De bron blijft onaangeroerd; het resultaat is een nieuwe afbeelding.
 */

export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray; // RGBA
}

type Mat3 = [number, number, number, number, number, number, number, number, number];

/** Projectieve afbeelding van het eenheidsvierkant naar vierhoek p0..p3 (linksboven, rechtsboven, rechtsonder, linksonder). */
export function squareToQuad(p: [number, number][]): Mat3 {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = p;
  const dx1 = x1 - x2;
  const dx2 = x3 - x2;
  const dy1 = y1 - y2;
  const dy2 = y3 - y2;
  const sx = x0 - x1 + x2 - x3;
  const sy = y0 - y1 + y2 - y3;
  let g = 0;
  let h = 0;
  if (Math.abs(sx) > 1e-12 || Math.abs(sy) > 1e-12) {
    const det = dx1 * dy2 - dx2 * dy1;
    g = (sx * dy2 - sy * dx2) / det;
    h = (dx1 * sy - dy1 * sx) / det;
  }
  const a = x1 - x0 + g * x1;
  const b = x3 - x0 + h * x3;
  const c = x0;
  const d = y1 - y0 + g * y1;
  const e = y3 - y0 + h * y3;
  const f = y0;
  return [a, b, c, d, e, f, g, h, 1];
}

export function applyHomography(m: Mat3, u: number, v: number): [number, number] {
  const w = m[6] * u + m[7] * v + m[8];
  return [(m[0] * u + m[1] * v + m[2]) / w, (m[3] * u + m[4] * v + m[5]) / w];
}

const dist = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Uitvoermaat in pixels: gemiddelde zijlengtes van de vierhoek, begrensd. */
export function outputSize(quadPx: [number, number][], max = 2048): { width: number; height: number } {
  const w = (dist(quadPx[0], quadPx[1]) + dist(quadPx[3], quadPx[2])) / 2;
  const h = (dist(quadPx[0], quadPx[3]) + dist(quadPx[1], quadPx[2])) / 2;
  const s = Math.min(1, max / Math.max(w, h, 1));
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
}

function sample(src: Pixels, x: number, y: number, out: number[]): void {
  const fx = Math.min(src.width - 1, Math.max(0, x - 0.5));
  const fy = Math.min(src.height - 1, Math.max(0, y - 0.5));
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(src.width - 1, x0 + 1);
  const y1 = Math.min(src.height - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const d = src.data;
  for (let c = 0; c < 4; c += 1) {
    const a = d[(y0 * src.width + x0) * 4 + c];
    const b = d[(y0 * src.width + x1) * 4 + c];
    const e = d[(y1 * src.width + x0) * 4 + c];
    const f = d[(y1 * src.width + x1) * 4 + c];
    out[c] = (a * (1 - tx) + b * tx) * (1 - ty) + (e * (1 - tx) + f * tx) * ty;
  }
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h /= 6;
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l, l, l];
  const hue = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue(p, q, h + 1 / 3), hue(p, q, h), hue(p, q, h - 1 / 3)];
}

/** Kleurcorrectie op één pixel (waarden 0..255). */
export function adjustColor(rgb: [number, number, number], e: Pick<TextureEdits, 'brightness' | 'contrast' | 'saturation' | 'hue'>): [number, number, number] {
  let [r, g, b] = rgb.map((v) => v / 255) as [number, number, number];
  if (e.hue !== 0 || e.saturation !== 0) {
    const [h, s, l] = rgbToHsl(r, g, b);
    [r, g, b] = hslToRgb((h + e.hue / 360 + 1) % 1, Math.min(1, Math.max(0, s * (1 + e.saturation))), l);
  }
  const c = 1 + e.contrast;
  const f = (v: number) => Math.min(1, Math.max(0, (v - 0.5) * c + 0.5 + e.brightness));
  return [f(r) * 255, f(g) * 255, f(b) * 255];
}

/** Volledige bewerking: perspectief/uitsnede → draaien → spiegelen → kleur. */
export function processTexture(src: Pixels, edits: TextureEdits, maxSize = 2048): Pixels {
  const quadPx = edits.quad.map(([u, v]) => [u * src.width, v * src.height] as [number, number]);
  const { width: w0, height: h0 } = outputSize(quadPx, maxSize);
  const m = squareToQuad(quadPx);
  const turns = ((edits.rotation % 4) + 4) % 4;
  const width = turns % 2 === 0 ? w0 : h0;
  const height = turns % 2 === 0 ? h0 : w0;
  const data = new Uint8ClampedArray(width * height * 4);
  const px = [0, 0, 0, 0];
  const colorChange = edits.brightness !== 0 || edits.contrast !== 0 || edits.saturation !== 0 || edits.hue !== 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      // Terug van uitvoer naar het resultaat vóór draaien en spiegelen (draaien met de klok mee).
      const fx = edits.flipX ? width - 1 - x : x;
      const fy = edits.flipY ? height - 1 - y : y;
      let ox = fx;
      let oy = fy;
      if (turns === 1) [ox, oy] = [fy, h0 - 1 - fx];
      else if (turns === 2) [ox, oy] = [w0 - 1 - fx, h0 - 1 - fy];
      else if (turns === 3) [ox, oy] = [w0 - 1 - fy, fx];
      const [sx, sy] = applyHomography(m, (ox + 0.5) / w0, (oy + 0.5) / h0);
      sample(src, sx, sy, px);
      let r = px[0];
      let g = px[1];
      let b = px[2];
      if (colorChange) [r, g, b] = adjustColor([r, g, b], edits);
      const i = (y * width + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = px[3];
    }
  }
  return { width, height, data };
}

/**
 * Hoe goed sluit de textuur aan bij herhaling? Gemiddeld kleurverschil (0..1) tussen de linker-
 * en rechterkolom (horizontale naad) en tussen bovenste en onderste rij (verticale naad),
 * vergeleken met het gemiddelde verschil tussen naburige kolommen binnen de afbeelding.
 */
export function seamScore(p: Pixels): { horizontal: number; vertical: number; baseline: number } {
  const at = (x: number, y: number, c: number) => p.data[(y * p.width + x) * 4 + c];
  const colDiff = (x0: number, x1: number) => {
    let s = 0;
    for (let y = 0; y < p.height; y += 1) for (let c = 0; c < 3; c += 1) s += Math.abs(at(x0, y, c) - at(x1, y, c));
    return s / (p.height * 3 * 255);
  };
  const rowDiff = (y0: number, y1: number) => {
    let s = 0;
    for (let x = 0; x < p.width; x += 1) for (let c = 0; c < 3; c += 1) s += Math.abs(at(x, y0, c) - at(x, y1, c));
    return s / (p.width * 3 * 255);
  };
  const mx = Math.floor(p.width / 2);
  const my = Math.floor(p.height / 2);
  const baseline = p.width > 2 && p.height > 2 ? (colDiff(mx - 1, mx) + rowDiff(my - 1, my)) / 2 : 0;
  return { horizontal: colDiff(p.width - 1, 0), vertical: rowDiff(p.height - 1, 0), baseline };
}

/** Gemiddelde kleur in een vierkantje rond (x, y), als #rrggbb. */
export function pickColor(p: Pixels, x: number, y: number, radius = 2): string {
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      const xx = Math.round(x + dx);
      const yy = Math.round(y + dy);
      if (xx < 0 || yy < 0 || xx >= p.width || yy >= p.height) continue;
      const i = (yy * p.width + xx) * 4;
      r += p.data[i];
      g += p.data[i + 1];
      b += p.data[i + 2];
      n += 1;
    }
  }
  const hex = (v: number) => Math.round(v / Math.max(1, n)).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}
