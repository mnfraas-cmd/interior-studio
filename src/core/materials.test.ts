import { buildFaceGeometry } from '../viewport/geometryBuilders';
import { DEFAULT_WALLPAPER_ASSUMPTIONS, layoutCount, paintLiters, wallpaperRolls } from './calculators';
import { cellAt, hash2, herringboneRatio, patternWarnings } from './patterns';
import { allFaceSurfaces, effectiveFinishes, faceKey, faceSurface } from './surfaces';
import { computeWallGeometries } from './walls';
import { muralSample, stripLayout, wallpaperParams, wallpaperSample, type WallpaperParams } from './wallpaper';
import { createOpening, createWall } from '../model/factory';
import { newLayout, newMaterial } from '../model/validateMaterial';
import type { Material } from '../model/materials';

/** Acceptatietests fase 4: materialen op ware grootte. */

const F = 'floor_1';

function behang(match: 'straight' | 'offset' = 'offset'): Material {
  const m = newMaterial('wallpaper', 'Testbehang');
  m.wallpaper = { kind: 'pattern', rollWidth: 0.53, rollLength: 10.05, patternRepeat: 0.64, horizontalRepeat: 0.53, match, offset: match === 'offset' ? 0.32 : 0, direction: 'vertical' };
  m.texture = { assetId: 'tex', sourceAssetId: 'src', width: 0.53, height: 0.64, edits: { quad: [[0, 0], [1, 0], [1, 1], [0, 1]], rotation: 0, flipX: false, flipY: false, brightness: 0, contrast: 0, saturation: 0, hue: 0 }, pixelWidth: 530, pixelHeight: 640 };
  m.price = 39.95;
  m.priceUnit = 'roll';
  return m;
}

const params = (m: Material, stripStart = 0): WallpaperParams => wallpaperParams(m, { stripStart, offsetU: 0, offsetV: 0 })!;
const close = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) < eps || Math.abs(Math.abs(a - b) - 1) < eps; // modulo 1

