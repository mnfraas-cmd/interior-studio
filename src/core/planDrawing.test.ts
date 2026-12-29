import { drawPlan, planBounds, shortestArc, type Painter } from './planDrawing';
import { emptyFinish, type DesignElement } from '../model/types';
import { defaultLightSpec } from '../model/lighting';

function recorder() {
  const log: string[] = [];
  const p: Painter = {
    polygon: (pts, s) => log.push(`poly ${pts.length} ${s.fill ?? ''}`),
    line: () => log.push('line'),
    circle: () => log.push('circle'),
    text: (_p, t) => log.push(`text ${t}`),
    arc: () => log.push('arc'),
  };
  return { p, log };
}

const f = 'f';
const els: DesignElement[] = [
  { id: 'w', name: 'w', floorId: f, type: 'wall', a: { x: 0, z: 0 }, b: { x: 4, z: 0 }, thickness: 0.2, height: 2.6, faces: { left: emptyFinish(), right: emptyFinish() } },
  { id: 'd', name: 'Deur', floorId: f, type: 'opening', wallId: 'w', kind: 'door', offset: 1, width: 0.9, height: 2.1, sill: 0, hingeAtEnd: false, opensToRight: false },
  { id: 'a', name: 'Kamer', floorId: f, type: 'area', points: [{ x: 0, z: 0.1 }, { x: 4, z: 0.1 }, { x: 4, z: 3 }, { x: 0, z: 3 }], finish: emptyFinish(), ceiling: emptyFinish() },
  { id: 'b', name: 'Bank', floorId: f, type: 'furniture', productId: 'p', position: { x: 2, z: 2 }, elevation: 0, rotation: 0, width: 2, depth: 0.9, height: 0.8, sizeLocked: true, slotOverrides: {} },
];

describe('plattegrondtekening', () => {
  it('inrichting: genummerde meubels met legenda en echte maten', () => {
    const { p, log } = recorder();
    const legend = drawPlan(p, { kind: 'furnished', floorId: f, elements: els, lights: [], products: [{ id: 'p', name: 'Bank Batavier' } as never], materials: [] });
    expect(legend).toEqual([{ number: 1, name: 'Bank Batavier', detail: '200 × 90 × 80 cm' }]);
    expect(log).toContain('text Kamer');
    expect(log).toContain('arc');
  });
  it('bouwkundig: geen meubels, wel wandmaten; verlichting: lampen in de legenda', () => {
    const { p, log } = recorder();
    expect(drawPlan(p, { kind: 'architecture', floorId: f, elements: els, lights: [], products: [], materials: [] })).toEqual([]);
    expect(log).toContain('text 400');
    const lights = [{ id: 'l', name: 'Hanglamp', floorId: f, position: { x: 2, z: 1 }, elevation: 1.9, spec: defaultLightSpec('pendant'), furnitureId: null }];
    const leg = drawPlan(recorder().p, { kind: 'lighting', floorId: f, elements: els, lights, products: [], materials: [] });
    expect(leg[0].detail).toBe('800 lm · 2700 K · 190 cm hoog');
  });
  it('grenzen en kortste boog', () => {
    expect(planBounds(els, f).maxX).toBeCloseTo(4.4, 6);
    const [a, b] = shortestArc(3, -3);
    expect(b - a).toBeCloseTo(Math.PI * 2 - 6, 6);
  });
});
