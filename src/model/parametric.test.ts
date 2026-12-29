import * as THREE from 'three';
import { buildParametric } from '../viewport/parametricBuilder';
import { defaultParams, SHAPES, slotsFor } from './parametric';

const size = (o: THREE.Object3D) => {
  o.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(o);
  return { size: box.getSize(new THREE.Vector3()), min: box.min, center: box.getCenter(new THREE.Vector3()) };
};

describe('parametrische basisvormen', () => {
  for (const shape of SHAPES) {
    it(`${shape.label}: past exact in de productmaten, onderkant op de vloer`, () => {
      const dims = { width: 2.345, depth: 0.987, height: 0.812 };
      const g = buildParametric(shape.id, defaultParams(shape.id), dims, {});
      const { size: s, min, center } = size(g);
      expect(s.x).toBeCloseTo(dims.width, 6);
      expect(s.z).toBeCloseTo(dims.depth, 6);
      expect(s.y).toBeCloseTo(dims.height, 6);
      expect(min.y).toBeCloseTo(0, 6);
      expect(center.x).toBeCloseTo(0, 6);
      expect(center.z).toBeCloseTo(0, 6);
    });
  }

  it('geeft ieder onderdeel een materiaalslot', () => {
    const g = buildParametric('sofa', defaultParams('sofa'), { width: 2.2, depth: 0.95, height: 0.82 }, { upholstery: '#ff0000' });
    const slots = new Set<string>();
    g.traverse((o) => (o as THREE.Mesh).isMesh && slots.add(o.userData.slot));
    expect([...slots].sort()).toEqual(slotsFor('sofa').map((s) => s.id).sort());
    const cushion = g.children.find((c) => c.userData.slot === 'upholstery') as THREE.Mesh;
    expect(((cushion.material as THREE.MeshStandardMaterial).color.getHexString())).toBe('ff0000');
  });

  it('reageert op vormparameters (hoekbank links of rechts)', () => {
    const dims = { width: 2.8, depth: 1.7, height: 0.82 };
    const right = buildParametric('cornerSofa', { ...defaultParams('cornerSofa'), side: 'right' }, dims, {});
    const left = buildParametric('cornerSofa', { ...defaultParams('cornerSofa'), side: 'left' }, dims, {});
    const deepest = (g: THREE.Group) => {
      let best = { z: -Infinity, x: 0 };
      g.updateMatrixWorld(true);
      g.traverse((o) => {
        if (!(o as THREE.Mesh).isMesh) return;
        const b = new THREE.Box3().setFromObject(o);
        if (b.max.z > best.z + 1e-6) best = { z: b.max.z, x: b.getCenter(new THREE.Vector3()).x };
      });
      return best.x;
    };
    expect(deepest(right)).toBeGreaterThan(0);
    expect(deepest(left)).toBeLessThan(0);
  });
});
