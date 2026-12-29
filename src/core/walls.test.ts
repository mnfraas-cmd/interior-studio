import { createOpening, createWall } from '../model/factory';
import { polygonArea } from './polygon';
import { computeWallGeometries, faceInfo, faceRects, solidFootprintPieces } from './walls';
import { buildFaceGeometry } from '../viewport/geometryBuilders';

const wall = (ax: number, az: number, bx: number, bz: number, t = 0.2, id?: string) =>
  createWall('f', { x: ax, z: az }, { x: bx, z: bz }, { thickness: t, height: 2.5, ...(id ? { id } : {}) });

describe('wandgeometrie', () => {
  it('zet een L-hoek in verstek zonder gat of overlap', () => {
    const a = wall(0, 0, 4, 0, 0.2, 'a');
    const b = wall(4, 0, 4, 3, 0.2, 'b');
    const g = computeWallGeometries([a, b]);
    const ga = g.get('a')!;
    const gb = g.get('b')!;
    expect(ga.end.kind).toBe('joined');
    // Buitenhoek op (4,1; -0,1) en binnenhoek op (3,9; 0,1).
    const corners = [ga.end.left, ga.end.right].map((p) => [Math.round(p.x * 1000) / 1000, Math.round(p.z * 1000) / 1000]);
    expect(corners).toContainEqual([3.9, 0.1]);
    expect(corners).toContainEqual([4.1, -0.1]);
    // Beide muren delen exact dezelfde verstekpunten.
    const shared = [gb.start.left, gb.start.right].map((p) => [Math.round(p.x * 1000) / 1000, Math.round(p.z * 1000) / 1000]);
    expect(shared.sort()).toEqual(corners.sort());
    // Oppervlak: 4 × 0,2 + 3 × 0,2 hartlijn, verstek telt precies op.
    expect(polygonArea(ga.footprint) + polygonArea(gb.footprint)).toBeCloseTo(4 * 0.2 + 3 * 0.2, 6);
  });

  it('kapt een T-aansluiting af op het wandvlak', () => {
    const main = wall(0, 0, 6, 0, 0.3, 'main');
    const branch = wall(3, 0, 3, 4, 0.1, 'branch');
    const g = computeWallGeometries([main, branch]).get('branch')!;
    expect(g.start.kind).toBe('tee');
    expect(g.start.left.z).toBeCloseTo(0.15, 6);
    expect(g.start.right.z).toBeCloseTo(0.15, 6);
    expect(g.end.kind).toBe('free');
  });

  it('verbindt een rechte voortzetting haaks, ook bij verschillende diktes', () => {
    const g = computeWallGeometries([wall(0, 0, 2, 0, 0.3, 'p'), wall(2, 0, 5, 0, 0.1, 'q')]);
    expect(g.get('p')!.end.left).toEqual({ x: 2, z: 0.15 });
    expect(g.get('q')!.start.left).toEqual({ x: 2, z: 0.05 });
  });

  it('snijdt openingen uit het bovenaanzicht en het wandvlak', () => {
    const w = wall(0, 0, 5, 0, 0.2, 'w');
    const door = createOpening('f', 'w', 'door', 1.5, { width: 1, height: 2.1, sill: 0 });
    const win = createOpening('f', 'w', 'window', 3.5, { width: 1.2, height: 1.3, sill: 0.85 });
    const g = computeWallGeometries([w], [door, win]).get('w')!;
    expect(solidFootprintPieces(g)).toHaveLength(3);
    const info = faceInfo(g, 'left');
    expect(info.length).toBeCloseTo(5, 6);
    expect(info.grossArea).toBeCloseTo(12.5, 6);
    expect(info.netArea).toBeCloseTo(12.5 - 1 * 2.1 - 1.2 * 1.3, 6);
    // Onder het raam blijft een borstwering staan, boven de deur een latei.
    const rects = faceRects(0, 5, 2.5, g.openings);
    expect(rects.some((r) => r.u0 === 2.9 && r.v0 === 0 && Math.abs(r.v1 - 0.85) < 1e-9)).toBe(true);
    expect(rects.some((r) => r.u0 === 1 && Math.abs(r.v0 - 2.1) < 1e-9)).toBe(true);
  });

  it('geeft wandvlakken UV-coördinaten in meters (schaalvast)', () => {
    const w = wall(0, 0, 3.2, 0, 0.1, 'uv');
    const g = computeWallGeometries([w]).get('uv')!;
    const geo = buildFaceGeometry(g, 'left', 2.5);
    const uv = geo.getAttribute('uv');
    const us = Array.from({ length: uv.count }, (_, i) => uv.getX(i));
    const vs = Array.from({ length: uv.count }, (_, i) => uv.getY(i));
    expect(Math.max(...us) - Math.min(...us)).toBeCloseTo(3.2, 6);
    expect(Math.max(...vs)).toBeCloseTo(2.5, 6);
    // Een patroon van 64 cm past er dus exact 3,2 / 0,64 = 5 keer in.
    expect((Math.max(...us) - Math.min(...us)) / 0.64).toBeCloseTo(5, 6);
  });

  it('wijst de normaal van ieder wandvlak naar buiten', () => {
    const w = wall(0, 0, 4, 0, 0.2, 'n');
    const g = computeWallGeometries([w]).get('n')!;
    const left = buildFaceGeometry(g, 'left', 2.5).getAttribute('normal');
    const right = buildFaceGeometry(g, 'right', 2.5).getAttribute('normal');
    expect(left.getZ(0)).toBeCloseTo(1);
    expect(right.getZ(0)).toBeCloseTo(-1);
  });
});
