import { daylightFactor, directSunFactor, sunKelvin, windowPortals } from './daylight';
import { emptyFinish, type DesignElement } from '../model/types';

const area: DesignElement = { id: 'a', name: 'Kamer', floorId: 'f', type: 'area', points: [{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 4, z: 4 }, { x: 0, z: 4 }], finish: emptyFinish() };
const wall = (id: string, a: [number, number], b: [number, number]): DesignElement => ({ id, name: id, floorId: 'f', type: 'wall', a: { x: a[0], z: a[1] }, b: { x: b[0], z: b[1] }, thickness: 0.2, height: 2.6, faces: { left: emptyFinish(), right: emptyFinish() } });
const win = (id: string, wallId: string, kind: 'window' | 'door' | 'passage' = 'window'): DesignElement => ({ id, name: id, floorId: 'f', type: 'opening', wallId, kind, offset: 2, width: 1.2, height: 1.4, sill: 0.8, hingeAtEnd: false, opensToRight: false });

describe('daglicht door ramen', () => {
  it('raam in een buitenmuur wijst de kamer in', () => {
    // Zuidmuur onder de kamer (z = 4.1), van rechts naar links.
    const p = windowPortals([area, wall('w', [4, 4.1], [0, 4.1]), win('r', 'w')], 'f');
    expect(p).toHaveLength(1);
    expect(p[0].inward.z).toBeCloseTo(-1, 6);
    expect(p[0].centerY).toBeCloseTo(1.5, 6);
    expect(p[0].center.z).toBeLessThan(4.1);
  });
  it('doorgang en binnenraam laten geen daglicht binnen', () => {
    const b: DesignElement = { ...area, id: 'b', points: [{ x: 0, z: 4.2 }, { x: 4, z: 4.2 }, { x: 4, z: 8 }, { x: 0, z: 8 }] } as DesignElement;
    expect(windowPortals([area, b, wall('w', [4, 4.1], [0, 4.1]), win('r', 'w')], 'f')).toHaveLength(0);
    expect(windowPortals([area, wall('w', [4, 4.1], [0, 4.1]), win('r', 'w', 'passage')], 'f')).toHaveLength(0);
  });
  it('daglicht en zonkleur volgen de zonnestand', () => {
    expect(daylightFactor({ elevation: -10, azimuth: 0 })).toBe(0);
    expect(daylightFactor({ elevation: 30, azimuth: 0 })).toBe(1);
    expect(directSunFactor({ elevation: -1, azimuth: 0 })).toBe(0);
    expect(sunKelvin({ elevation: 2, azimuth: 0 })).toBeLessThan(3500);
    expect(sunKelvin({ elevation: 50, azimuth: 0 })).toBe(5500);
  });
});
