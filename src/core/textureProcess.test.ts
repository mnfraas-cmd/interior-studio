import { DEFAULT_EDITS } from '../model/materials';
import { applyHomography, pickColor, processTexture, seamScore, squareToQuad, type Pixels } from './textureProcess';

function image(w: number, h: number, f: (x: number, y: number) => [number, number, number]): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1)
    for (let x = 0; x < w; x += 1) {
      const [r, g, b] = f(x, y);
      data.set([r, g, b, 255], (y * w + x) * 4);
    }
  return { width: w, height: h, data };
}

const px = (p: Pixels, x: number, y: number) => Array.from(p.data.slice((y * p.width + x) * 4, (y * p.width + x) * 4 + 3));

describe('textuureditor', () => {
  it('vierhoek-afbeelding: hoeken van het eenheidsvierkant komen op de hoekpunten', () => {
    const quad: [number, number][] = [[10, 5], [90, 12], [95, 80], [3, 70]];
    const m = squareToQuad(quad);
    const corners: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
    corners.forEach(([u, v], i) => {
      const [x, y] = applyHomography(m, u, v);
      expect(x).toBeCloseTo(quad[i][0], 6);
      expect(y).toBeCloseTo(quad[i][1], 6);
    });
  });

  it('zonder bewerkingen blijft de afbeelding gelijk', () => {
    const src = image(8, 6, (x, y) => [x * 30, y * 40, 100]);
    const out = processTexture(src, structuredClone(DEFAULT_EDITS));
    expect(out.width).toBe(8);
    expect(out.height).toBe(6);
    expect(px(out, 3, 2)).toEqual(px(src, 3, 2));
  });

  it('uitsnede, kwartslag en spiegelen', () => {
    const src = image(10, 10, (x, y) => [x * 20, y * 20, 0]);
    const crop = processTexture(src, { ...structuredClone(DEFAULT_EDITS), quad: [[0.5, 0], [1, 0], [1, 0.5], [0.5, 0.5]] });
    expect([crop.width, crop.height]).toEqual([5, 5]);
    expect(px(crop, 0, 0)).toEqual(px(src, 5, 0));
    const wide = image(4, 2, (x, y) => [x * 50, y * 100, 0]);
    const rot = processTexture(wide, { ...structuredClone(DEFAULT_EDITS), rotation: 1 });
    expect([rot.width, rot.height]).toEqual([2, 4]);
    // Rechtsom draaien: linksboven komt van linksonder.
    expect(px(rot, 0, 0)).toEqual(px(wide, 0, 1));
    const flip = processTexture(wide, { ...structuredClone(DEFAULT_EDITS), flipX: true });
    expect(px(flip, 0, 0)).toEqual(px(wide, 3, 0));
  });

  it('voorzichtige kleurcorrectie en pipet', () => {
    const src = image(4, 4, () => [100, 100, 100]);
    const out = processTexture(src, { ...structuredClone(DEFAULT_EDITS), brightness: 0.1 });
    expect(px(out, 1, 1)[0]).toBe(126); // (100/255 + 0,1) × 255 = 125,5 → afgerond
    expect(pickColor(src, 2, 2)).toBe('#646464');
  });

  it('naadcontrole: een naadloze textuur scoort laag, een harde rand hoog', () => {
    const seamless = image(32, 32, (x) => [128 + 100 * Math.sin((x / 32) * Math.PI * 2), 128, 128]);
    const edge = image(32, 32, (x) => [x * 8, 128, 128]);
    expect(seamScore(seamless).horizontal).toBeLessThan(0.05);
    expect(seamScore(edge).horizontal).toBeGreaterThan(0.25);
  });
});
