import type { Pixels } from './textureProcess';

/**
 * Automatische verwerking van een vloerstaal (fase 6B), zonder browser-API's (testbaar):
 * nerfrichting herkennen, rechtzetten, bruikbaar deel uitsnijden, perspectiefvoorstel,
 * naadloos maken en plankvariaties maken. De originele afbeelding blijft altijd bewaard.
 */

export function gray(p: Pixels): Float32Array {
  const g = new Float32Array(p.width * p.height);
  for (let i = 0; i < g.length; i += 1) g[i] = 0.299 * p.data[i * 4] + 0.587 * p.data[i * 4 + 1] + 0.114 * p.data[i * 4 + 2];
  return g;
}

/**
 * Dominante nerfrichting via de structuurtensor. Hoek in graden t.o.v. horizontaal (−90..90),
 * en de samenhang (0..1): hoe duidelijk er één richting is.
 */
export function grainOrientation(p: Pixels, region?: { x0: number; y0: number; x1: number; y1: number }): { angle: number; coherence: number } {
  const g = gray(p);
  const w = p.width;
  const r = region ?? { x0: 0, y0: 0, x1: p.width, y1: p.height };
  let j11 = 0;
  let j22 = 0;
  let j12 = 0;
  for (let y = Math.max(1, r.y0); y < Math.min(p.height - 1, r.y1); y += 1) {
    for (let x = Math.max(1, r.x0); x < Math.min(w - 1, r.x1); x += 1) {
      const gx = g[y * w + x + 1] - g[y * w + x - 1];
      const gy = g[(y + 1) * w + x] - g[(y - 1) * w + x];
      j11 += gx * gx;
      j22 += gy * gy;
      j12 += gx * gy;
    }
  }
  // Richting van de sterkste verandering (dwars op de nerf); de nerf ligt er loodrecht op.
  const gradient = 0.5 * Math.atan2(2 * j12, j11 - j22);
  let grain = ((gradient + Math.PI / 2) * 180) / Math.PI;
  while (grain > 90) grain -= 180;
  while (grain <= -90) grain += 180;
  const coherence = j11 + j22 > 0 ? Math.sqrt((j11 - j22) ** 2 + 4 * j12 * j12) / (j11 + j22) : 0;
  // Beeld-y loopt omlaag; hoek tegen de klok in positief maken.
  return { angle: -grain, coherence };
}

function sample(p: Pixels, x: number, y: number, out: number[]) {
  const fx = Math.min(p.width - 1, Math.max(0, x));
  const fy = Math.min(p.height - 1, Math.max(0, y));
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(p.width - 1, x0 + 1);
  const y1 = Math.min(p.height - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  for (let c = 0; c < 4; c += 1) {
    const a = p.data[(y0 * p.width + x0) * 4 + c];
    const b = p.data[(y0 * p.width + x1) * 4 + c];
    const d = p.data[(y1 * p.width + x0) * 4 + c];
    const e = p.data[(y1 * p.width + x1) * 4 + c];
    out[c] = (a * (1 - tx) + b * tx) * (1 - ty) + (d * (1 - tx) + e * tx) * ty;
  }
}

/** Grootste rechthoek (zelfde verhouding als het origineel) die na draaien geheel binnen het beeld valt. */
export function inscribedSize(w: number, h: number, angle: number): { width: number; height: number } {
  const a = Math.abs(angle);
  const sin = Math.abs(Math.sin(a));
  const cos = Math.abs(Math.cos(a));
  // Klassieke oplossing voor de grootste rechthoek binnen een gedraaide rechthoek.
  const long = Math.max(w, h);
  const short = Math.min(w, h);
  if (short <= 2 * sin * cos * long || Math.abs(sin - cos) < 1e-10) {
    const x = 0.5 * short;
    const wr = w >= h ? x / sin : x / cos;
    const hr = w >= h ? x / cos : x / sin;
    return { width: Math.floor(wr), height: Math.floor(hr) };
  }
  const cos2 = cos * cos - sin * sin;
  return { width: Math.floor((w * cos - h * sin) / cos2), height: Math.floor((h * cos - w * sin) / cos2) };
}

/** Draait het beeld (graden, tegen de klok in) en snijdt bij tot de grootste volledige rechthoek. */
export function rotateCrop(p: Pixels, degrees: number): Pixels {
  if (Math.abs(degrees) < 0.05) return p;
  const a = (degrees * Math.PI) / 180;
  const { width, height } = inscribedSize(p.width, p.height, a);
  const W = Math.max(1, width);
  const H = Math.max(1, height);
  const data = new Uint8ClampedArray(W * H * 4);
  const cx = p.width / 2;
  const cy = p.height / 2;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const px = [0, 0, 0, 0];
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const dx = x - W / 2;
      const dy = y - H / 2;
      // Beeld-y omlaag: draaiing tegen de klok in op het scherm.
      sample(p, cx + dx * c - dy * s, cy + dx * s + dy * c, px);
      data.set(px, (y * W + x) * 4);
    }
  }
  return { width: W, height: H, data };
}

