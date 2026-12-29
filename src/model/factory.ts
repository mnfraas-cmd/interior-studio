import { defaultBudget } from './planning';
import { defaultSun } from './lighting';
import { createId } from '../core/ids';
import {
  SCHEMA_VERSION,
  emptyFinish,
  type AreaElement,
  type BlockElement,
  type DimensionElement,
  type Floor,
  type OpeningElement,
  type OpeningKind,
  type Project,
  type RoomElement,
  type Vec2,
  type WallElement,
} from './types';

export function createFloor(name: string, elevation: number, height = 2.6): Floor {
  return { id: createId('floor'), name, elevation, height };
}

export function createRoom(floorId: string, overrides: Partial<RoomElement> = {}): RoomElement {
  return {
    id: createId('room'),
    type: 'room',
    name: 'Testkamer',
    floorId,
    position: { x: 0, z: 0 },
    width: 4,
    depth: 3.5,
    height: 2.6,
    wallThickness: 0.1,
    floorThickness: 0.05,
    ...overrides,
  };
}

export function createBlock(floorId: string, overrides: Partial<BlockElement> = {}): BlockElement {
  return {
    id: createId('block'),
    type: 'block',
    name: 'Blok',
    floorId,
    position: { x: 0, z: 0 },
    elevation: 0,
    width: 1,
    depth: 0.6,
    height: 0.8,
    rotation: 0,
    color: '#b9a58c',
    ...overrides,
  };
}

export function createWall(floorId: string, a: Vec2, b: Vec2, overrides: Partial<WallElement> = {}): WallElement {
  return {
    id: createId('wall'),
    type: 'wall',
    name: 'Muur',
    floorId,
    a,
    b,
    thickness: 0.1,
    height: 2.6,
    faces: { left: emptyFinish(), right: emptyFinish() },
    ...overrides,
  };
}

/** Standaardmaten per soort opening, in meters. */
export const OPENING_DEFAULTS: Record<OpeningKind, { width: number; height: number; sill: number; name: string }> = {
  door: { width: 0.83, height: 2.11, sill: 0, name: 'Deur' },
  window: { width: 1, height: 1.3, sill: 0.85, name: 'Raam' },
  passage: { width: 0.9, height: 2.11, sill: 0, name: 'Doorgang' },
};

export function createOpening(
  floorId: string,
  wallId: string,
  kind: OpeningKind,
  offset: number,
  overrides: Partial<OpeningElement> = {},
): OpeningElement {
  const d = OPENING_DEFAULTS[kind];
  return {
    id: createId('opening'),
    type: 'opening',
    name: d.name,
    floorId,
    wallId,
    kind,
    offset,
    width: d.width,
    height: d.height,
    sill: d.sill,
    hingeAtEnd: false,
    opensToRight: false,
    ...overrides,
  };
}

export function createArea(floorId: string, points: Vec2[], overrides: Partial<AreaElement> = {}): AreaElement {
  return { id: createId('area'), type: 'area', name: 'Ruimte', floorId, points, finish: emptyFinish(), ...overrides };
}

export function createDimension(floorId: string, a: Vec2, b: Vec2, offset = 0.3): DimensionElement {
  return { id: createId('dim'), type: 'dimension', name: 'Maatlijn', floorId, a, b, offset };
}

/** Een nieuw project. Standaard een lege woning; optioneel met een testkamer. */
export function createProject(name = 'Nieuw project', options: { withTestRoom?: boolean } = {}): Project {
  const now = new Date().toISOString();
  const floor = createFloor('Begane grond', 0);
  return {
    schemaVersion: SCHEMA_VERSION,
    id: createId('project'),
    name,
    createdAt: now,
    updatedAt: now,
    floors: [floor],
    elements: options.withTestRoom ? [createRoom(floor.id)] : [],
    underlays: [],
    assets: [],
    products: [],
    materials: [],
    lights: [],
    cameras: [],
    sun: defaultSun(),
    variants: [{ id: 'variant-hoofdontwerp', name: 'Hoofdontwerp', notes: '', final: false, ownArchitecture: false, createdAt: now, updatedAt: now, design: null }],
    activeVariantId: 'variant-hoofdontwerp',
    renders: [],
    moodboards: [],
    budget: defaultBudget(),
    orders: {},
    settings: { displayUnit: 'cm', gridSize: 0.1, autosave: true },
  };
}

/**
 * Zet een rechthoekige kamer uit fase 1 om naar vier losse muren en een vloer.
 * De hartlijn van de muren ligt een halve wanddikte buiten de binnenmaat.
 */
export function roomToWalls(room: RoomElement): { walls: WallElement[]; area: AreaElement } {
  const { x, z } = room.position;
  const hw = room.width / 2 + room.wallThickness / 2;
  const hd = room.depth / 2 + room.wallThickness / 2;
  const corners: Vec2[] = [
    { x: x - hw, z: z - hd },
    { x: x + hw, z: z - hd },
    { x: x + hw, z: z + hd },
    { x: x - hw, z: z + hd },
  ];
  const walls = corners.map((a, i) =>
    createWall(room.floorId, a, corners[(i + 1) % 4], {
      name: `${room.name} muur ${i + 1}`,
      thickness: room.wallThickness,
      height: room.height,
    }),
  );
  const iw = room.width / 2;
  const id = room.depth / 2;
  const area = createArea(
    room.floorId,
    [
      { x: x - iw, z: z - id },
      { x: x + iw, z: z - id },
      { x: x + iw, z: z + id },
      { x: x - iw, z: z + id },
    ],
    { name: room.name },
  );
  return { walls, area };
}
