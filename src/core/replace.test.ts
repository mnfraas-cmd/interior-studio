import { placementConflicts, replacedElement } from './replace';
import { emptyFinish, type DesignElement, type FurnitureElement } from '../model/types';
import type { Product } from '../model/product';

const wall: DesignElement = { id: 'w', name: 'Achtermuur', floorId: 'f', type: 'wall', a: { x: 0, z: 0 }, b: { x: 6, z: 0 }, thickness: 0.2, height: 2.6, faces: { left: emptyFinish(), right: emptyFinish() } };
const area: DesignElement = { id: 'a', name: 'Kamer', floorId: 'f', type: 'area', points: [{ x: 0, z: 0.1 }, { x: 6, z: 0.1 }, { x: 6, z: 4 }, { x: 0, z: 4 }], finish: emptyFinish(), ceiling: emptyFinish() };
// Bank met de rug tegen de muur: midden op z = 0,1 + 0,45; voorkant (+z) de kamer in.
const bank: FurnitureElement = { id: 'b', name: 'Bank', floorId: 'f', type: 'furniture', productId: 'p1', position: { x: 3, z: 0.56 }, elevation: 0, rotation: 0, width: 2, depth: 0.9, height: 0.8, sizeLocked: true, slotOverrides: { bekleding: { color: '#663322' } } };
const kast: FurnitureElement = { ...bank, id: 'k', name: 'Kast', productId: 'p2', position: { x: 4.8, z: 0.4 }, width: 0.6, depth: 0.5, height: 2 };
const product = (w: number, d: number, h: number): Product => ({ id: 'p3', name: 'Grote bank', width: w, depth: d, height: h } as Product);

describe('product vervangen door een alternatief', () => {
  it('gebruikt de echte maten van het nieuwe product; achterkant blijft tegen de muur', () => {
    const r = replacedElement(bank, product(2.6, 1.05, 0.85), { anchor: 'back', keepRotation: true })!;
    expect([r.width, r.depth, r.height]).toEqual([2.6, 1.05, 0.85]);
    expect(r.position.z - r.depth / 2).toBeCloseTo(bank.position.z - bank.depth / 2, 9);
    expect(r.slotOverrides).toEqual({});
    expect(r.productId).toBe('p3');
    expect(replacedElement(bank, { ...product(1, 1, 1), width: null } as unknown as Product, { anchor: 'center', keepRotation: true })).toBeNull();
  });
  it('waarschuwt als het nieuwe meubel niet past of botst', () => {
    expect(placementConflicts(bank, [wall, area, bank, kast], 2.6)).toEqual([]);
    const groot = replacedElement(bank, product(3.8, 1.05, 0.85), { anchor: 'back', keepRotation: true })!;
    const c = placementConflicts(groot, [wall, area, bank, kast], 2.6);
    expect(c).toContain('overlapt “Kast”');
    const midden = replacedElement(bank, product(2, 1.3, 0.85), { anchor: 'center', keepRotation: true })!;
    expect(placementConflicts(midden, [wall, area, bank], 2.6).some((m) => m.includes('Achtermuur'))).toBe(true);
    const hoog = replacedElement(bank, product(2, 0.9, 2.9), { anchor: 'back', keepRotation: true })!;
    expect(placementConflicts(hoog, [wall, area, bank], 2.6)).toContain('hoger dan de verdieping');
  });
});
