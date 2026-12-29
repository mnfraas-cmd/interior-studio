import { fit, suggestLayout } from './boardLayout';

describe('indelingsvoorstellen moodboard', () => {
  const items = [
    { id: 'a', kind: 'image' as const, aspect: 1.5 },
    { id: 'b', kind: 'image' as const, aspect: 0.75 },
    { id: 'c', kind: 'image' as const, aspect: 1 },
    { id: 't', kind: 'text' as const, aspect: 3 },
    { id: 'k1', kind: 'color' as const, aspect: 1 },
    { id: 'k2', kind: 'color' as const, aspect: 1 },
  ];
  for (const style of ['raster', 'collage', 'redactioneel'] as const) {
    it(`${style}: alles binnen het bord, beelden niet vervormd, geen overlap`, () => {
      const r = suggestLayout(items, 1587, 1123, style);
      expect(r.size).toBe(items.length);
      const rects = [...r.entries()];
      for (const [id, q] of rects) {
        expect(q.x).toBeGreaterThanOrEqual(0);
        expect(q.y).toBeGreaterThanOrEqual(0);
        expect(q.x + q.w).toBeLessThanOrEqual(1587 + 1e-6);
        expect(q.y + q.h).toBeLessThanOrEqual(1123 + 1e-6);
        const it = items.find((i) => i.id === id)!;
        if (it.kind === 'image') expect(q.w / q.h).toBeCloseTo(it.aspect, 6);
      }
      for (let i = 0; i < rects.length; i++)
        for (let j = i + 1; j < rects.length; j++) {
          const [, a] = rects[i];
          const [, b] = rects[j];
          const overlap = a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
          expect(overlap).toBe(false);
        }
    });
  }
  it('inpassen behoudt verhouding', () => {
    const f = fit({ x: 0, y: 0, w: 100, h: 100 }, 2);
    expect(f).toEqual({ x: 0, y: 25, w: 100, h: 50 });
  });
});
