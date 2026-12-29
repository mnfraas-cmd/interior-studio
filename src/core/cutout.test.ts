import { removeBackground } from './cutout';

const img = (w: number, h: number, f: (x: number, y: number) => [number, number, number]) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([...f(x, y), 255], (y * w + x) * 4);
  return { width: w, height: h, data };
};

describe('achtergrond verwijderen (lokaal)', () => {
  it('witte productfoto: achtergrond weg, product blijft, ook wit binnen het product', () => {
    // Bruine bank met een wit kussen in het midden (niet verbonden met de rand).
    const p = img(60, 40, (x, y) => (x > 10 && x < 50 && y > 8 && y < 32 ? (x > 25 && x < 35 && y > 15 && y < 25 ? [252, 252, 250] : [120, 80, 50]) : [250, 250, 248]));
    const r = removeBackground(p);
    expect(r.uniform).toBe(true);
    const a = (x: number, y: number) => r.pixels.data[(y * 60 + x) * 4 + 3];
    expect(a(2, 2)).toBe(0);
    expect(a(20, 20)).toBe(255);
    expect(a(30, 20)).toBe(255);
    expect(r.removed).toBeGreaterThan(0.4);
  });
  it('drukke achtergrond wordt gemeld', () => {
    const p = img(40, 40, (x, y) => [(x * 37) % 255, (y * 91) % 255, ((x + y) * 53) % 255]);
    expect(removeBackground(p).uniform).toBe(false);
  });
});
