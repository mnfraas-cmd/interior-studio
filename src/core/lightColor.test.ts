import { kelvinToHex, kelvinToRgb } from './lightColor';
describe('kleurtemperatuur', () => {
  it('warm licht is rood-oranje, daglicht bijna wit, koel licht blauwig', () => {
    const [r, g, b] = kelvinToRgb(2700);
    expect(r).toBe(1);
    expect(g).toBeLessThan(0.6);
    expect(b).toBeLessThan(g);
    const d = kelvinToRgb(6500);
    expect(Math.min(...d)).toBeGreaterThan(0.85);
    const k = kelvinToRgb(10000);
    expect(k[2]).toBe(1);
    expect(kelvinToHex(2200)).toMatch(/^#ff/);
  });
});