/** Snijdt egale randen weg (achtergrond van een productfoto, witte rand, zwarte balk). */
export function autoCrop(p: Pixels): { x0: number; y0: number; x1: number; y1: number } {
  const g = gray(p);
  const w = p.width;
  const stats = (vals: number[]) => {
    const m = vals.reduce((s, v) => s + v, 0) / vals.length;
    return { mean: m, std: Math.sqrt(vals.reduce((s, v) => s + (v - m) ** 2, 0) / vals.length) };
  };
  const row = (y: number) => stats(Array.from({ length: w }, (_, x) => g[y * w + x]));
  const col = (x: number) => stats(Array.from({ length: p.height }, (_, y) => g[y * w + x]));
  const whole = stats(Array.from(g));
  const flat = (s: { mean: number; std: number }) => s.std < Math.max(3, whole.std * 0.2) || s.mean > 248 || s.mean < 6;
  let y0 = 0;
  let y1 = p.height;
  let x0 = 0;
  let x1 = w;
  while (y0 < y1 - 8 && flat(row(y0))) y0 += 1;
  while (y1 - 1 > y0 + 8 && flat(row(y1 - 1))) y1 -= 1;
  while (x0 < x1 - 8 && flat(col(x0))) x0 += 1;
  while (x1 - 1 > x0 + 8 && flat(col(x1 - 1))) x1 -= 1;
  return { x0, y0, x1, y1 };
}

export function crop(p: Pixels, r: { x0: number; y0: number; x1: number; y1: number }): Pixels {
  const W = Math.max(1, r.x1 - r.x0);
  const H = Math.max(1, r.y1 - r.y0);
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y += 1) data.set(p.data.subarray(((r.y0 + y) * p.width + r.x0) * 4, ((r.y0 + y) * p.width + r.x0 + W) * 4), y * W * 4);
  return { width: W, height: H, data };
}

/**
 * Perspectiefvoorstel: als de nerf boven in het beeld een andere hoek heeft dan onder,
 * is de foto waarschijnlijk schuin genomen. Geeft een vierhoek (0..1) die de randen recht
 * trekt, of null als er geen duidelijke perspectiefvertekening is.
 */
export function perspectiveSuggestion(p: Pixels): { quad: [number, number][]; difference: number } | null {
  const band = Math.floor(p.height / 3);
  const top = grainOrientation(p, { x0: 0, y0: 0, x1: p.width, y1: band });
  const bottom = grainOrientation(p, { x0: 0, y0: p.height - band, x1: p.width, y1: p.height });
  if (top.coherence < 0.25 || bottom.coherence < 0.25) return null;
  const diff = top.angle - bottom.angle;
  if (Math.abs(diff) < 1.5) return null;
  const aspect = p.width / p.height;
  // Rechterhoeken verschuiven zodat boven- en onderrand de nerf volgen.
  let tr = -Math.tan((top.angle * Math.PI) / 180) * aspect;
  let br = 1 - Math.tan((bottom.angle * Math.PI) / 180) * aspect;
  const tl = 0;
  const bl = 1;
  // Binnen het beeld houden.
  const lo = Math.min(tl, tr);
  const hi = Math.max(bl, br);
  const k = 1 / (hi - lo);
  tr = (tr - lo) * k;
  br = (br - lo) * k;
  return { quad: [[0, (tl - lo) * k], [1, tr], [1, br], [0, (bl - lo) * k]], difference: diff };
}

