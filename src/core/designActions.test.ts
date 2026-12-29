import { describe, expect, it } from 'vitest';
import { checkActions, applyActions, doorSwingPolygon, parseActions } from './designActions';
import { createArea, createOpening, createProject, createWall } from '../model/factory';
import { newProduct } from '../store/libraryStore';
import { newMaterial } from '../model/validateMaterial';
import type { FurnitureElement, Project } from '../model/types';

/** Kamer van 5 × 4 m (binnenmaat), deur in de onderste muur, één bank. */
function setup(): { project: Project; sofa: FurnitureElement; walls: ReturnType<typeof createWall>[] } {
  const project = createProject('test');
  const fid = project.floors[0].id;
  const c = [
    { x: 0, z: 0 },
    { x: 5, z: 0 },
    { x: 5, z: 4 },
    { x: 0, z: 4 },
  ];
  const walls = c.map((a, i) => createWall(fid, a, c[(i + 1) % 4], { thickness: 0.1, height: 2.6, name: `muur ${i + 1}` }));
  const area = createArea(fid, [
    { x: 0.05, z: 0.05 },
    { x: 4.95, z: 0.05 },
    { x: 4.95, z: 3.95 },
    { x: 0.05, z: 3.95 },
  ]);
  // Deur in muur 1 (z = 0) op 1 m, draait naar binnen (linkerkant van a→b = +z).
  const door = createOpening(fid, walls[0].id, 'door', 1, { width: 0.9, name: 'Voordeur' });
  const prod = { ...newProduct('seating'), id: 'p-bank', name: 'Bank', width: 2, depth: 0.9, height: 0.8 };
  project.products.push(prod);
  const sofa: FurnitureElement = { id: 'f-bank', type: 'furniture', name: 'Bank', floorId: fid, productId: prod.id, position: { x: 3.5, z: 3.4 }, elevation: 0, rotation: Math.PI, width: 2, depth: 0.9, height: 0.8, sizeLocked: true, slotOverrides: {} };
  project.elements.push(...walls, area, door, sofa);
  return { project, sofa, walls };
}

describe('AI-ontwerpacties: controle en toepassen', () => {
  it('parseActions laat alleen bekende, volledige acties door', () => {
    const { actions, rejected } = parseActions([
      { type: 'move', elementId: 'a', x: 1, z: 2 },
      { type: 'move', elementId: 'a' },
      { type: 'delete_wall', wallId: 'w' },
      { type: 'set_material', target: { kind: 'floor', areaId: 'r' }, materialId: 'm' },
    ]);
    expect(actions.map((a) => a.type)).toEqual(['move', 'set_material']);
    expect(rejected).toBe(2);
  });

  it('draaicirkel van de deur ligt aan de binnenkant', () => {
    const { project } = setup();
    const door = project.elements.find((e) => e.type === 'opening')!;
    const wall = project.elements.find((e) => e.type === 'wall')!;
    const poly = doorSwingPolygon(door as never, wall as never)!;
    expect(Math.max(...poly.map((p) => p.z))).toBeCloseTo(0.05 + 0.9, 5);
    expect(Math.min(...poly.map((p) => p.x))).toBeCloseTo(0.55, 5);
  });

  it('weigert verplaatsen in de draaicirkel van een deur en door een muur', () => {
    const { project } = setup();
    const ctx = { products: [], materials: [] };
    const c = checkActions(project, [
      { type: 'move', elementId: 'f-bank', x: 1, z: 0.6, rotationDeg: 0 },
      { type: 'move', elementId: 'f-bank', x: 5, z: 2 },
      { type: 'move', elementId: 'f-bank', x: 2.5, z: 2 },
    ], ctx);
    expect(c[0].ok).toBe(false);
    expect(c[0].problems.join(' ')).toContain('draaicirkel');
    expect(c[1].ok).toBe(false);
    expect(c[2].ok).toBe(true);
  });

  it('weigert muren, vergrendelde producten en onbekende producten', () => {
    const { project, walls } = setup();
    project.aiLocks = { elementIds: ['f-bank'], surfaceKeys: [] };
    const c = checkActions(project, [
      { type: 'remove', elementId: walls[0].id },
      { type: 'move', elementId: 'f-bank', x: 2.5, z: 2 },
      { type: 'add_product', productId: 'bestaat-niet', x: 2, z: 2 },
    ], { products: [], materials: [] });
    expect(c.map((x) => x.ok)).toEqual([false, false, false]);
    expect(c[0].problems[0]).toContain('geen muren');
    expect(c[1].problems[0]).toContain('vergrendeld');
  });

  it('waarschuwt bij een te smalle doorloop', () => {
    const { project } = setup();
    const table = { ...newProduct('tables'), id: 'p-tafel', name: 'Tafel', width: 1.2, depth: 0.6, height: 0.45 };
    const c = checkActions(project, [{ type: 'add_product', productId: 'p-tafel', x: 3.5, z: 2.6, rotationDeg: 0 }], { products: [table], materials: [] });
    expect(c[0].ok).toBe(true);
    // Bank staat op z 3.4 (voorkant naar -z, op 2.95); tafel tot z 2.9: geen botsing.
    const c2 = checkActions(project, [{ type: 'add_product', productId: 'p-tafel', x: 3.5, z: 2.4, rotationDeg: 0 }], { products: [table], materials: [] });
    expect(c2[0].ok).toBe(true);
    // Tafel kijkt naar +z: voorkant op 2,7 m, bank begint op 2,95 m → 25 cm doorloop.
    expect(c2[0].warnings.join(' ')).toMatch(/Doorloop/);
  });

  it('materiaal op vloer en toepassen in één keer; ongeldige acties worden overgeslagen', () => {
    const { project } = setup();
    const area = project.elements.find((e) => e.type === 'area')!;
    const m = newMaterial('parquet', 'Eiken visgraat');
    const r = applyActions(project, [
      { type: 'set_material', target: { kind: 'floor', areaId: area.id }, materialId: m.id },
      { type: 'move', elementId: 'f-bank', x: 5, z: 2 },
    ], { products: [], materials: [m] });
    expect(r).toEqual({ applied: 1, skipped: 1 });
    expect((project.elements.find((e) => e.id === area.id) as { finish: { materialId: string } }).finish.materialId).toBe(m.id);
    expect(project.materials.some((x) => x.id === m.id)).toBe(true);
    expect((project.elements.find((e) => e.id === 'f-bank') as FurnitureElement).position).toEqual({ x: 3.5, z: 3.4 });
  });
});
