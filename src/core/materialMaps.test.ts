import { describe, expect, it } from 'vitest';
import type { Pixels } from './textureProcess';
import { aoFromHeight, blur, correctLighting, detailScore, heightMap, luminance, normalFromHeight, roughnessFromHeight } from './materialMaps';

function make(w: number, h: number, f: (x: number, y: number) => [number, number, number]): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1)
    for (let x = 0; x < w; x += 1) {
      const [r, g, b] = f(x, y);
      data.set([r, g, b, 255], (y * w + x) * 4);
    }
  return { width: w, height: h, data };
}

describe('Material Studio: lokale beeldbewerking', () => {
  it('blur behoudt het gemiddelde', () => {
    const src = Float32Array.from({ length: 64 }, (_, i) => (i % 7) / 7);
    const out = blur(src, 8, 8, 2);
    const avg = (a: Float32Array) => a.reduce((s, v) => s + v, 0) / a.length;
    expect(avg(out)).toBeCloseTo(avg(src), 5);
  });

  it('lichtcorrectie haalt een helderheidsverloop weg zonder het detail te verliezen', () => {
    // Links donker, rechts licht, met een fijn ruitpatroon.
    const p = make(120, 60, (x, y) => {
      const v = 60 + x * 1.4 + ((x + y) % 2 ? 12 : -12);
      return [v, v, v];
    });
    const q = correctLighting(p, 1);
    const L = luminance(q);
    const colMean = (x: number) => {
      let s = 0;
      for (let y = 0; y < 60; y += 1) s += L[y * 120 + x];
      return s / 60;
    };
    const before = luminance(p);
    const colBefore = (x: number) => {
      let s = 0;
      for (let y = 0; y < 60; y += 1) s += before[y * 120 + x];
      return s / 60;
    };
    expect(Math.abs(colMean(100) - colMean(20))).toBeLessThan(Math.abs(colBefore(100) - colBefore(20)) / 3);
    expect(detailScore(q)).toBeGreaterThan(0.02);
  });

  it('normal map is vlak voor een vlakke textuur en volgt een helling', () => {
    const flat = normalFromHeight(new Float32Array(16).fill(0.5), 4, 4);
    expect(Array.from(flat.data.slice(0, 3))).toEqual([128, 128, 255]);
    // Hoogte stijgt naar rechts: normaal kantelt naar links (rood < 128).
    const ramp = Float32Array.from({ length: 64 }, (_, i) => Math.sin(((i % 8) / 8) * Math.PI * 2));
    const n = normalFromHeight(ramp, 8, 8);
    const i = (3 * 8 + 1) * 4; // x=1: stijgend deel
    expect(n.data[i]).toBeLessThan(128);
  });

  it('ruwheid en AO blijven binnen bereik; hoogte is genormaliseerd', () => {
    const p = make(32, 32, (x, y) => [(x * 8) % 255, (y * 8) % 255, 128]);
    const h = heightMap(p);
    expect(Math.min(...h)).toBeCloseTo(0, 5);
    expect(Math.max(...h)).toBeCloseTo(1, 5);
    // Factor op de materiaalruwheid: tussen 0,8 en 1,0, zodat de glans niet verandert.
    const r = roughnessFromHeight(h, 32, 32, 0.1);
    const vals = Array.from({ length: 32 * 32 }, (_, k) => r.data[k * 4] / 255);
    expect(Math.min(...vals)).toBeGreaterThanOrEqual(0.79);
    expect(Math.max(...vals)).toBeCloseTo(1, 2);
    const ao = aoFromHeight(h, 32, 32);
    expect(ao.data.every((v) => v >= 0 && v <= 255)).toBe(true);
  });
});

import { parseMaterialRecognition } from '../integrations/materialAi';
describe('AI-materiaalherkenning: strenge validatie', () => {
  it('neemt geen maat zonder bron over en negeert onbekende categorieën', () => {
    const r = parseMaterialRecognition({ category: 'velvet', color_hex: '#6B4A35', gloss: 'mat', readable_width_cm: 30, evidence: {}, problems: ['schaduw'], usable_as_texture: true }, 'test');
    expect(r.category).toBe('velvet');
    expect(r.color).toBe('#6b4a35');
    expect(r.readableWidth).toBeUndefined();
    expect(r.dropped.length).toBe(1);
    const r2 = parseMaterialRecognition({ category: 'kaas', readable_width_cm: 25, evidence: { readable_width_cm: 'etiket: 25 cm' }, problems: [] }, 'test');
    expect(r2.category).toBeUndefined();
    expect(r2.readableWidth).toEqual({ value: 0.25, evidence: 'etiket: 25 cm' });
  });
});