/**
 * Maakt een textuur naadloos herhaalbaar: de randen worden gemengd met een halve verschuiving
 * van het beeld zelf (geen nieuwe inhoud, alleen menging van wat er is).
 */
export function makeSeamless(p: Pixels, edge = 0.18): Pixels {
  const { width: W, height: H } = p;
  const data = new Uint8ClampedArray(p.data.length);
  const ex = Math.max(1, W * edge);
  const ey = Math.max(1, H * edge);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const dx = Math.min(x, W - 1 - x);
      const dy = Math.min(y, H - 1 - y);
      const wx = Math.max(0, 1 - dx / ex);
      const wy = Math.max(0, 1 - dy / ey);
      // Aan de rand volledig de verschoven kopie (die loopt daar naadloos door), in het midden het origineel.
      const m = Math.max(wx, wy);
      const t = m * m * (3 - 2 * m);
      const sx = (x + Math.floor(W / 2)) % W;
      const sy = (y + Math.floor(H / 2)) % H;
      const i = (y * W + x) * 4;
      const j = (sy * W + sx) * 4;
      for (let c = 0; c < 4; c += 1) data[i + c] = p.data[i + c] * (1 - t) + p.data[j + c] * t;
    }
  }
  return { width: W, height: H, data };
}

export function resize(p: Pixels, W: number, H: number): Pixels {
  const data = new Uint8ClampedArray(W * H * 4);
  const px = [0, 0, 0, 0];
  const sx = p.width / W;
  const sy = p.height / H;
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      sample(p, (x + 0.5) * sx - 0.5, (y + 0.5) * sy - 0.5, px);
      data.set(px, (y * W + x) * 4);
    }
  }
  return { width: W, height: H, data };
}

export interface PlankVariantOptions {
  /** Werkelijke plankmaat in meters (lengte langs de nerf). */
  length: number;
  width: number;
  count: number;
  /** Hoeveel meter beslaat de breedte van de afbeelding? Onbekend: één planklengte (voorbeeldschaal). */
  sampleWidth: number | null;
  /** Maximale breedte van een variant in pixels. */
  maxPixels?: number;
}

export interface PlankVariantResult {
  variants: Pixels[];
  /** Gebruikte schaal: pixels per meter in de bron. */
  pixelsPerMeter: number;
  /** Was de schaal een aanname (voorbeeldschaal)? */
  assumedScale: boolean;
  /** Moesten stukken worden samengevoegd omdat de plank langer is dan het staal? */
  stitched: boolean;
}

/**
 * Plankvariaties uit een staal met de nerf horizontaal. Iedere variant is een uitsnede met
 * precies de verhouding van de plank (lengte : breedte), uit een ander deel van het staal en
 * afwisselend gespiegeld; zo staat niet steeds dezelfde nerf naast elkaar. Is de plank langer
 * dan het staal, dan worden twee stukken met een zachte overgang aaneengezet.
 * Dit is een benadering, geen weergave van iedere echte fabrieksplank.
 */
