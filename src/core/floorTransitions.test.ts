import { floorTransitions } from './floorTransitions';
import { emptyFinish, type DesignElement } from '../model/types';

const area = (id: string, x0: number, x1: number, mat: string | null): DesignElement => ({
  id, name: id, floorId: 'f', type: 'area',
  points: [{ x: x0, z: 0 }, { x: x1, z: 0 }, { x: x1, z: 4 }, { x: x0, z: 4 }],
  finish: { ...emptyFinish(), materialId: mat },
});

describe('overgangsprofielen', () => {
  const wall: DesignElement = { id: 'w', name: 'w', floorId: 'f', type: 'wall', a: { x: 4, z: 0 }, b: { x: 4, z: 4 }, thickness: 0.1, height: 2.6, faces: { left: emptyFinish(), right: emptyFinish() } };
  const door: DesignElement = { id: 'd', name: 'd', floorId: 'f', type: 'opening', wallId: 'w', kind: 'door', offset: 2, width: 0.88, height: 2.1, sill: 0, hingeAtEnd: false, opensToRight: false };
  it('profiel bij verschillende vloeren, niet bij dezelfde vloer', () => {
    const t = floorTransitions([area('a', 0, 3.95, 'pvc'), area('b', 4.05, 8, 'tegel'), wall, door], 'f');
    expect(t).toHaveLength(1);
    expect(t[0].center).toEqual({ x: 4, z: 2 });
    expect(t[0].width).toBe(0.88);
    expect(floorTransitions([area('a', 0, 3.95, 'pvc'), area('b', 4.05, 8, 'pvc'), wall, door], 'f')).toHaveLength(0);
  });
  it('geen profiel bij een raam', () => {
    expect(floorTransitions([area('a', 0, 3.95, 'pvc'), area('b', 4.05, 8, 'tegel'), wall, { ...door, kind: 'window' } as DesignElement], 'f')).toHaveLength(0);
  });
});
