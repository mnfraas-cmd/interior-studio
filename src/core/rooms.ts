import type { Vec2, WallElement } from '../model/types';
import { pointInPolygon, signedArea, simplifyPolygon } from './polygon';
import { closestOnSegment, distance, intersectLines, leftNormal, normalize, scale, add, sub } from './vec';

/**
 * Ruimtedetectie: zoekt de gesloten vlakken die de hartlijnen van de muren
 * vormen (een vlakke graaf). Elk begrensd vlak wordt een ruimte. De netto
 * vloercontour ligt een halve wanddikte binnen de hartlijnen.
 */

export interface DetectedRoom {
  /** Contour over de hartlijnen van de muren. */
  centerline: Vec2[];
  /** Contour tegen de binnenkant van de muren. */
  floor: Vec2[];
  wallIds: string[];
}

export interface RoomDetection {
  rooms: DetectedRoom[];
  /** Muren die (deels) aan de buitenkant van het gebouw liggen. */
  exteriorWallIds: Set<string>;
}

interface Edge {
  from: number;
  to: number;
  wallId: string;
  thickness: number;
}

const MIN_ROOM_AREA = 0.1;

export function detectRooms(walls: WallElement[], tol = 0.005): RoomDetection {
  // 1. Knooppunten: samenvallende uiteinden worden één punt.
  const nodes: Vec2[] = [];
  const nodeIndex = (p: Vec2) => {
    const found = nodes.findIndex((n) => distance(n, p) <= tol);
    if (found >= 0) return found;
    nodes.push(p);
    return nodes.length - 1;
  };
  for (const w of walls) {
    nodeIndex(w.a);
    nodeIndex(w.b);
  }

  // 2. Muren opsplitsen waar een knooppunt op de hartlijn ligt (T-aansluitingen).
  let edges: Edge[] = [];
  for (const w of walls) {
    const ia = nodeIndex(w.a);
    const ib = nodeIndex(w.b);
    if (ia === ib) continue;
    const onWall = nodes
      .map((p, i) => ({ i, hit: closestOnSegment(p, w.a, w.b) }))
      .filter(({ i, hit }) => i !== ia && i !== ib && hit.dist <= tol && hit.t > 1e-6 && hit.t < 1 - 1e-6)
      .sort((p, q) => p.hit.t - q.hit.t)
      .map(({ i }) => i);
    const chain = [ia, ...onWall, ib];
    for (let k = 0; k < chain.length - 1; k += 1) {
      edges.push({ from: chain[k], to: chain[k + 1], wallId: w.id, thickness: w.thickness });
    }
  }

  // Dubbele randen verwijderen.
  const seen = new Set<string>();
  edges = edges.filter((e) => {
    const key = e.from < e.to ? `${e.from}-${e.to}` : `${e.to}-${e.from}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  // 3. Losse uiteinden wegsnoeien: die kunnen geen ruimte begrenzen.
  let pruned = true;
  while (pruned) {
    pruned = false;
    const degree = new Map<number, number>();
    for (const e of edges) {
      degree.set(e.from, (degree.get(e.from) ?? 0) + 1);
      degree.set(e.to, (degree.get(e.to) ?? 0) + 1);
    }
    const before = edges.length;
    edges = edges.filter((e) => (degree.get(e.from) ?? 0) > 1 && (degree.get(e.to) ?? 0) > 1);
    pruned = edges.length !== before;
  }

  // 4. Halve randen en vlakken doorlopen.
  type Half = { from: number; to: number; edge: Edge; angle: number; used: boolean };
  const outgoing = new Map<number, Half[]>();
  const halves: Half[] = [];
  for (const e of edges) {
    for (const [from, to] of [
      [e.from, e.to],
      [e.to, e.from],
    ]) {
      const d = sub(nodes[to], nodes[from]);
      const h: Half = { from, to, edge: e, angle: Math.atan2(d.z, d.x), used: false };
      halves.push(h);
      outgoing.set(from, [...(outgoing.get(from) ?? []), h]);
    }
  }
  for (const list of outgoing.values()) list.sort((p, q) => p.angle - q.angle);

  const faces: { nodes: number[]; edges: Edge[]; area: number }[] = [];
  for (const start of halves) {
    if (start.used) continue;
    const loop: Half[] = [];
    let h: Half | undefined = start;
    let guard = 0;
    while (h && !h.used && guard < 10000) {
      h.used = true;
      loop.push(h);
      const list: Half[] = outgoing.get(h.to)!;
      const back = list.findIndex((x: Half) => x.to === h!.from && x.edge === h!.edge);
      h = list[(back - 1 + list.length) % list.length];
      guard += 1;
    }
    const pts = loop.map((x) => nodes[x.from]);
    faces.push({ nodes: loop.map((x) => x.from), edges: loop.map((x) => x.edge), area: signedArea(pts) });
  }

  // Het buitenvlak heeft het tegengestelde teken van de ruimtes; per samenhangend
  // deel is er één. We nemen het teken van het grootste vlak als buitenkant.
  const outerSign = faces.length ? Math.sign(faces.reduce((p, q) => (Math.abs(q.area) > Math.abs(p.area) ? q : p)).area) : 1;
  const exteriorWallIds = new Set<string>();
  const rooms: DetectedRoom[] = [];

  for (const face of faces) {
    if (Math.sign(face.area) === outerSign) {
      face.edges.forEach((e) => exteriorWallIds.add(e.wallId));
      continue;
    }
    if (Math.abs(face.area) < MIN_ROOM_AREA) continue;
    const centerline = face.nodes.map((i) => nodes[i]);
    rooms.push({
      centerline: simplifyPolygon(centerline),
      floor: simplifyPolygon(insetPolygon(centerline, face.edges.map((e) => e.thickness / 2))),
      wallIds: [...new Set(face.edges.map((e) => e.wallId))],
    });
  }

  return { rooms, exteriorWallIds };
}

/**
 * Verschuift iedere zijde van een polygoon naar binnen met een eigen afstand.
 * offsets[i] hoort bij de zijde van punt i naar punt i+1.
 */
export function insetPolygon(points: Vec2[], offsets: number[]): Vec2[] {
  const n = points.length;
  const inwardSign = signedArea(points) > 0 ? 1 : -1;
  const out: Vec2[] = [];
  for (let i = 0; i < n; i += 1) {
    const prev = (i - 1 + n) % n;
    const p0 = points[prev];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const d0 = normalize(sub(p1, p0));
    const d1 = normalize(sub(p2, p1));
    const n0 = scale(leftNormal(d0), inwardSign);
    const n1 = scale(leftNormal(d1), inwardSign);
    const a = add(p1, scale(n0, offsets[prev]));
    const b = add(p1, scale(n1, offsets[i]));
    const hit = intersectLines(a, d0, b, d1);
    // Verstekpunt alleen gebruiken als het redelijk dicht bij de hoek ligt (niet bij zeer scherpe hoeken).
    const limit = Math.max(offsets[prev], offsets[i]) * 8;
    if (hit && distance(hit, p1) <= limit) out.push(hit);
    else {
      out.push(a);
      if (distance(a, b) > 1e-6) out.push(b);
    }
  }
  return out;
}

/** Welke ruimte bevat dit punt? Geeft de index terug, of -1. */
export function roomContaining(point: Vec2, polygons: Vec2[][]): number {
  return polygons.findIndex((poly) => pointInPolygon(point, poly));
}
