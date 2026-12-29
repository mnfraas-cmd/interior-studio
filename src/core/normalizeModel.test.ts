import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { normalizeToDims } from './normalizeModel';
import { prepareModel, preparedSize } from '../import/modelImport';

function box(w: number, h: number, d: number) {
  const g = new THREE.Group();
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial());
  m.position.set(5, 3, -2); // niet gecentreerd, niet op de vloer
  g.add(m);
  return g;
}

describe('AI-model naar echte maten', () => {
  it('schaalt per as naar exact de bevestigde maten en zet het op de vloer', () => {
    const obj = box(1.0, 0.25, 0.55); // AI-model in willekeurige eenheden
    const n = normalizeToDims(obj, { width: 3.2, depth: 1.76, height: 0.74 });
    const s = preparedSize(obj, n.transform);
    expect(s.width).toBeCloseTo(3.2, 4);
    expect(s.depth).toBeCloseTo(1.76, 4);
    expect(s.height).toBeCloseTo(0.74, 4);
    const g = prepareModel(obj, n.transform);
    g.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(g);
    expect(b.min.y).toBeCloseTo(0, 5);
    expect((b.min.x + b.max.x) / 2).toBeCloseTo(0, 5);
  });

  it('draait een kwartslag als het model met de breedte naar achteren is gemaakt', () => {
    const obj = box(0.55, 0.25, 1.0);
    const n = normalizeToDims(obj, { width: 3.2, depth: 1.76, height: 0.74 });
    expect(n.transform.rotation[1]).toBeCloseTo(Math.PI / 2, 5);
    const s = preparedSize(obj, n.transform);
    expect(s.width).toBeCloseTo(3.2, 4);
    expect(Math.abs(n.deviation.width)).toBeLessThan(0.2);
  });

  it('meldt hoeveel de verhoudingen moesten worden aangepast', () => {
    const n = normalizeToDims(box(1, 1, 1), { width: 2, depth: 1, height: 1 });
    expect(n.deviation.width).toBeCloseTo(1, 5); // twee keer zo breed als het AI-model
    expect(n.deviation.depth).toBeCloseTo(0, 5);
  });
});