describe('behang op ware grootte', () => {
  it('muur van 4 m met rolbreedte 53 cm: 8 banen, de laatste op maat gesneden', () => {
    const strips = stripLayout(4, 0.53, 0);
    expect(strips).toHaveLength(8);
    expect(strips.slice(0, 7).every((s) => s.full)).toBe(true);
    expect(strips[7].x0).toBeCloseTo(3.71, 9);
    expect(strips[7].x1 - strips[7].x0).toBeCloseTo(0.29, 9);
    expect(strips[7].full).toBe(false);
  });

  it('een patroonrapport van 64 cm komt iedere 64 cm terug', () => {
    const p = params(behang('straight'));
    for (const [x, y] of [[0.1, 0.05], [1.37, 0.9], [3.9, 2.31]]) {
      const a = wallpaperSample(x, y, p)!;
      const b = wallpaperSample(x, y + 0.64, p)!;
      const c = wallpaperSample(x, y + 0.32, p)!;
      expect(close(a.v, b.v)).toBe(true);
      expect(a.u).toBeCloseTo(b.u, 9);
      expect(close(a.v, c.v)).toBe(false);
    }
  });

  it('verspringende aanzet van 32 cm geldt per baan, niet als globale verschuiving', () => {
    const p = params(behang('offset'));
    // Zelfde plek in twee opeenvolgende banen: baan k+1 is 32 cm verschoven.
    for (const y of [0.1, 1.2, 2.5]) {
      const a = wallpaperSample(0.2, y, p)!;
      const b = wallpaperSample(0.2 + 0.53, y, p)!;
      expect(b.strip).toBe(a.strip + 1);
      expect(close(b.v, (a.v + 0.32 / 0.64) % 1)).toBe(true);
      // Binnen één baan geen verschuiving: links en rechts in dezelfde baan hebben dezelfde v.
      const c = wallpaperSample(0.5, y, p)!;
      expect(c.strip).toBe(a.strip);
      expect(close(c.v, a.v)).toBe(true);
    }
    // Twee banen verder: 64 cm = één volledig rapport, dus weer gelijk.
    expect(close(wallpaperSample(0.2 + 1.06, 1, p)!.v, wallpaperSample(0.2, 1, p)!.v)).toBe(true);
  });

  it('patroon loopt door rondom een raam en een deur (UV hangt alleen van de wandpositie af)', () => {
    const wall = createWall(F, { x: 0, z: 0 }, { x: 4, z: 0 }, { thickness: 0.1, height: 2.6 });
    const window = createOpening(F, wall.id, 'window', 1.2, { width: 1, height: 1.3, sill: 0.85 });
    const door = createOpening(F, wall.id, 'door', 3, { width: 0.83, height: 2.11, sill: 0 });
    const g = computeWallGeometries([wall], [window, door]).get(wall.id)!;
    const geo = buildFaceGeometry(g, 'left', 2.6);
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i += 1) {
      // u = afstand langs de muur vanaf punt a, v = hoogte: onafhankelijk van de openingen.
      expect(uv.getX(i)).toBeCloseTo(pos.getX(i), 6);
      expect(uv.getY(i)).toBeCloseTo(pos.getY(i), 6);
    }
    // Boven en onder het raam: zelfde baan, dezelfde patroonpositie als zonder raam.
    const p = params(behang('offset'));
    const face = faceSurface(g, 'left');
    expect(face.openings).toHaveLength(2);
    const below = wallpaperSample(1.5, 0.5, p)!;
    const above = wallpaperSample(1.5, 0.5 + 0.64 * 3, p)!;
    expect(close(below.v, above.v)).toBe(true);
    expect(below.strip).toBe(above.strip);
    expect(face.netArea).toBeCloseTo(4 * 2.6 - 1 * 1.3 - 0.83 * 2.11, 6);
  });

  it('een langere muur rekt de textuur niet uit', () => {
    const short = computeWallGeometries([createWall(F, { x: 0, z: 0 }, { x: 3, z: 0 })], []).values().next().value!;
    const long = computeWallGeometries([createWall(F, { x: 0, z: 0 }, { x: 5, z: 0 })], []).values().next().value!;
    const uvSpan = (g: typeof short) => {
      const uv = buildFaceGeometry(g, 'left', 2.6).attributes.uv;
      let min = Infinity;
      let max = -Infinity;
      for (let i = 0; i < uv.count; i += 1) ((min = Math.min(min, uv.getX(i))), (max = Math.max(max, uv.getX(i))));
      return max - min;
    };
    expect(uvSpan(short)).toBeCloseTo(3, 6);
    expect(uvSpan(long)).toBeCloseTo(5, 6);
    // Het punt op 1 m vanaf a houdt dezelfde patroonpositie.
    const p = params(behang());
    expect(wallpaperSample(1, 1, p)).toEqual(wallpaperSample(1, 1, p));
  });

  it('beide zijden van één muur hebben eigen UV’s en een eigen afwerking', () => {
    const wall = createWall(F, { x: 0, z: 0 }, { x: 4, z: 0 });
    wall.faces.left.materialId = 'behang';
    wall.faces.right.materialId = 'verf';
    const g = computeWallGeometries([wall], []).get(wall.id)!;
    const left = faceSurface(g, 'left');
    const right = faceSurface(g, 'right');
    expect(left.finish.materialId).toBe('behang');
    expect(right.finish.materialId).toBe('verf');
    // Rechterzijde gespiegeld: u loopt voor de kijker ook van links naar rechts.
    expect(right.origin).toBeCloseTo(-4, 6);
  });

  it('patroon loopt door rondom een hoek, of begint per wand opnieuw', () => {
    const w1 = createWall(F, { x: 0, z: 0 }, { x: 4, z: 0 });
    const w2 = createWall(F, { x: 4, z: 0 }, { x: 4, z: -3 });
    for (const w of [w1, w2]) w.faces.right.materialId = 'behang';
    const faces = () => allFaceSurfaces(computeWallGeometries([w1, w2], []).values());
    // Binnenzijde van de hoek: rechterzijde van w1 en w2 (de hoek ligt aan die kant).
    const f1 = faces().find((f) => f.wallId === w1.id && f.side === 'right')!;
    const f2 = faces().find((f) => f.wallId === w2.id && f.side === 'right')!;
    const connected = Math.hypot(f1.right.x - f2.left.x, f1.right.z - f2.left.z) < 0.02 || Math.hypot(f2.right.x - f1.left.x, f2.right.z - f1.left.z) < 0.02;
    expect(connected).toBe(true);
    const [first, second] = Math.hypot(f1.right.x - f2.left.x, f1.right.z - f2.left.z) < 0.02 ? [w1, w2] : [w2, w1];
    second.faces.right.continuous = true;
    first.faces.right.stripStart = 0.1;
    const all = faces();
    const fin = effectiveFinishes(all);
    const firstFace = all.find((f) => f.wallId === first.id && f.side === 'right')!;
    expect(fin.get(faceKey(second.id, 'right'))!.stripStart).toBeCloseTo(0.1 - firstFace.length, 9);
    second.faces.right.continuous = false;
    expect(effectiveFinishes(faces()).get(faceKey(second.id, 'right'))!.stripStart).toBe(0);
  });

  it('behangrollencalculator met patroonverlies en baanverdeling', () => {
    const r = wallpaperRolls(behang('offset'), [{ name: 'Wand', width: 4, height: 2.6, stripStart: 0, openings: [] }], DEFAULT_WALLPAPER_ASSUMPTIONS);
    expect(r.missing).toEqual([]);
    expect(r.strips).toHaveLength(8);
    // (2,60 + 0,05 bijsnijden + 0,32 verspringing) naar boven op 64 cm = 3,20 m per baan.
    expect(r.strips[0].cutLength).toBeCloseTo(3.2, 9);
    expect(r.stripsPerRoll).toBe(3);
    expect(r.rolls).toBe(3);
    expect(r.patternWaste).toBeCloseTo(8 * (3.2 - 2.65), 9);
    expect(r.cost).toBeCloseTo(3 * 39.95, 6);
  });

  it('calculator verzint niets bij ontbrekende rolmaten', () => {
    const m = behang();
    m.wallpaper!.rollLength = null;
    expect(wallpaperRolls(m, [{ name: 'W', width: 4, height: 2.6, stripStart: 0, openings: [] }]).missing).toContain('rollengte');
  });

  it('fotobehang staat op een vaste plek, zonder herhaling', () => {
    const spec = { totalWidth: 3, totalHeight: 2.5 };
    expect(muralSample(1.5, 1.25, spec, { muralX: 0, muralY: 0, muralScale: 1 })).toEqual({ u: 0.5, v: 0.5 });
    expect(muralSample(3.2, 1, spec, { muralX: 0, muralY: 0, muralScale: 1 })).toBeNull();
    expect(muralSample(3.2, 1, spec, { muralX: 0, muralY: 0, muralScale: 1.2 })).not.toBeNull();
  });
});