export function plankVariants(p: Pixels, o: PlankVariantOptions): PlankVariantResult {
  const assumed = !o.sampleWidth;
  let ppm = p.width / (o.sampleWidth ?? o.length);
  // De plankbreedte moet in de hoogte passen; anders bestrijkt het staal minder dan aangenomen.
  ppm = Math.min(ppm, p.height / o.width);
  const stripW = Math.max(4, Math.round(o.length * ppm));
  const stripH = Math.max(2, Math.round(o.width * ppm));
  const rows = Math.max(1, Math.floor(p.height / stripH));
  const cols = Math.max(1, Math.floor(p.width / stripW));
  const slots: { x: number; y: number }[] = [];
  for (let r = 0; r < rows; r += 1) for (let c = 0; c < cols; c += 1) slots.push({ x: c * stripW, y: r * stripH });
  const maxPx = o.maxPixels ?? 1024;
  const outW = Math.min(maxPx, stripW);
  const outH = Math.max(2, Math.round((outW * stripH) / stripW));
  const variants: Pixels[] = [];
  const stitched = stripW > p.width;
  for (let i = 0; i < o.count; i += 1) {
    let strip: Pixels;
    if (!stitched) {
      const s = slots[(i * 7) % slots.length];
      // Extra verschuiving als er minder plekken zijn dan varianten.
      const extra = slots.length < o.count ? Math.floor(((i / o.count) * (p.width - stripW)) % Math.max(1, p.width - stripW + 1)) : 0;
      strip = crop(p, { x0: Math.min(p.width - stripW, s.x + extra), y0: s.y, x1: Math.min(p.width - stripW, s.x + extra) + stripW, y1: s.y + stripH });
    } else {
      strip = stitch(p, stripW, stripH, i);
    }
    if (i % 2 === 1) strip = flipX(strip);
    const shade = 1 + (((i * 37) % 7) - 3) * 0.01;
    strip = adjust(strip, shade);
    variants.push(resize(strip, outW, outH));
  }
  return { variants, pixelsPerMeter: ppm, assumedScale: assumed, stitched };
}

function flipX(p: Pixels): Pixels {
  const data = new Uint8ClampedArray(p.data.length);
  for (let y = 0; y < p.height; y += 1) for (let x = 0; x < p.width; x += 1) data.set(p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 4), (y * p.width + (p.width - 1 - x)) * 4);
  return { width: p.width, height: p.height, data };
}

function adjust(p: Pixels, f: number): Pixels {
  if (Math.abs(f - 1) < 1e-6) return p;
  const data = new Uint8ClampedArray(p.data.length);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = p.data[i] * f;
    data[i + 1] = p.data[i + 1] * f;
    data[i + 2] = p.data[i + 2] * f;
    data[i + 3] = p.data[i + 3];
  }
  return { width: p.width, height: p.height, data };
}

/** Plank langer dan het staal: stukken uit verschillende rijen met een zachte overgang. */
function stitch(p: Pixels, W: number, H: number, seed: number): Pixels {
  const data = new Uint8ClampedArray(W * H * 4);
  const rows = Math.max(1, Math.floor(p.height / H));
  const overlap = Math.max(4, Math.floor(p.width * 0.12));
  const step = p.width - overlap;
  let k = 0;
  for (let x0 = 0; x0 < W; x0 += step, k += 1) {
    const row = (seed * 3 + k * 5) % rows;
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < p.width && x0 + x < W; x += 1) {
        const src = ((row * H + y) * p.width + x) * 4;
        const dst = (y * W + x0 + x) * 4;
        const t = x0 > 0 && x < overlap ? x / overlap : 1;
        for (let c = 0; c < 4; c += 1) data[dst + c] = data[dst + c] * (1 - t) + p.data[src + c] * t;
      }
    }
  }
  return { width: W, height: H, data };
}

/** Tegels: uitsnedes met de verhouding van de tegel, uit verschillende delen van het staal. */
export function tileVariants(p: Pixels, o: { width: number; length: number; count: number; maxPixels?: number }): Pixels[] {
  const aspect = o.length / o.width; // breedte (x) : hoogte (y) in beeld
  let w = p.width;
  let h = Math.round(w / aspect);
  if (h > p.height) {
    h = p.height;
    w = Math.round(h * aspect);
  }
  const cols = Math.max(1, Math.floor(p.width / w));
  const rows = Math.max(1, Math.floor(p.height / h));
  const out: Pixels[] = [];
  const maxPx = o.maxPixels ?? 1024;
  const ow = Math.min(maxPx, w);
  const oh = Math.max(2, Math.round((ow * h) / w));
  for (let i = 0; i < Math.min(o.count, cols * rows); i += 1) {
    const c = i % cols;
    const r = Math.floor(i / cols);
    out.push(resize(crop(p, { x0: c * w, y0: r * h, x1: c * w + w, y1: r * h + h }), ow, oh));
  }
  return out;
}

/**
 * Herhaling in een behangafbeelding zoeken: is de afbeelding n keer hetzelfde rapport
 * (verticaal en horizontaal)? Vergelijkt het beeld met zichzelf verschoven over 1/n.
 */
