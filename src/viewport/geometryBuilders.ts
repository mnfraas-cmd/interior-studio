import * as THREE from 'three';
import type { Vec2, WallSide } from '../model/types';
import { faceRects, pointAt, type OpeningSpan, type WallGeometry } from '../core/walls';

/**
 * Three.js-geometrie uit de pure wandgeometrie.
 *
 * Wandvlakken krijgen UV-coördinaten in meters: u langs de muur (vanaf punt a),
 * v omhoog vanaf de vloer. Een materiaal kan dus later met een vaste
 * textuurmaat worden herhaald, zonder uitrekken.
 */

/** Horizontale vlakke vorm in het grondvlak (y = 0), met de normaal omhoog. */
export function flatShapeGeometry(points: Vec2[]): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map((p) => new THREE.Vector2(p.x, -p.z)));
  const geometry = new THREE.ShapeGeometry(shape);
  geometry.rotateX(-Math.PI / 2);
  // UV in meters in het grondvlak (x, z) voor schaalvaste vloermaterialen.
  const pos = geometry.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i += 1) {
    uv[i * 2] = pos.getX(i);
    uv[i * 2 + 1] = -pos.getZ(i);
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geometry;
}

class QuadBuilder {
  positions: number[] = [];
  normals: number[] = [];
  uvs: number[] = [];
  indices: number[] = [];

  /** Vierhoek p0-p1-p2-p3 tegen de klok in gezien vanaf de voorkant. */
  quad(p: THREE.Vector3[], normal: THREE.Vector3, uv: [number, number][]) {
    const base = this.positions.length / 3;
    p.forEach((v, i) => {
      this.positions.push(v.x, v.y, v.z);
      this.normals.push(normal.x, normal.y, normal.z);
      this.uvs.push(uv[i][0], uv[i][1]);
    });
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    g.setIndex(this.indices);
    return g;
  }
}

const v3 = (p: Vec2, y: number) => new THREE.Vector3(p.x, y, p.z);

function clipSpans(spans: OpeningSpan[], height: number): OpeningSpan[] {
  return spans
    .map((s) => ({ ...s, top: Math.min(s.top, height) }))
    .filter((s) => s.top - s.bottom > 1e-4);
}

/** Eén wandvlak (links of rechts) met de openingen eruit gesneden. */
export function buildFaceGeometry(geometry: WallGeometry, side: WallSide, height: number): THREE.BufferGeometry {
  const { frame } = geometry;
  const { u0, u1 } = geometry.faces[side];
  const s = side === 'left' ? frame.thickness / 2 : -frame.thickness / 2;
  const sign = side === 'left' ? 1 : -1;
  const normal = new THREE.Vector3(frame.n.x * sign, 0, frame.n.z * sign);
  const builder = new QuadBuilder();
  for (const r of faceRects(u0, u1, height, clipSpans(geometry.openings, height))) {
    const a = pointAt(frame, r.u0, s);
    const b = pointAt(frame, r.u1, s);
    if (side === 'left') {
      builder.quad([v3(a, r.v0), v3(b, r.v0), v3(b, r.v1), v3(a, r.v1)], normal, [
        [r.u0, r.v0],
        [r.u1, r.v0],
        [r.u1, r.v1],
        [r.u0, r.v1],
      ]);
    } else {
      // Rechterzijde: gezien vanaf de andere kant, dus omgekeerde volgorde en gespiegelde u.
      builder.quad([v3(b, r.v0), v3(a, r.v0), v3(a, r.v1), v3(b, r.v1)], normal, [
        [-r.u1, r.v0],
        [-r.u0, r.v0],
        [-r.u0, r.v1],
        [-r.u1, r.v1],
      ]);
    }
  }
  return builder.build();
}

/** Dagkanten van openingen en kopse kanten van vrije uiteinden. */
export function buildRevealGeometry(geometry: WallGeometry, height: number): THREE.BufferGeometry {
  const { frame } = geometry;
  const half = frame.thickness / 2;
  const builder = new QuadBuilder();
  const d = new THREE.Vector3(frame.d.x, 0, frame.d.z);
  const up = new THREE.Vector3(0, 1, 0);

  for (const span of clipSpans(geometry.openings, height)) {
    for (const [u, dir] of [
      [span.u0, 1],
      [span.u1, -1],
    ] as const) {
      const l = pointAt(frame, u, half);
      const r = pointAt(frame, u, -half);
      builder.quad([v3(l, span.bottom), v3(r, span.bottom), v3(r, span.top), v3(l, span.top)], d.clone().multiplyScalar(dir), [
        [0, span.bottom],
        [frame.thickness, span.bottom],
        [frame.thickness, span.top],
        [0, span.top],
      ]);
    }
    const corners = (y: number) => [
      v3(pointAt(frame, span.u0, -half), y),
      v3(pointAt(frame, span.u1, -half), y),
      v3(pointAt(frame, span.u1, half), y),
      v3(pointAt(frame, span.u0, half), y),
    ];
    const uv: [number, number][] = [
      [span.u0, 0],
      [span.u1, 0],
      [span.u1, frame.thickness],
      [span.u0, frame.thickness],
    ];
    if (span.bottom > 1e-4) builder.quad(corners(span.bottom), up, uv);
    if (span.top < height - 1e-4) builder.quad(corners(span.top).reverse(), up.clone().negate(), uv);
  }

  for (const [end, outward] of [
    [geometry.start, -1],
    [geometry.end, 1],
  ] as const) {
    if (end.kind !== 'free') continue;
    builder.quad([v3(end.right, 0), v3(end.left, 0), v3(end.left, height), v3(end.right, height)], d.clone().multiplyScalar(outward), [
      [0, 0],
      [frame.thickness, 0],
      [frame.thickness, height],
      [0, height],
    ]);
  }
  return builder.build();
}
