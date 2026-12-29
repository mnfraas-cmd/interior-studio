import { autoCrop, detectRepeats, grainOrientation, inscribedSize, makeSeamless, perspectiveSuggestion, pickDiverse, plankVariants, rotateCrop, tileVariants } from './floorProcess';
import type { Pixels } from './textureProcess';

function img(w: number, h: number, f: (x: number, y: number) => number | [number, number, number]): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = f(x, y);
      const [r, g, b] = typeof v === 'number' ? [v, v, v] : v;
      data.set([r, g, b, 255], (y * w + x) * 4);
    }
  return { width: w, height: h, data };
}

/** Houtnerf: strepen langs een hoek (graden, tegen de klok in). */
const wood = (w: number, h: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  return img(w, h, (x, y) => {
    const t = -x * Math.sin(a) - y * Math.cos(a);
    return [150 + 40 * Math.sin(t * 0.7) + 10 * Math.sin(t * 0.13), 110 + 30 * Math.sin(t * 0.7), 70];
  });
};

describe('vloerstaal automatisch verwerken', () => {
  it('herkent de nerfrichting (horizontaal, verticaal, schuin)', () => {
    expect(Math.abs(grainOrientation(wood(120, 90, 0)).angle)).toBeLessThan(2);
    const v = grainOrientation(wood(120, 90, 90)).angle;
    expect(Math.min(Math.abs(v - 90), Math.abs(v + 90))).toBeLessThan(2);
    expect(Math.abs(grainOrientation(wood(160, 120, 20)).angle - 20)).toBeLessThan(1.5);
    expect(grainOrientation(wood(120, 90, 0)).coherence).toBeGreaterThan(0.8);
  });

  it('zet de nerf horizontaal en houdt alleen volledige beeldinhoud over', () => {
    const p = wood(200, 150, 15);
    const r = rotateCrop(p, -15);
    expect(Math.abs(grainOrientation(r).angle)).toBeLessThan(2);
    const s = inscribedSize(200, 150, (15 * Math.PI) / 180);
    expect(r.width).toBe(s.width);
    expect(r.width).toBeLessThan(200);
  });

  it('snijdt een witte achtergrond weg', () => {
    const p = img(100, 80, (x, y) => (x >= 20 && x < 90 && y >= 10 && y < 60 ? [120 + ((x * 7) % 30), 90, 60] : 255));
    const c = autoCrop(p);
    expect(c.x0).toBeGreaterThanOrEqual(18);
    expect(c.x0).toBeLessThanOrEqual(21);
    expect(c.x1).toBeGreaterThanOrEqual(89);
    expect(c.y0).toBeGreaterThanOrEqual(9);
    expect(c.y1).toBeLessThanOrEqual(61);
  });

  it('stelt perspectiefcorrectie voor bij convergerende nerf, niet bij een rechte foto', () => {
    expect(perspectiveSuggestion(wood(160, 120, 0))).toBeNull();
    const conv = img(200, 150, (x, y) => {
      const ang = ((y / 150) * 8 - 4) * (Math.PI / 180);
      const t = y - (x - 100) * Math.tan(ang);
      return [140 + 50 * Math.sin(t * 0.8), 100, 60];
    });
    const s = perspectiveSuggestion(conv);
    expect(s).not.toBeNull();
    expect(Math.abs(s!.difference)).toBeGreaterThan(1.5);
  });

  it('plankvariaties hebben exact de plankverhouding en zijn niet identiek', () => {
    const p = wood(1200, 600, 0);
    const r = plankVariants(p, { length: 1.22, width: 0.18, count: 4, sampleWidth: null });
    expect(r.assumedScale).toBe(true);
    expect(r.variants).toHaveLength(4);
    for (const v of r.variants) expect(v.width / v.height).toBeCloseTo(1.22 / 0.18, 1);
    const sig = (v: Pixels) => Array.from(v.data.slice(0, 400)).join(',');
    expect(new Set(r.variants.map(sig)).size).toBe(4);
  });

  it('plank langer dan het staal: aaneengezet, nog steeds de juiste verhouding', () => {
    const p = wood(300, 300, 0);
    const r = plankVariants(p, { length: 2.2, width: 0.2, count: 2, sampleWidth: 0.5 });
    expect(r.stitched).toBe(true);
    expect(r.variants[0].width / r.variants[0].height).toBeCloseTo(11, 0);
  });

  it('tegelvariaties hebben de tegelverhouding', () => {
    const v = tileVariants(img(600, 400, (x) => (x % 50 < 2 ? 200 : 120)), { width: 0.3, length: 0.6, count: 4 });
    expect(v.length).toBeGreaterThan(0);
    expect(v[0].width / v[0].height).toBeCloseTo(2, 1);
  });

  it('naadloos maken: linker- en rechterrand sluiten aan', () => {
    const p = img(64, 64, (x) => x * 4);
    const s = makeSeamless(p);
    const at = (q: Pixels, x: number, y: number) => q.data[(y * q.width + x) * 4];
    expect(Math.abs(at(p, 0, 32) - at(p, 63, 32))).toBeGreaterThan(200);
    expect(Math.abs(at(s, 0, 32) - at(s, 63, 32))).toBeLessThan(40);
  });

  it('herkent hoeveel rapporten een behangafbeelding bevat', () => {
    const motif = (x: number, y: number) => 128 + 50 * Math.sin((x / 50) * Math.PI * 2) * Math.cos((y / 160) * Math.PI * 2) + 30 * Math.sin(y * 0.37 + x * 0.11) + ((x * 13 + y * 7) % 11);
    const two = img(100, 320, (x, y) => motif(x % 100, y % 160) as number);
    const r = detectRepeats(two);
    expect(r.vertical).toBe(2);
    const one = img(100, 160, (x, y) => motif(x, y) + (y > 80 ? 30 : 0));
    expect(detectRepeats(one).vertical).toBe(1);
  });
});

describe('pickDiverse (fase 8: betere plankvariatie)', () => {
  const solid = (v: number): import('./textureProcess').Pixels => ({ width: 4, height: 2, data: new Uint8ClampedArray(32).map((_, i) => (i % 4 === 3 ? 255 : v)) });
  it('kiest de meest verschillende varianten en houdt de eerste', () => {
    const c = [solid(100), solid(101), solid(102), solid(200), solid(30), solid(103)];
    const out = pickDiverse(c, 3);
    expect(out[0]).toBe(c[0]);
    expect(out).toContain(c[3]);
    expect(out).toContain(c[4]);
  });
  it('geeft alles terug als er niet meer kandidaten zijn dan gevraagd', () => {
    const c = [solid(1), solid(2)];
    expect(pickDiverse(c, 4)).toBe(c);
  });
});
