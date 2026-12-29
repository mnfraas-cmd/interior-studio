import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { shapeDef, type ParamValue } from '../model/parametric';
import type { ParametricShapeId } from '../model/product';

/**
 * Bouwt een vereenvoudigd 3D-model uit een parametrische vorm.
 * Elk onderdeel krijgt userData.slot, zodat het later een eigen materiaal kan krijgen.
 * Het resultaat past altijd exact in breedte × diepte × hoogte: midden in x/z, onderkant op y = 0.
 */

export interface Dimensions {
  width: number;
  depth: number;
  height: number;
}

type Params = Record<string, ParamValue>;

class Parts {
  group = new THREE.Group();
  constructor(public colors: Record<string, string>) {}

  private material(slot: string) {
    return new THREE.MeshStandardMaterial({ color: this.colors[slot] ?? '#cccccc', roughness: 0.8 });
  }

  /** Blok met afmetingen w×h×d, met het midden van de onderkant op (x, y, z). */
  box(slot: string, w: number, h: number, d: number, x: number, y: number, z: number, radius = 0) {
    if (w <= 0 || h <= 0 || d <= 0) return;
    const r = Math.min(radius, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
    const geo = r > 0.002 ? new RoundedBoxGeometry(w, h, d, 3, r) : new THREE.BoxGeometry(w, h, d);
    this.add(slot, geo, x, y + h / 2, z);
  }

  cylinder(slot: string, rTop: number, rBottom: number, h: number, x: number, y: number, z: number, segments = 40) {
    if (h <= 0) return;
    this.add(slot, new THREE.CylinderGeometry(rTop, rBottom, h, segments), x, y + h / 2, z);
  }

  sphere(slot: string, r: number, x: number, y: number, z: number, thetaLength = Math.PI) {
    this.add(slot, new THREE.SphereGeometry(r, 40, 20, 0, Math.PI * 2, 0, thetaLength), x, y, z);
  }

  private add(slot: string, geo: THREE.BufferGeometry, x: number, y: number, z: number) {
    const mesh = new THREE.Mesh(geo, this.material(slot));
    mesh.position.set(x, y, z);
    mesh.userData.slot = slot;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }
}

const num = (p: Params, key: string, fallback: number) => (typeof p[key] === 'number' ? (p[key] as number) : fallback);
const str = (p: Params, key: string, fallback: string) => (typeof p[key] === 'string' ? (p[key] as string) : fallback);
const bool = (p: Params, key: string) => p[key] === true;
const clampTo = (v: number, max: number) => Math.max(0, Math.min(v, max));

function sofaBlock(parts: Parts, p: Params, w: number, d: number, h: number, x0: number, z0: number, armsLeft: boolean, armsRight: boolean, seats: number) {
  const leg = clampTo(num(p, 'legHeight', 0.1), h * 0.4);
  const seatH = clampTo(num(p, 'seatHeight', 0.44), h);
  const armW = clampTo(num(p, 'armWidth', 0.18), w / 3);
  const armH = clampTo(num(p, 'armHeight', 0.62), h);
  const back = clampTo(num(p, 'backDepth', 0.2), d / 2);
  const baseH = Math.max(seatH - leg - 0.12, 0.05);
  const inner = w - (armsLeft ? armW : 0) - (armsRight ? armW : 0);
  const innerX = x0 + (armsLeft ? armW : 0) - (armsRight ? 0 : 0);
  // Poten
  if (leg > 0) {
    for (const lx of [x0 + 0.06, x0 + w - 0.06]) for (const lz of [z0 + 0.06, z0 + d - 0.06]) parts.box('legs', 0.04, leg, 0.04, lx, 0, lz);
  }
  // Onderbak
  parts.box('frame', w, baseH, d, x0 + w / 2, leg, z0 + d / 2, 0.02);
  // Rugleuning
  parts.box('upholstery', inner, h - leg - baseH, back, innerX + inner / 2, leg + baseH, z0 + back / 2, 0.04);
  // Zitkussens
  const n = Math.max(1, Math.round(seats));
  const cw = inner / n;
  for (let i = 0; i < n; i += 1) {
    parts.box('upholstery', cw - 0.01, Math.max(seatH - leg - baseH, 0.05), d - back, innerX + cw * (i + 0.5), leg + baseH, z0 + back + (d - back) / 2, 0.04);
  }
  if (armsLeft) parts.box('upholstery', armW, armH - leg, d, x0 + armW / 2, leg, z0 + d / 2, 0.04);
  if (armsRight) parts.box('upholstery', armW, armH - leg, d, x0 + w - armW / 2, leg, z0 + d / 2, 0.04);
}

function build(shape: ParametricShapeId, p: Params, dims: Dimensions, parts: Parts) {
  const { width: w, depth: d, height: h } = dims;
  const x0 = -w / 2;
  const z0 = -d / 2;
  switch (shape) {
    case 'sofa':
      sofaBlock(parts, p, w, d, h, x0, z0, true, true, num(p, 'seats', 3));
      break;
    case 'armchair':
      sofaBlock(parts, p, w, d, h, x0, z0, true, true, 1);
      break;
    case 'modularSofa': {
      const n = Math.max(1, Math.round(num(p, 'modules', 4)));
      const arms = str(p, 'arms', 'both');
      sofaBlock(parts, p, w, d, h, x0, z0, arms === 'both' || arms === 'left', arms === 'both' || arms === 'right', n);
      break;
    }
    case 'cornerSofa': {
      const seatDepth = clampTo(num(p, 'seatDepth', 0.95), d);
      const chaiseW = clampTo(num(p, 'chaiseWidth', 0.95), w * 0.8);
      const right = str(p, 'side', 'right') === 'right';
      const mainW = w - chaiseW;
      sofaBlock(parts, p, mainW, seatDepth, h, right ? x0 : x0 + chaiseW, z0, !right, false, 2);
      // Hoekdeel over de volle diepte, rug alleen aan de achterkant.
      const cx = right ? x0 + mainW : x0;
      const leg = clampTo(num(p, 'legHeight', 0.1), h * 0.4);
      const seatH = clampTo(num(p, 'seatHeight', 0.44), h);
      const back = clampTo(num(p, 'backDepth', 0.2), seatDepth / 2);
      const armW = clampTo(num(p, 'armWidth', 0.18), chaiseW / 3);
      const armH = clampTo(num(p, 'armHeight', 0.62), h);
      parts.box('frame', chaiseW, Math.max(seatH - leg - 0.12, 0.05), d, cx + chaiseW / 2, leg, z0 + d / 2, 0.02);
      parts.box('upholstery', chaiseW - (right ? armW : 0) - (right ? 0 : armW), h - seatH + 0.12, back, cx + chaiseW / 2 + (right ? -armW / 2 : armW / 2), seatH - 0.12, z0 + back / 2, 0.04);
      parts.box('upholstery', chaiseW - armW, 0.12, d - back, cx + (right ? (chaiseW - armW) / 2 : armW + (chaiseW - armW) / 2), seatH - 0.12, z0 + back + (d - back) / 2, 0.04);
      parts.box('upholstery', armW, armH - leg, d, right ? cx + chaiseW - armW / 2 : cx + armW / 2, leg, z0 + d / 2, 0.04);
      if (leg > 0) parts.box('legs', 0.04, leg, 0.04, cx + chaiseW / 2, 0, z0 + d - 0.06);
      break;
    }
    case 'table': {
      const top = clampTo(num(p, 'topThickness', 0.03), h);
      const leg = Math.max(0.01, num(p, 'legThickness', 0.06));
      const inset = num(p, 'legInset', 0.05);
      const legH = h - top;
      if (str(p, 'shape', 'rect') === 'round') {
        const geoTop = new THREE.CylinderGeometry(0.5, 0.5, top, 64);
        geoTop.scale(w, 1, d);
        const mesh = new THREE.Mesh(geoTop, new THREE.MeshStandardMaterial({ color: parts.colors.top ?? '#b8946a' }));
        mesh.position.set(0, legH + top / 2, 0);
        mesh.userData.slot = 'top';
        parts.group.add(mesh);
      } else parts.box('top', w, top, d, 0, legH, 0, 0.004);
      const base = str(p, 'base', 'legs');
      if (base === 'pedestal') {
        parts.cylinder('legs', leg / 2, leg / 2, legH, 0, 0, 0);
        parts.cylinder('legs', Math.min(w, d) * 0.25, Math.min(w, d) * 0.25, 0.03, 0, 0, 0);
      } else if (base === 'trestle') {
        for (const sx of [-1, 1]) parts.box('legs', leg, legH, d - inset * 2, sx * (w / 2 - inset - leg / 2), 0, 0);
      } else {
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.box('legs', leg, legH, leg, sx * (w / 2 - inset - leg / 2), 0, sz * (d / 2 - inset - leg / 2));
      }
      break;
    }
    case 'chair': {
      const seatH = clampTo(num(p, 'seatHeight', 0.46), h);
      const st = clampTo(num(p, 'seatThickness', 0.05), seatH);
      const leg = num(p, 'legThickness', 0.03);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.box('legs', leg, seatH - st, leg, sx * (w / 2 - leg / 2), 0, sz * (d / 2 - leg / 2));
      parts.box('seat', w, st, d, 0, seatH - st, 0, 0.01);
      parts.box('frame', w, h - seatH, 0.03, 0, seatH, -d / 2 + 0.015, 0.01);
      if (bool(p, 'arms')) for (const sx of [-1, 1]) parts.box('frame', 0.04, 0.22, d * 0.8, sx * (w / 2 - 0.02), seatH, 0);
      break;
    }
    case 'cabinet': {
      const plinth = clampTo(num(p, 'plinth', 0.08), h / 2);
      const cols = Math.max(1, Math.round(num(p, 'columns', 2)));
      const front = str(p, 'front', 'doors');
      const shelves = Math.max(0, Math.round(num(p, 'shelves', 3)));
      if (plinth > 0) {
        if (bool(p, 'legs')) for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.box('plinth', 0.04, plinth, 0.04, sx * (w / 2 - 0.05), 0, sz * (d / 2 - 0.05));
        else parts.box('plinth', w - 0.02, plinth, d - 0.04, 0, 0, -0.02);
      }
      const bodyH = h - plinth;
      const ft = 0.019;
      parts.box('body', w, bodyH, d - ft, 0, plinth, -ft / 2);
      const cw = w / cols;
      for (let c = 0; c < cols; c += 1) {
        const cx = -w / 2 + cw * (c + 0.5);
        if (front === 'open') {
          for (let s = 1; s <= shelves; s += 1) parts.box('fronts', cw - 0.04, 0.02, 0.02, cx, plinth + (bodyH * s) / (shelves + 1), d / 2 - 0.01);
        } else if (front === 'drawers') {
          const n = Math.max(1, shelves);
          for (let s = 0; s < n; s += 1) parts.box('fronts', cw - 0.004, bodyH / n - 0.004, ft, cx, plinth + (bodyH * s) / n + 0.002, d / 2 - ft / 2);
        } else parts.box('fronts', cw - 0.004, bodyH - 0.004, ft, cx, plinth + 0.002, d / 2 - ft / 2);
      }
      break;
    }
    case 'rug': {
      if (str(p, 'shape', 'rect') === 'round') {
        const geo = new THREE.CylinderGeometry(0.5, 0.5, h, 64);
        geo.scale(w, 1, d);
        const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: parts.colors.rug ?? '#c9bba5', roughness: 1 }));
        mesh.position.y = h / 2;
        mesh.userData.slot = 'rug';
        parts.group.add(mesh);
      } else parts.box('rug', w, h, d, 0, 0, 0, Math.min(0.01, h / 3));
      break;
    }
    case 'lamp': {
      const kind = str(p, 'kind', 'floor');
      const shadeH = clampTo(num(p, 'shadeHeight', 0.3), h);
      const r = Math.min(w, d) / 2;
      const shade = str(p, 'shade', 'drum');
      const shadeY = kind === 'pendant' ? 0 : h - shadeH;
      if (shade === 'globe') parts.sphere('shade', Math.min(r, shadeH / 2), 0, shadeY + shadeH / 2, 0);
      else if (shade === 'dome') parts.sphere('shade', r, 0, shadeY, 0, Math.PI / 2);
      else parts.cylinder('shade', shade === 'cone' ? r * 0.45 : r, r, shadeH, 0, shadeY, 0);
      if (kind === 'pendant') parts.cylinder('frame', 0.004, 0.004, h - shadeH, 0, shadeH, 0, 8);
      else {
        const baseR = Math.min(num(p, 'baseDiameter', 0.3) / 2, r);
        parts.cylinder('frame', baseR, baseR, 0.025, 0, 0, 0);
        parts.cylinder('frame', 0.012, 0.012, h - shadeH, 0, 0.025, 0, 12);
      }
      break;
    }
    case 'bed': {
      const leg = clampTo(num(p, 'legHeight', 0.08), h / 3);
      const frameH = clampTo(num(p, 'frameHeight', 0.3), h);
      const mat = clampTo(num(p, 'mattressHeight', 0.22), h - frameH);
      const head = clampTo(num(p, 'headboardThickness', 0.08), d / 4);
      if (leg > 0) for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.box('frame', 0.05, leg, 0.05, sx * (w / 2 - 0.05), 0, sz * (d / 2 - 0.05));
      parts.box('frame', w, frameH - leg, d - head, 0, leg, head / 2, 0.01);
      parts.box('mattress', w - 0.04, mat, d - head - 0.04, 0, frameH, head / 2, 0.04);
      if (head > 0) parts.box('headboard', w, h, head, 0, 0, -d / 2 + head / 2, 0.02);
      break;
    }
    default:
      parts.box('body', w, h, d, 0, 0, 0);
  }
}

