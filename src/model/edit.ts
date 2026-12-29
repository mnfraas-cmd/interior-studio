import { distance } from '../core/vec';
import { JOIN_TOLERANCE } from '../core/walls';
import type { Project, Vec2, WallElement } from './types';

/**
 * Bewerkingen op een (kopie van een) project die aansluitingen intact houden.
 * Alle functies werken op `draft` en lezen originele posities uit `origin`,
 * zodat herhaald aanroepen tijdens slepen niet stapelt.
 */

const round = (v: number) => Math.round(v * 10000) / 10000;
const r2 = (p: Vec2): Vec2 => ({ x: round(p.x), z: round(p.z) });

/** Verplaatst alle muuruiteinden die in `origin` op `from` lagen naar `to`. */
export function moveJoinedPoint(draft: Project, origin: Project, floorId: string, from: Vec2, to: Vec2): string[] {
  const moved: string[] = [];
  for (const o of origin.elements) {
    if (o.type !== 'wall' || o.floorId !== floorId) continue;
    const target = draft.elements.find((e) => e.id === o.id) as WallElement | undefined;
    if (!target) continue;
    if (distance(o.a, from) <= JOIN_TOLERANCE) {
      target.a = r2(to);
      moved.push(o.id);
    }
    if (distance(o.b, from) <= JOIN_TOLERANCE) {
      target.b = r2(to);
      moved.push(o.id);
    }
  }
  clampOpenings(draft, moved);
  return moved;
}

/** Verschuift een hele muur; aangesloten muren rekken mee. */
export function translateWall(draft: Project, origin: Project, wallId: string, delta: Vec2): void {
  const wall = origin.elements.find((e) => e.id === wallId);
  if (!wall || wall.type !== 'wall') return;
  const shift = (p: Vec2) => ({ x: p.x + delta.x, z: p.z + delta.z });
  moveJoinedPoint(draft, origin, wall.floorId, wall.a, shift(wall.a));
  moveJoinedPoint(draft, origin, wall.floorId, wall.b, shift(wall.b));
}

/** Houdt openingen binnen de lengte van hun muur. */
export function clampOpenings(draft: Project, wallIds: string[]): void {
  const ids = new Set(wallIds);
  for (const e of draft.elements) {
    if (e.type !== 'opening' || !ids.has(e.wallId)) continue;
    const wall = draft.elements.find((w) => w.id === e.wallId) as WallElement | undefined;
    if (!wall) continue;
    const len = distance(wall.a, wall.b);
    const half = Math.min(e.width, len) / 2;
    e.offset = round(Math.min(Math.max(e.offset, half), len - half));
  }
}

/** Zet een muur op een nieuwe lengte door punt b te verplaatsen (aangesloten muren volgen). */
export function setWallLength(draft: Project, origin: Project, wallId: string, newLength: number): void {
  const wall = origin.elements.find((e) => e.id === wallId);
  if (!wall || wall.type !== 'wall') return;
  const len = distance(wall.a, wall.b);
  if (len === 0) return;
  const k = newLength / len;
  const b = { x: wall.a.x + (wall.b.x - wall.a.x) * k, z: wall.a.z + (wall.b.z - wall.a.z) * k };
  moveJoinedPoint(draft, origin, wall.floorId, wall.b, b);
}

/** Draait een muur om punt a naar een absolute hoek (radialen, 0 = +x, met de klok mee in het bovenaanzicht). */
export function setWallAngle(draft: Project, origin: Project, wallId: string, angle: number): void {
  const wall = origin.elements.find((e) => e.id === wallId);
  if (!wall || wall.type !== 'wall') return;
  const len = distance(wall.a, wall.b);
  const b = { x: wall.a.x + Math.cos(angle) * len, z: wall.a.z + Math.sin(angle) * len };
  moveJoinedPoint(draft, origin, wall.floorId, wall.b, b);
}
