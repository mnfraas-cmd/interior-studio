import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { placedParts, type CustomDesign, type CustomPart } from '../model/custom';

/**
 * Three.js-object van een maatwerkontwerp. Ieder onderdeel is een eigen mesh met
 * userData.slot = onderdeel-id, zodat het per geplaatst exemplaar een materiaal kan krijgen.
 * Alles op werkelijke maat (meters); er wordt niet geschaald.
 */

export function partGeometry(p: CustomPart): THREE.BufferGeometry {
  const [w, h, d] = p.size;
  switch (p.shape) {
    case 'cylinder': {
      const g = new THREE.CylinderGeometry(w / 2, w / 2, h, 40);
      if (Math.abs(d - w) > 1e-6) g.scale(1, 1, d / w);
      return g;
    }
    case 'rounded': {
      const r = Math.min(p.radius, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
      return r > 0.0005 ? new RoundedBoxGeometry(w, h, d, 4, r) : new THREE.BoxGeometry(w, h, d);
    }
    case 'extrude': {
      if (p.polygon.length < 3) return new THREE.BoxGeometry(w, h, d);
      // Grondvlak in (x, z); ExtrudeGeometry extrudeert langs +z, daarna kantelen naar +y.
      const shape = new THREE.Shape(p.polygon.map(([x, z]) => new THREE.Vector2(x, -z)));
      const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: p.radius > 0, bevelSize: p.radius, bevelThickness: p.radius, bevelSegments: 3 });
      g.rotateX(-Math.PI / 2);
      g.translate(0, -h / 2, 0);
      return g;
    }
    default:
      return new THREE.BoxGeometry(w, h, d);
  }
}

export function partMesh(p: CustomPart): THREE.Mesh {
  const glass = p.role === 'glass';
  const mat = new THREE.MeshStandardMaterial({
    color: p.color,
    roughness: glass ? 0.08 : p.role === 'handle' || p.role === 'base' ? 0.4 : 0.75,
    metalness: p.role === 'handle' ? 0.6 : 0,
    transparent: glass,
    opacity: glass ? 0.35 : 1,
  });
  const mesh = new THREE.Mesh(partGeometry(p), mat);
  mesh.position.set(...p.position);
  mesh.rotation.y = p.rotationY;
  if (p.mirror) mesh.scale.x = -1;
  mesh.userData.slot = p.id;
  mesh.userData.partId = p.id;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function buildCustom(design: CustomDesign): THREE.Group {
  const group = new THREE.Group();
  for (const p of placedParts(design)) group.add(partMesh(p));
  return group;
}
