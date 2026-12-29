import type { Pixels } from './textureProcess';

/**
 * Kleurpaletten uit echte afbeeldingen (fase 7): k-means in de Lab-kleurruimte met een vaste,
 * reproduceerbare start (verste-punt-initialisatie). Geeft kleuren met hun aandeel.
 * De HEX- en RGB-waarden zijn gemeten uit de afbeelding, geen fabrikantcode.
 */

export interface PaletteColor {
  hex: string;
  rgb: [number, number, number];
  /** Aandeel van de afbeelding (0..1). */
  weight: number;
}

const lin = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

export function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  const R = lin(r);
  const G = lin(g);
  const B = lin(b);
  const x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export const toHex = (rgb: [number, number, number]) => '#' + rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Pixels die niet meetellen: (bijna) doorzichtig, of de witte achtergrond van een productfoto. */
function usable(p: Pixels, i: number, skipWhite: boolean): boolean {
  if (p.data[i + 3] < 128) return false;
  if (skipWhite && p.data[i] > 245 && p.data[i + 1] > 245 && p.data[i + 2] > 245) return false;
  return true;
}

export function extractPalette(p: Pixels, k = 5, options: { skipWhite?: boolean; maxSamples?: number } = {}): PaletteColor[] {
  const skipWhite = options.skipWhite ?? false;
  const total = p.width * p.height;
  const step = Math.max(1, Math.floor(total / (options.maxSamples ?? 6000)));
  const samples: { lab: [number, number, number]; rgb: [number, number, number] }[] = [];
  for (let n = 0; n < total; n += step) {
    const i = n * 4;
    if (!usable(p, i, skipWhite)) continue;
    const rgb: [number, number, number] = [p.data[i], p.data[i + 1], p.data[i + 2]];
    samples.push({ lab: rgbToLab(...rgb), rgb });
  }
  if (!samples.length) return [];
  const d2 = (a: number[], b: number[]) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  // Start: het gemiddelde, daarna steeds het verste monster.
  const mean = [0, 0, 0];
  for (const s of samples) for (let c = 0; c < 3; c += 1) mean[c] += s.lab[c] / samples.length;
  const centers: number[][] = [];
  let far = samples.reduce((best, s) => (d2(s.lab, mean) < d2(best.lab, mean) ? s : best), samples[0]);
  centers.push([...far.lab]);
  while (centers.length < Math.min(k, samples.length)) {
    far = samples.reduce((best, s) => (Math.min(...centers.map((c) => d2(s.lab, c))) > Math.min(...centers.map((c) => d2(best.lab, c))) ? s : best), samples[0]);
    if (Math.min(...centers.map((c) => d2(far.lab, c))) < 4) break;
    centers.push([...far.lab]);
  }
  const assign = new Int32Array(samples.length);
  for (let iter = 0; iter < 12; iter += 1) {
    for (let i = 0; i < samples.length; i += 1) {
      let best = 0;
      let bd = Infinity;
      for (let c = 0; c < centers.length; c += 1) {
        const d = d2(samples[i].lab, centers[c]);
        if (d < bd) {
          bd = d;
          best = c;
        }
      }
      assign[i] = best;
    }
    const sums = centers.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < samples.length; i += 1) {
      const s = sums[assign[i]];
      s[0] += samples[i].lab[0];
      s[1] += samples[i].lab[1];
      s[2] += samples[i].lab[2];
      s[3] += 1;
    }
    sums.forEach((s, c) => {
      if (s[3]) centers[c] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]];
    });
  }
  const out: PaletteColor[] = centers.map((_, c) => {
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let i = 0; i < samples.length; i += 1)
      if (assign[i] === c) {
        r += samples[i].rgb[0];
        g += samples[i].rgb[1];
        b += samples[i].rgb[2];
        n += 1;
      }
    const rgb: [number, number, number] = n ? [Math.round(r / n), Math.round(g / n), Math.round(b / n)] : [0, 0, 0];
    return { hex: toHex(rgb), rgb, weight: n / samples.length };
  });
  return out.filter((c) => c.weight > 0).sort((a, b) => b.weight - a.weight);
}

/** Voegt kleuren uit meerdere bronnen samen tot één palet zonder bijna-dubbele kleuren. */
export function mergePalettes(colors: PaletteColor[], max = 8, minDistance = 12): PaletteColor[] {
  const out: PaletteColor[] = [];
  for (const c of [...colors].sort((a, b) => b.weight - a.weight)) {
    const lab = rgbToLab(...c.rgb);
    const near = out.find((o) => Math.sqrt(((l) => (l[0] - lab[0]) ** 2 + (l[1] - lab[1]) ** 2 + (l[2] - lab[2]) ** 2)(rgbToLab(...o.rgb))) < minDistance);
    if (near) near.weight += c.weight;
    else out.push({ ...c });
    if (out.length >= max * 2) break;
  }
  return out.sort((a, b) => b.weight - a.weight).slice(0, max);
}