/** Schaalt en verschuift een groep zodat de omhullende exact de gegeven maten heeft. */
export function fitToDimensions(object: THREE.Object3D, dims: Dimensions): void {
  object.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(object);
  const size = box.getSize(new THREE.Vector3());
  if (size.x <= 0 || size.y <= 0 || size.z <= 0) return;
  const wrapper = object;
  const sx = dims.width / size.x;
  const sy = dims.height / size.y;
  const sz = dims.depth / size.z;
  for (const child of [...wrapper.children]) {
    child.position.set((child.position.x - (box.min.x + size.x / 2)) * sx, (child.position.y - box.min.y) * sy, (child.position.z - (box.min.z + size.z / 2)) * sz);
    child.scale.multiply(new THREE.Vector3(sx, sy, sz));
  }
}

export function buildParametric(shape: ParametricShapeId, params: Params, dims: Dimensions, colors: Record<string, string>): THREE.Group {
  const def = shapeDef(shape);
  const merged: Params = Object.fromEntries(def.params.map((pd) => [pd.key, params[pd.key] ?? pd.default]));
  const slotColors = Object.fromEntries(def.slots.map((s) => [s.id, colors[s.id] ?? s.color]));
  const parts = new Parts(slotColors);
  build(shape, merged, dims, parts);
  fitToDimensions(parts.group, dims);
  return parts.group;
}