describe('tegels en planken op ware grootte', () => {
  const tegel = (): Material => {
    const m = newMaterial('tile', 'Tegel 20×20');
    m.layout = { ...newLayout('tile'), width: 0.2, length: 0.2, joint: 0.003, pattern: 'straight', seed: 5 };
    return m;
  };

  it('tegels van 20 × 20 cm met een voeg van 3 mm herhalen iedere 20,3 cm', () => {
    const l = tegel().layout!;
    expect(cellAt(0.1, 0.1, l).joint).toBe(false);
    expect(cellAt(0.2015, 0.1, l).joint).toBe(true); // in de voeg
    expect(cellAt(0.1 + 0.203, 0.1, l).id).toEqual([1, 0]);
    expect(cellAt(0.1 + 0.203, 0.1, l).along).toBeCloseTo(0.1, 9);
    expect(cellAt(0.1, 0.1 + 0.203 * 3, l).id).toEqual([0, 3]);
  });

  it('tegelverdeling op de werkelijke vloermaat', () => {
    const m = tegel();
    const room = [{ x: 0, z: 0 }, { x: 2.03, z: 0 }, { x: 2.03, z: 2.03 }, { x: 0, z: 2.03 }];
    const r = layoutCount(m, room, { wastePercent: 0 }, { x: 0, z: 0.0 });
    expect(r.fullUnits + r.cutUnits).toBe(100);
    expect(r.cutUnits).toBe(0);
    // Een halve tegel verschoven: aan twee kanten gesneden tegels.
    const s = layoutCount(m, room, { wastePercent: 10 }, { x: 0.1, z: 0 });
    expect(s.cutUnits).toBeGreaterThan(0);
    expect(s.unitsWithWaste).toBe(Math.ceil((s.fullUnits + s.cutUnits) * 1.1));
  });

  it('vloerplanken hebben exact hun fysieke maat', () => {
    const l = { ...newLayout('plank'), width: 0.19, length: 1.2, joint: 0, pattern: 'straight' as const };
    expect(cellAt(1.1999, 0.05, l).id[0]).toBe(0);
    expect(cellAt(1.2001, 0.05, l).id[0]).toBe(1);
    expect(cellAt(0.5, 0.1899, l).id[1]).toBe(0);
    expect(cellAt(0.5, 0.1901, l).id[1]).toBe(1);
    // Halfsteens: de tweede rij is een halve plank verschoven.
    const half = { ...l, pattern: 'half' as const };
    expect(cellAt(0.59, 0.25, half).id[0]).toBe(0);
    expect(cellAt(0.61, 0.25, half).id[0]).toBe(1);
  });

  it('visgraat dekt de vloer zonder gaten en gebruikt een passende lengte', () => {
    const l = { ...newLayout('plank'), width: 0.1, length: 0.6, joint: 0, pattern: 'herringbone' as const };
    expect(herringboneRatio(l)).toEqual({ n: 6, effectiveLength: 0.6 });
    let gaps = 0;
    for (let x = 0; x < 2; x += 0.013) for (let y = 0; y < 2; y += 0.017) if (cellAt(x, y, l).joint) gaps += 1;
    expect(gaps).toBe(0);
  });

  it('variatie is reproduceerbaar (zelfde vloer bij iedere weergave)', () => {
    expect(hash2(3, 7, 42)).toBe(hash2(3, 7, 42));
    expect(hash2(3, 7, 42)).not.toBe(hash2(4, 7, 42));
    const values = Array.from({ length: 200 }, (_, i) => hash2(i, 1, 9));
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThan(1);
  });
});

