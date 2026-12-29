import { createWall } from '../model/factory';
import type { Underlay } from '../model/types';
import { moveJoinedPoint, setWallLength } from '../model/edit';
import { createProject } from '../model/factory';
import { snapPoint } from './snap';
import { calibrateUnderlay, pixelToWorld, worldToPixel } from './underlay';
import { computeWallGeometries } from './walls';
import { distance } from './vec';

const geometries = () => [...computeWallGeometries([createWall('f', { x: 0, z: 0 }, { x: 4, z: 0 }, { id: 'w', thickness: 0.2 })]).values()];
const ctx = { enabled: true, gridSize: 0.1, tolerance: 0.1, walls: geometries(), points: [] };

describe('snapping', () => {
  it('geeft eindpunten voorrang', () => {
    expect(snapPoint({ x: 3.95, z: 0.04 }, ctx)).toMatchObject({ kind: 'endpoint', point: { x: 4, z: 0 } });
  });
  it('snapt op hoeken van de wandcontour', () => {
    // Vrij uiteinde: de hoeken liggen op (4; ±0,1).
    expect(snapPoint({ x: 4.03, z: 0.14 }, ctx)).toMatchObject({ kind: 'corner', point: { x: 4, z: 0.1 } });
  });
  it('snapt op de hartlijn van een muur', () => {
    expect(snapPoint({ x: 2.03, z: 0.07 }, ctx)).toMatchObject({ kind: 'wall', point: { x: 2.03, z: 0 } });
  });
  it('snapt op hoeken van 15° met een lengte op het raster', () => {
    const r = snapPoint({ x: 1.99, z: 2.03 }, { ...ctx, walls: [], from: { x: 0, z: 0 } });
    expect(r.kind).toBe('angle');
    expect(Math.atan2(r.point.z, r.point.x)).toBeCloseTo(Math.PI / 4, 6);
  });
  it('valt terug op het raster en doet niets als snapping uit staat', () => {
    expect(snapPoint({ x: 7.04, z: 7.06 }, ctx)).toMatchObject({ kind: 'grid', point: { x: 7, z: 7.1 } });
    expect(snapPoint({ x: 7.04, z: 7.06 }, { ...ctx, enabled: false }).kind).toBe('free');
  });
});

describe('onderlegger', () => {
  const base: Underlay = {
    id: 'u', floorId: 'f', name: 'p', assetId: 'a', sourceKind: 'image', pixelWidth: 2000, pixelHeight: 1000,
    position: { x: 0, z: 0 }, rotation: 0.3, metersPerPixel: 0.005, opacity: 1, locked: false, visible: true, calibrated: false,
  };

  it('rekent pixels en wereldcoördinaten heen en terug om', () => {
    const p = pixelToWorld(base, { x: 123, z: 456 });
    const back = worldToPixel(base, p);
    expect(back.x).toBeCloseTo(123, 6);
    expect(back.z).toBeCloseTo(456, 6);
  });

  it('kalibreert met twee punten: de gemeten afstand wordt de echte afstand', () => {
    // Op de tekening liggen twee punten 1200 pixels uit elkaar; dat is in werkelijkheid 6,615 m.
    const p1 = pixelToWorld(base, { x: 300, z: 500 });
    const p2 = pixelToWorld(base, { x: 1500, z: 500 });
    const patch = calibrateUnderlay(base, p1, p2, 6.615);
    const after = { ...base, ...patch };
    expect(distance(pixelToWorld(after, { x: 300, z: 500 }), pixelToWorld(after, { x: 1500, z: 500 }))).toBeCloseTo(6.615, 9);
    // Het eerste punt blijft op zijn plek.
    const q1 = pixelToWorld(after, { x: 300, z: 500 });
    expect(q1.x).toBeCloseTo(p1.x, 9);
    expect(q1.z).toBeCloseTo(p1.z, 9);
    expect(after.calibrated).toBe(true);
  });
});

describe('muren bewerken met behoud van aansluitingen', () => {
  it('verplaatst een gedeeld hoekpunt voor alle aangesloten muren', () => {
    const project = createProject();
    const f = project.floors[0].id;
    project.elements.push(
      createWall(f, { x: 0, z: 0 }, { x: 4, z: 0 }, { id: 'a' }),
      createWall(f, { x: 4, z: 0 }, { x: 4, z: 3 }, { id: 'b' }),
    );
    const draft = structuredClone(project);
    moveJoinedPoint(draft, project, f, { x: 4, z: 0 }, { x: 5, z: -1 });
    expect(draft.elements.find((e) => e.id === 'a')).toMatchObject({ b: { x: 5, z: -1 } });
    expect(draft.elements.find((e) => e.id === 'b')).toMatchObject({ a: { x: 5, z: -1 } });
  });

  it('zet een exacte lengte en laat de aangesloten muur meerekken', () => {
    const project = createProject();
    const f = project.floors[0].id;
    project.elements.push(createWall(f, { x: 0, z: 0 }, { x: 4, z: 0 }, { id: 'a' }), createWall(f, { x: 4, z: 0 }, { x: 4, z: 3 }, { id: 'b' }));
    const draft = structuredClone(project);
    setWallLength(draft, project, 'a', 3.615);
    expect(draft.elements.find((e) => e.id === 'a')).toMatchObject({ b: { x: 3.615, z: 0 } });
    expect(draft.elements.find((e) => e.id === 'b')).toMatchObject({ a: { x: 3.615, z: 0 } });
  });
});
