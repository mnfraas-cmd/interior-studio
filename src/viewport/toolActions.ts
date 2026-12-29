import { detectRooms } from '../core/rooms';
import { pointAtLength } from '../core/snap';
import { parseLength, roundMeters } from '../core/units';
import { closestOnSegment, distance } from '../core/vec';
import { computeWallGeometries, JOIN_TOLERANCE, wallFrame } from '../core/walls';
import { pointInPolygon, interiorPoint } from '../core/polygon';
import { createArea, createDimension, createOpening, createWall, OPENING_DEFAULTS } from '../model/factory';
import type { AreaElement, OpeningElement, OpeningKind, Vec2, WallElement } from '../model/types';
import type { Product } from '../model/product';
import { snapToWall } from '../core/furniture';
import { snapTo } from '../core/units';
import { useDrawStore } from '../store/drawStore';
import { useProjectStore } from '../store/projectStore';
import { useUiStore } from '../store/uiStore';

/**
 * Wat de tekengereedschappen doen als je klikt (of Enter drukt na het typen van een maat).
 * De interactie in het canvas en de sneltoetsen gebruiken allebei deze functies.
 */

const r = (p: Vec2): Vec2 => ({ x: roundMeters(p.x), z: roundMeters(p.z) });

function floorId(): string {
  const { project } = useProjectStore.getState();
  const id = useUiStore.getState().activeFloorId;
  return project.floors.find((f) => f.id === id)?.id ?? project.floors[0].id;
}

function floorWalls(): WallElement[] {
  const fid = floorId();
  return useProjectStore.getState().project.elements.filter((e): e is WallElement => e.type === 'wall' && e.floorId === fid);
}

function nextWallName(): string {
  const count = useProjectStore.getState().project.elements.filter((e) => e.type === 'wall').length;
  return `Muur ${count + 1}`;
}

function newWall(a: Vec2, b: Vec2): WallElement {
  const ui = useUiStore.getState();
  return createWall(floorId(), r(a), r(b), { thickness: ui.wallThickness, height: ui.wallHeight, name: nextWallName() });
}

/** Zoekt de muur onder een punt (binnen de dikte plus een kleine marge). */
export function wallAt(point: Vec2, tolerance: number): { wall: WallElement; u: number } | null {
  let best: { wall: WallElement; u: number; d: number } | null = null;
  for (const wall of floorWalls()) {
    const hit = closestOnSegment(point, wall.a, wall.b);
    if (hit.dist <= wall.thickness / 2 + tolerance && (!best || hit.dist < best.d)) {
      best = { wall, u: hit.t * distance(wall.a, wall.b), d: hit.dist };
    }
  }
  return best;
}

export function placeOpening(kind: OpeningKind, point: Vec2, tolerance: number): OpeningElement | null {
  const target = wallAt(point, tolerance);
  if (!target) return null;
  const len = distance(target.wall.a, target.wall.b);
  const width = Math.min(OPENING_DEFAULTS[kind].width, len);
  const offset = roundMeters(Math.min(Math.max(target.u, width / 2), len - width / 2));
  const opening = createOpening(target.wall.floorId, target.wall.id, kind, offset, { width });
  useProjectStore.getState().addElements([opening], `${OPENING_DEFAULTS[kind].name} plaatsen`);
  return opening;
}

/** Verwerkt een klik met het actieve gereedschap op (gesnapt) punt p. */
export function applyToolPoint(p: Vec2, tolerance: number): void {
  const ui = useUiStore.getState();
  const draw = useDrawStore.getState();
  const store = useProjectStore.getState();
  const pts = draw.points;

  switch (ui.tool) {
    case 'wall': {
      if (pts.length === 0) {
        draw.setPoints([r(p)]);
        return;
      }
      const last = pts[pts.length - 1];
      if (distance(last, p) < 0.005) return;
      const wall = newWall(last, p);
      store.addElements([wall], 'Muur tekenen');
      const closes = pts.length >= 2 && distance(p, pts[0]) <= JOIN_TOLERANCE;
      if (closes) {
        draw.reset();
        ui.select(wall.id);
      } else draw.addPoint(r(p));
      return;
    }
    case 'rect': {
      if (pts.length === 0) {
        draw.setPoints([r(p)]);
        return;
      }
      const a = pts[0];
      if (Math.abs(p.x - a.x) < 0.05 || Math.abs(p.z - a.z) < 0.05) return;
      const corners = [a, { x: p.x, z: a.z }, p, { x: a.x, z: p.z }].map(r);
      const walls = corners.map((c, i) => newWall(c, corners[(i + 1) % 4]));
      walls.forEach((w, i) => (w.name = `Muur ${store.project.elements.filter((e) => e.type === 'wall').length + i + 1}`));
      const room = detectRooms(walls).rooms[0];
      const area = room ? createArea(floorId(), room.floor.map(r), { name: 'Ruimte' }) : null;
      store.addElements(area ? [area, ...walls] : walls, 'Rechthoekige ruimte tekenen');
      draw.reset();
      if (area) ui.select(area.id);
      return;
    }
    case 'area': {
      if (pts.length >= 3 && distance(p, pts[0]) <= Math.max(tolerance, 0.01)) {
        finishArea();
        return;
      }
      if (pts.length && distance(p, pts[pts.length - 1]) < 0.005) return;
      draw.addPoint(r(p));
      return;
    }
    case 'dimension': {
      if (pts.length === 0) {
        draw.setPoints([r(p)]);
        return;
      }
      if (distance(pts[0], p) < 0.01) return;
      const dim = createDimension(floorId(), pts[0], r(p));
      store.addElements([dim], 'Maatlijn plaatsen');
      draw.reset();
      ui.select(dim.id);
      return;
    }
    case 'door':
    case 'window':
    case 'passage': {
      const kind = ui.tool === 'passage' ? 'passage' : ui.tool;
      const opening = placeOpening(kind, p, tolerance);
      if (opening) ui.select(opening.id);
      return;
    }
    case 'calibrate': {
      const next = [...draw.calibration, p];
      draw.setCalibration(next.slice(-2));
      return;
    }
    default:
  }
}