describe('blokverband en waarschuwingen (fase 6B)', () => {
  const l = { ...newLayout('plank'), width: 0.1, length: 0.3, joint: 0, pattern: 'basket' as const };
  it('blokken van 3 planken, om en om liggend en staand', () => {
    const a = cellAt(0.05, 0.05, l);
    const b = cellAt(0.35, 0.05, l);
    const c = cellAt(0.35, 0.35, l);
    expect(a.turned).toBe(false);
    expect(b.turned).toBe(true);
    expect(c.turned).toBe(false);
    // Liggende plank: langs x, 3 planken boven elkaar binnen een blok van 30 cm.
    expect(cellAt(0.05, 0.15, l).id).not.toEqual(a.id);
    expect(cellAt(0.25, 0.05, l).id).toEqual(a.id);
    expect(a.along).toBeCloseTo(0.05, 6);
    expect(patternWarnings(l)).toEqual([]);
  });
  it('waarschuwt in plaats van maten stil aan te passen', () => {
    const w = patternWarnings({ ...l, length: 0.32 });
    expect(w[0]).toMatch(/300 mm in plaats van 320 mm/);
    expect(patternWarnings({ ...l, pattern: 'herringbone', length: 0.65 })[0]).toMatch(/Visgraat/);
    expect(patternWarnings({ ...l, pattern: 'random', length: 1.2 })).toEqual([]);
  });
});

describe('verf', () => {
  it('liters uit netto oppervlak, lagen en dekking', () => {
    const m = newMaterial('paint', 'Wit');
    expect(paintLiters(m, 20, { coats: 2, coverage: null, wastePercent: 0 }).missing).toContain('dekking (m² per liter)');
    m.paint!.coverage = 10;
    m.packageSize = 2.5;
    m.price = 20;
    m.priceUnit = 'liter';
    const r = paintLiters(m, 20, { coats: 2, coverage: null, wastePercent: 10 });
    expect(r.liters).toBeCloseTo(4.4, 9);
    expect(r.packages).toBe(2);
    expect(r.cost).toBeCloseTo(88, 9);
  });
});
