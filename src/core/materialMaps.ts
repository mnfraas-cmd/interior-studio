import type { Pixels } from './textureProcess';

/**
 * Material Studio (fase 8.2): lokale beeldbewerking zonder externe dienst.
 *
 * - Lichtcorrectie: haalt een ongelijke belichting (lichtval, vignettering) uit een foto
 *   door elke pixel te delen door een sterk vervaagde versie van de helderheid.
 * - Technische kaarten: hoogte uit de helderheid, normal map met een Sobel-filter,
 *   ruwheid en ambient occlusion afgeleid uit de hoogte. Dit zijn SCHATTINGEN uit één foto
 *   en worden in de interface ook zo gelabeld.
 * Naadloos maken, bijsnijden en plankvarianten staan in floorProcess.ts (fase 6B).
 *
 * Alles werkt op RGBA-pixels en is daarmee testbaar zonder browser.
 */

const lum = (d: Uint8ClampedArray, i: number) => (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;

/** Helderheid per pixel (0..1). */
export function luminance(p: Pixels): Float32Array {
  const out = new Float32Array(p.width * p.height);
  for (let i = 0; i < out.length; i += 1) out[i] = lum(p.data, i * 4);
  return out;
}

/** Snelle kastvervaging (box blur, twee richtingen, herhaald) met omwikkelende randen. */
export function blur(src: Float32Array, w: number, h: number, radius: number, passes = 2): Float32Array {
  let a = Float32Array.from(src);
  let b = new Float32Array(src.length);
  const r = Math.max(1, Math.round(radius));
  const n = 2 * r + 1;
  for (let pass = 0; pass < passes; pass += 1) {
    for (let y = 0; y < h; y += 1) {
      let s = 0;
      for (let k = -r; k <= r; k += 1) s += a[y * w + (((k % w) + w) % w)];
      for (let x = 0; x < w; x += 1) {
        b[y * w + x] = s / n;
        s += a[y * w + ((x + r + 1) % w)] - a[y * w + (((x - r) % w) + w) % w];
      }
    }
    [a, b] = [b, a];
    for (let x = 0; x < w; x += 1) {
      let s = 0;
      for (let k = -r; k <= r; k += 1) s += a[(((k % h) + h) % h) * w + x];
      for (let y = 0; y < h; y += 1) {
        b[y * w + x] = s / n;
        s += a[((y + r + 1) % h) * w + x] - a[((((y - r) % h) + h) % h) * w + x];
      }
    }
    [a, b] = [b, a];
  }
  return a;
}

/**
 * Lichtcorrectie: deelt door de lokale gemiddelde helderheid (straal ≈ 1/6 van de afbeelding)
 * en brengt het geheel terug op de oorspronkelijke gemiddelde helderheid. `strength` 0..1.
 */
export function correctLighting(p: Pixels, strength = 1): Pixels {
  const L = luminance(p);
  const radius = Math.max(4, Math.round(Math.min(p.width, p.height) / 6));
  const low = blur(L, p.width, p.height, radius, 3);
  let mean = 0;
  for (const v of L) mean += v;
  mean /= Math.max(1, L.length);
  const data = new Uint8ClampedArray(p.data.length);
  for (let i = 0; i < L.length; i += 1) {
    const f = 1 + strength * (mean / Math.max(0.02, low[i]) - 1);
    for (let c = 0; c < 3; c += 1) data[i * 4 + c] = p.data[i * 4 + c] * f;
    data[i * 4 + 3] = p.data[i * 4 + 3];
  }
  return { width: p.width, height: p.height, data };
}

/** Hoogtekaart: helderheid zonder grove helderheidsverschillen (hoogdoorlaat), genormaliseerd naar 0..1. */
export function heightMap(p: Pixels, detail = 0.08): Float32Array {
  const L = luminance(p);
  const low = blur(L, p.width, p.height, Math.max(2, Math.min(p.width, p.height) * detail), 2);
  const hp = new Float32Array(L.length);
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < L.length; i += 1) {
    hp[i] = L[i] - low[i];
    lo = Math.min(lo, hp[i]);
    hi = Math.max(hi, hp[i]);
  }
  const span = hi - lo || 1;
  for (let i = 0; i < hp.length; i += 1) hp[i] = (hp[i] - lo) / span;
  return hp;
}

/** Normal map (OpenGL-conventie, groen omhoog) uit een hoogtekaart met een omwikkelend Sobel-filter. */
export function normalFromHeight(hgt: Float32Array, w: number, h: number, strength = 2): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  const at = (x: number, y: number) => hgt[(((y % h) + h) % h) * w + (((x % w) + w) % w)];
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const dx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
      const dy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
      let nx = -dx * strength;
      let ny = dy * strength;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const i = (y * w + x) * 4;
      data[i] = (nx * 0.5 + 0.5) * 255;
      data[i + 1] = (ny * 0.5 + 0.5) * 255;
      data[i + 2] = (nz * 0.5 + 0.5) * 255;
      data[i + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

/**
 * Ruwheidskaart als FACTOR op de ruwheid van het materiaal (three.js vermenigvuldigt de kaart met
 * material.roughness). Diepere (donkere) delen houden de volle ruwheid (1,0), hogere delen worden
 * iets gladder: waarden tussen 1 - 2·spread en 1. Zo blijft de glans van het materiaal gelijk en
 * varieert hij alleen over het oppervlak.
 */
export function roughnessFromHeight(hgt: Float32Array, w: number, h: number, spread = 0.1): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < hgt.length; i += 1) {
    const r = Math.min(1, Math.max(0, 1 - 2 * spread * hgt[i]));
    const v = r * 255;
    data[i * 4] = v;
    data[i * 4 + 1] = v;
    data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  return { width: w, height: h, data };
}

/** Ambient occlusion: holtes (lager dan hun omgeving) worden donkerder. */
export function aoFromHeight(hgt: Float32Array, w: number, h: number, strength = 1.5): Pixels {
  const around = blur(hgt, w, h, Math.max(2, Math.min(w, h) / 40), 2);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < hgt.length; i += 1) {
    const cavity = Math.max(0, around[i] - hgt[i]);
    const v = Math.max(0, 1 - cavity * strength * 2) * 255;
    data[i * 4] = v;
    data[i * 4 + 1] = v;
    data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  return { width: w, height: h, data };
}

export function grayPixels(values: Float32Array, w: number, h: number): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < values.length; i += 1) {
    const v = Math.min(1, Math.max(0, values[i])) * 255;
    data[i * 4] = v;
    data[i * 4 + 1] = v;
    data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  return { width: w, height: h, data };
}

/** Gemiddelde kleur van een afbeelding (#rrggbb). */
export function averageColor(p: Pixels): string {
  let r = 0;
  let g = 0;
  let b = 0;
  const n = p.width * p.height;
  for (let i = 0; i < n; i += 1) {
    r += p.data[i * 4];
    g += p.data[i * 4 + 1];
    b += p.data[i * 4 + 2];
  }
  const hex = (v: number) => Math.round(v / Math.max(1, n)).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

/** Spreiding van de helderheid; een egale (lege of overbelichte) foto is onbruikbaar als textuur. */
export function detailScore(p: Pixels): number {
  const L = luminance(p);
  let m = 0;
  for (const v of L) m += v;
  m /= Math.max(1, L.length);
  let s = 0;
  for (const v of L) s += (v - m) ** 2;
  return Math.sqrt(s / Math.max(1, L.length));
}
