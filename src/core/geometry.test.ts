import { createBlock, createRoom } from '../model/factory';
import { elementBounds, roomWalls, unionBounds } from './geometry';

describe('geometrie', () => {
  it('plaatst wanden buiten de binnenmaat zonder overlap', () => {
    const room = createRoom('f', { width: 4, depth: 3, height: 2.6, wallThickness: 0.1 });
    const walls = roomWalls(room);
    const north = walls.find((w) => w.key === 'noord')!;
    const west = walls.find((w) => w.key === 'west')!;
    expect(north.size).toEqual([4.2, 2.6, 0.1]);
    expect(north.center[2]).toBeCloseTo(-1.55);
    expect(west.size).toEqual([0.1, 2.6, 3]);
    expect(west.center[0]).toBeCloseTo(-2.05);
  });

  it('berekent de omhullende van een kamer inclusief wanden', () => {
    const room = createRoom('f', { width: 4, depth: 3, wallThickness: 0.1, position: { x: 1, z: 0 } });
    expect(elementBounds(room)).toEqual({ minX: -1.1, maxX: 3.1, minZ: -1.6, maxZ: 1.6 });
  });

  it('houdt rekening met de rotatie van een blok', () => {
    const block = createBlock('f', { width: 2, depth: 1, rotation: Math.PI / 2 });
    const b = elementBounds(block)!;
    expect(b.maxX - b.minX).toBeCloseTo(1);
    expect(b.maxZ - b.minZ).toBeCloseTo(2);
  });

  it('combineert omhullenden', () => {
    expect(unionBounds([])).toBeNull();
    expect(unionBounds([
      { minX: 0, maxX: 1, minZ: 0, maxZ: 1 },
      { minX: -1, maxX: 0.5, minZ: 0.5, maxZ: 3 },
    ])).toEqual({ minX: -1, maxX: 1, minZ: 0, maxZ: 3 });
  });
});
