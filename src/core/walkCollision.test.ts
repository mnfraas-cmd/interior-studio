import { resolveCollision, wallBlockers } from './walkCollision';
import { emptyFinish, type OpeningElement, type WallElement } from '../model/types';

const wall: WallElement = { id: 'w', name: 'w', floorId: 'f', type: 'wall', a: { x: 0, z: 0 }, b: { x: 4, z: 0 }, thickness: 0.1, height: 2.6, faces: { left: emptyFinish(), right: emptyFinish() } };
const door: OpeningElement = { id: 'd', name: 'd', floorId: 'f', type: 'opening', wallId: 'w', kind: 'door', offset: 2, width: 0.9, height: 2.1, sill: 0, hingeAtEnd: false, opensToRight: false };

describe('rondlopen: botsen met muren', () => {
  it('niet door een muur, wel door een deur', () => {
    const b = wallBlockers([wall], [door]);
    expect(b).toHaveLength(2);
    const stopped = resolveCollision({ x: 1, z: 0.1 }, b);
    expect(stopped.z).toBeCloseTo(0.3, 6);
    const through = resolveCollision({ x: 2, z: 0 }, b);
    expect(through).toEqual({ x: 2, z: 0 });
  });
  it('een raam is geen doorgang', () => {
    const b = wallBlockers([wall], [{ ...door, kind: 'window', sill: 0.9, height: 1.2 }]);
    expect(b).toHaveLength(1);
    expect(resolveCollision({ x: 2, z: -0.05 }, b).z).toBeCloseTo(-0.3, 6);
  });
});
