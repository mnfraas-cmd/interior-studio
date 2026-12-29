import { createWall } from '../model/factory';
import { clearances, convexOverlap, footprintCorners, footprintOf, frontDirection, snapToWall } from './furniture';
import { computeWallGeometries } from './walls';

// Ruimte van 4 × 3 m (hartlijnen), muren 10 cm dik: binnenkant van x = 0,05 tot 3,95 en z = 0,05 tot 2,95.
const walls = [
  createWall('f', { x: 0, z: 0 }, { x: 4, z: 0 }, { id: 'n' }),
  createWall('f', { x: 4, z: 0 }, { x: 4, z: 3 }, { id: 'o' }),
  createWall('f', { x: 4, z: 3 }, { x: 0, z: 3 }, { id: 'z' }),
  createWall('f', { x: 0, z: 3 }, { x: 0, z: 0 }, { id: 'w' }),
];
const geo = [...computeWallGeometries(walls).values()];

describe('producten plaatsen', () => {
  it('zet een bank strak tegen de muur met de voorkant de kamer in', () => {
    const snap = snapToWall({ x: 2, z: 0.6 }, 0, 2.2, 0.95, geo)!;
    expect(snap.wallId).toBe('n');
    expect(snap.position.z).toBeCloseTo(0.05 + 0.95 / 2, 6);
    const front = frontDirection(snap.rotation);
    expect(front.z).toBeCloseTo(1, 6);
    // Bank staat nu precies tegen de binnenkant van de noordmuur.
    const corners = footprintCorners(footprintOf({ position: snap.position, rotation: snap.rotation, width: 2.2, depth: 0.95 }));
    expect(Math.min(...corners.map((c) => c.z))).toBeCloseTo(0.05, 6);
  });

  it('snapt tegen een zijmuur en draait mee', () => {
    const snap = snapToWall({ x: 3.6, z: 1.5 }, 0, 1.8, 0.45, geo)!;
    expect(snap.wallId).toBe('o');
    const front = frontDirection(snap.rotation);
    expect(front.x).toBeCloseTo(-1, 6);
    expect(snap.position.x).toBeCloseTo(3.95 - 0.45 / 2, 6);
  });

  it('snapt niet als het product ver van een muur staat', () => {
    expect(snapToWall({ x: 2, z: 1.5 }, 0, 1, 0.5, geo)).toBeNull();
  });

  it('herkent overlap tussen meubels en met muren', () => {
    const a = footprintCorners(footprintOf({ position: { x: 1, z: 1 }, rotation: 0, width: 1, depth: 1 }));
    const b = footprintCorners(footprintOf({ position: { x: 1.9, z: 1 }, rotation: Math.PI / 4, width: 1, depth: 1 }));
    const c = footprintCorners(footprintOf({ position: { x: 2.5, z: 1 }, rotation: 0, width: 1, depth: 1 }));
    expect(convexOverlap(a, b)).toBe(true);
    expect(convexOverlap(a, c)).toBe(false);
    // Precies tegen elkaar aan is geen overlap.
    const d = footprintCorners(footprintOf({ position: { x: 2, z: 1 }, rotation: 0, width: 1, depth: 1 }));
    expect(convexOverlap(a, d)).toBe(false);
    const wallPoly = geo.find((g) => g.wall.id === 'n')!.footprint;
    expect(convexOverlap(footprintCorners(footprintOf({ position: { x: 2, z: 0.3 }, rotation: 0, width: 1, depth: 0.6 })), wallPoly)).toBe(true);
  });

  it('meet de vrije ruimte tot muren en meubels', () => {
    const table = { position: { x: 2, z: 1.5 }, rotation: 0, width: 1.6, depth: 0.9 };
    const sofa = footprintCorners(footprintOf({ position: { x: 2, z: 2.5 }, rotation: 0, width: 2, depth: 0.8 }));
    const c = clearances(table, geo.map((g) => g.footprint), [sofa]);
    const by = Object.fromEntries(c.map((x) => [x.direction, x]));
    expect(by.achter.distance).toBeCloseTo(1.5 - 0.45 - 0.05, 6);
    expect(by.achter.target).toBe('muur');
    expect(by.voor.distance).toBeCloseTo(2.1 - 1.95, 6);
    expect(by.voor.target).toBe('meubel');
    expect(by.links.distance).toBeCloseTo(2 - 0.8 - 0.05, 6);
  });

  it('meldt 0 cm als een product strak tegen de muur staat', () => {
    const snap = snapToWall({ x: 2, z: 0.6 }, 0, 2.2, 0.95, geo)!;
    const c = clearances({ position: snap.position, rotation: snap.rotation, width: 2.2, depth: 0.95 }, geo.map((g) => g.footprint), []);
    expect(c.find((x) => x.direction === 'achter')!.distance).toBeCloseTo(0, 6);
  });
});