export function detectRepeats(p: Pixels, maxN = 4): { vertical: number; horizontal: number; scores: { v: number[]; h: number[] } } {
  const g = gray(p);
  const W = p.width;
  const H = p.height;
  const corr = (dx: number, dy: number) => {
    let sa = 0;
    let sb = 0;
    let saa = 0;
    let sbb = 0;
    let sab = 0;
    let n = 0;
    for (let y = 0; y + dy < H; y += 2) {
      for (let x = 0; x + dx < W; x += 2) {
        const a = g[y * W + x];
        const b = g[(y + dy) * W + x + dx];
        sa += a;
        sb += b;
        saa += a * a;
        sbb += b * b;
        sab += a * b;
        n += 1;
      }
    }
    if (n < 10) return 0;
    const cov = sab / n - (sa / n) * (sb / n);
    const va = saa / n - (sa / n) ** 2;
    const vb = sbb / n - (sb / n) ** 2;
    return va > 0 && vb > 0 ? cov / Math.sqrt(va * vb) : 0;
  };
  const v: number[] = [];
  const h: number[] = [];
  let vertical = 1;
  let horizontal = 1;
  for (let n = 2; n <= maxN; n += 1) {
    const cv = corr(0, Math.round(H / n));
    const ch = corr(Math.round(W / n), 0);
    v.push(cv);
    h.push(ch);
  }
  // Grootste n met een zeer hoge overeenkomst (een herhaling over 1/n is ook een herhaling over 2/n).
  for (let n = maxN; n >= 2; n -= 1) if (v[n - 2] > 0.9) { vertical = n; break; }
  for (let n = maxN; n >= 2; n -= 1) if (h[n - 2] > 0.9) { horizontal = n; break; }
  return { vertical, horizontal, scores: { v, h } };
}

/** Kenmerken voor het vergelijken van varianten: gemiddelde kleur, contrast en grof helderheidsprofiel langs de lengte. */
function variantFeatures(p: Pixels): number[] {
  const bins = 8;
  const prof = new Array(bins).fill(0);
  const cnt = new Array(bins).fill(0);
  let r = 0;
  let g = 0;
  let b = 0;
  let l2 = 0;
  const n = p.width * p.height;
  for (let y = 0; y < p.height; y += 1)
    for (let x = 0; x < p.width; x += 1) {
      const i = (y * p.width + x) * 4;
      const L = (0.2126 * p.data[i] + 0.7152 * p.data[i + 1] + 0.0722 * p.data[i + 2]) / 255;
      r += p.data[i];
      g += p.data[i + 1];
      b += p.data[i + 2];
      l2 += L * L;
      const k = Math.min(bins - 1, Math.floor((x / p.width) * bins));
      prof[k] += L;
      cnt[k] += 1;
    }
  const m = (r * 0.2126 + g * 0.7152 + b * 0.0722) / (255 * Math.max(1, n));
  const sd = Math.sqrt(Math.max(0, l2 / Math.max(1, n) - m * m));
  return [r / (255 * n), g / (255 * n), b / (255 * n), sd * 2, ...prof.map((v, k) => (v / Math.max(1, cnt[k]) - m) * 1.5)];
}

/**
 * Kiest uit kandidaten de `n` varianten die onderling het meest verschillen (gretig, maximale
 * minimale afstand). Zo komen bijvoorbeeld een plank met een kwast en een rustige plank allebei
 * in de set, in plaats van vier bijna gelijke uitsneden. De eerste kandidaat blijft altijd de eerste.
 */
export function pickDiverse(candidates: Pixels[], n: number): Pixels[] {
  if (candidates.length <= n) return candidates;
  const f = candidates.map(variantFeatures);
  const dist = (a: number[], b: number[]) => Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0));
  const chosen = [0];
  while (chosen.length < n) {
    let best = -1;
    let bestD = -1;
    for (let i = 0; i < candidates.length; i += 1) {
      if (chosen.includes(i)) continue;
      const d = Math.min(...chosen.map((c) => dist(f[i], f[c])));
      if (d > bestD) {
        bestD = d;
        best = i;
      }
    }
    chosen.push(best);
  }
  return chosen.map((i) => candidates[i]);
}
