import { isSummerTime, sunDirection, sunPosition } from './sun';

describe('zonnestand', () => {
  it('zomertijd volgens de Europese regel', () => {
    expect(isSummerTime(2027, 5, 21)).toBe(true);
    expect(isSummerTime(2027, 0, 15)).toBe(false);
    expect(isSummerTime(2027, 2, 27)).toBe(false); // zaterdag voor de laatste zondag (28 maart 2027)
    expect(isSummerTime(2027, 2, 28)).toBe(true);
  });
  it('De Bilt: hoogste stand op 21 juni ≈ 61,4°, op 21 december ≈ 14,5°', () => {
    // Zonne-middag in De Bilt (5,18° O): ±13:40 in de zomer, ±12:38 in de winter.
    const summer = sunPosition('2027-06-21', '13:40', 52.1, 5.18);
    expect(summer.elevation).toBeGreaterThan(60.5);
    expect(summer.elevation).toBeLessThan(62);
    expect(Math.abs(summer.azimuth - 180)).toBeLessThan(3);
    const winter = sunPosition('2027-12-21', '12:38', 52.1, 5.18);
    expect(winter.elevation).toBeGreaterThan(13.8);
    expect(winter.elevation).toBeLessThan(15.2);
  });
  it('ochtend in het oosten, avond in het westen, nacht onder de horizon', () => {
    expect(sunPosition('2027-06-21', '08:00').azimuth).toBeLessThan(110);
    expect(sunPosition('2027-06-21', '20:00').azimuth).toBeGreaterThan(270);
    expect(sunPosition('2027-01-10', '23:00').elevation).toBeLessThan(0);
  });
  it('richting in de plattegrond volgt de noordpijl', () => {
    const south = { elevation: 0, azimuth: 180 };
    // Noorden boven: zuiden is onder op het scherm (+z).
    const d = sunDirection(south, 0);
    expect(d[2]).toBeCloseTo(1, 6);
    // Noorden rechts (90°): zuiden links (−x).
    const r = sunDirection(south, 90);
    expect(r[0]).toBeCloseTo(-1, 6);
  });
});
