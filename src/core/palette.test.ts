import { extractPalette, mergePalettes, rgbToLab, toHex } from './palette';

const img = (w: number, h: number, f: (x: number, y: number) => [number, number, number, number?]) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b, a = 255] = f(x, y); data.set([r, g, b, a], (y * w + x) * 4); }
  return { width: w, height: h, data };
};

describe('kleurpaletten uit afbeeldingen', () => {
  it('vindt de werkelijke kleuren met hun aandeel', () => {
    const p = img(100, 100, (x) => (x < 70 ? [128, 98, 60] : [40, 70, 50]));
    const pal = extractPalette(p, 4);
    expect(pal[0].hex).toBe('#80623c');
    expect(pal[0].weight).toBeCloseTo(0.7, 1);
    expect(pal.some((c) => c.hex === '#284632')).toBe(true);
  });
  it('slaat een witte achtergrond en doorzichtige pixels over', () => {
    const p = img(50, 50, (x, y) => (x > 10 && x < 40 && y > 10 && y < 40 ? [90, 60, 40] : y < 5 ? [0, 0, 0, 0] : [255, 255, 255]));
    const pal = extractPalette(p, 3, { skipWhite: true });
    expect(pal).toHaveLength(1);
    expect(pal[0].hex).toBe('#5a3c28');
  });
  it('is reproduceerbaar en voegt bijna gelijke kleuren samen', () => {
    const p = img(60, 60, (x, y) => [100 + (x % 3), 120, 80 + (y % 2)]);
    expect(extractPalette(p, 5)).toEqual(extractPalette(p, 5));
    const m = mergePalettes([{ hex: '#646e50', rgb: [100, 110, 80], weight: 0.5 }, { hex: '#656e50', rgb: [101, 110, 80], weight: 0.2 }, { hex: '#ffffff', rgb: [255, 255, 255], weight: 0.3 }]);
    expect(m).toHaveLength(2);
    expect(m[0].weight).toBeCloseTo(0.7, 6);
  });
  it('Lab en HEX', () => {
    expect(rgbToLab(255, 255, 255)[0]).toBeCloseTo(100, 0);
    expect(toHex([255, 0, 16])).toBe('#ff0010');
  });
});