export function finishArea(): void {
  const draw = useDrawStore.getState();
  if (draw.points.length >= 3) {
    const area = createArea(floorId(), draw.points, { name: 'Ruimte' });
    useProjectStore.getState().addElements([area], 'Vloer tekenen');
    useUiStore.getState().select(area.id);
  }
  draw.reset();
}

/** Enter: plaats een punt op de getypte afstand, of rond het tekenen af. */
export function applyTypedLength(): boolean {
  const draw = useDrawStore.getState();
  const ui = useUiStore.getState();
  const unit = useProjectStore.getState().project.settings.displayUnit;
  const last = draw.points[draw.points.length - 1];
  if (!last || !draw.typed) return false;
  const length = parseLength(draw.typed, unit);
  if (length === null || length <= 0) {
    draw.setTyped('');
    return true;
  }
  const toward = draw.cursor?.point ?? { x: last.x + 1, z: last.z };
  const p = pointAtLength(last, toward, length);
  if (ui.tool === 'wall' || ui.tool === 'dimension' || ui.tool === 'area') applyToolPoint(p, 0);
  draw.setTyped('');
  return true;
}

/**
 * Maakt vloeren voor alle gesloten ruimtes die de muren op deze verdieping vormen
 * en die nog geen vloer hebben. Geeft het aantal nieuwe vloeren terug.
 */
export function createRoomsFromWalls(): number {
  const fid = floorId();
  const { project } = useProjectStore.getState();
  const existing = project.elements.filter((e): e is AreaElement => e.type === 'area' && e.floorId === fid);
  const rooms = detectRooms(floorWalls()).rooms.filter((room) => {
    const inside = interiorPoint(room.floor);
    return !existing.some((a) => pointInPolygon(inside, a.points));
  });
  if (rooms.length === 0) return 0;
  const areas = rooms.map((room, i) => createArea(fid, room.floor.map(r), { name: `Ruimte ${existing.length + i + 1}` }));
  useProjectStore.getState().addElements(areas, 'Ruimtes maken uit muren');
  return areas.length;
}

/** Naam van een wandvlak: de ruimte waar het vlak naar kijkt, anders 'Buitenzijde'. */
export function faceRoomName(wall: WallElement, side: 'left' | 'right', areas: AreaElement[]): string {
  const frame = wallFrame(wall);
  const s = (side === 'left' ? 1 : -1) * (wall.thickness / 2 + 0.05);
  const mid = { x: (wall.a.x + wall.b.x) / 2 + frame.n.x * s, z: (wall.a.z + wall.b.z) / 2 + frame.n.z * s };
  const area = areas.find((a) => pointInPolygon(mid, a.points));
  return area ? area.name : 'Buitenzijde';
}

export { computeWallGeometries };

/** Waar komt een product te staan als het op punt p wordt losgelaten? Met snapping aan muren. */
export function placementFor(product: Product, p: Vec2, rotation = 0): { position: Vec2; rotation: number; snapped: boolean } {
  const { snapping } = useUiStore.getState();
  if (!snapping || !product.width || !product.depth) return { position: p, rotation, snapped: false };
  const fid = floorId();
  const openings = useProjectStore.getState().project.elements.filter((e): e is OpeningElement => e.type === 'opening' && e.floorId === fid);
  const walls = [...computeWallGeometries(floorWalls(), openings).values()];
  const hit = snapToWall(p, rotation, product.width, product.depth, walls, 0.35);
  if (hit) return { position: hit.position, rotation: hit.rotation, snapped: true };
  return { position: { x: snapTo(p.x, 0.05), z: snapTo(p.z, 0.05) }, rotation, snapped: false };
}

/** Plaatst een bibliotheekproduct op punt p van de actieve verdieping. */
export function placeProductAt(product: Product, p: Vec2, materials: import('../model/materials').Material[] = []): string | null {
  if (!product.width || !product.depth || !product.height) return null;
  const { position, rotation } = placementFor(product, p);
  const id = useProjectStore.getState().placeProduct(product, floorId(), position, rotation, { materials });
  if (id) useUiStore.getState().select(id);
  return id;
}
