import type { BlockElement, DesignElement, RoomElement } from '../model/types';

export interface Bounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface WallBox {
  key: 'noord' | 'zuid' | 'west' | 'oost';
  center: [number, number, number];
  size: [number, number, number];
}

/**
 * De vier wanden van een rechthoekige kamer, in lokale coördinaten
 * (middelpunt van de binnenruimte, vloerniveau = 0). De noord- en zuidwand
 * lopen door over de hoeken, zodat de wanden elkaar niet overlappen.
 */
export function roomWalls(room: RoomElement): WallBox[] {
  const { width: w, depth: d, height: h, wallThickness: t } = room;
  return [
    { key: 'noord', center: [0, h / 2, -(d / 2 + t / 2)], size: [w + 2 * t, h, t] },
    { key: 'zuid', center: [0, h / 2, d / 2 + t / 2], size: [w + 2 * t, h, t] },
    { key: 'west', center: [-(w / 2 + t / 2), h / 2, 0], size: [t, h, d] },
    { key: 'oost', center: [w / 2 + t / 2, h / 2, 0], size: [t, h, d] },
  ];
}

function pointsBounds(points: { x: number; z: number }[], pad = 0): Bounds {
  return {
    minX: Math.min(...points.map((p) => p.x)) - pad,
    maxX: Math.max(...points.map((p) => p.x)) + pad,
    minZ: Math.min(...points.map((p) => p.z)) - pad,
    maxZ: Math.max(...points.map((p) => p.z)) + pad,
  };
}

/** Omhullende rechthoek in het grondvlak, inclusief wanden en rotatie. Null voor elementen zonder eigen vorm. */
export function elementBounds(element: DesignElement): Bounds | null {
  if (element.type === 'wall') return pointsBounds([element.a, element.b], element.thickness / 2);
  if (element.type === 'dimension' || element.type === 'guide') return pointsBounds([element.a, element.b]);
  if (element.type === 'area') return pointsBounds(element.points);
  if (element.type === 'opening') return null;
  if (element.type === 'room') {
    const halfW = element.width / 2 + element.wallThickness;
    const halfD = element.depth / 2 + element.wallThickness;
    return {
      minX: element.position.x - halfW,
      maxX: element.position.x + halfW,
      minZ: element.position.z - halfD,
      maxZ: element.position.z + halfD,
    };
  }
  return blockBounds(element);
}

function blockBounds(block: Pick<BlockElement, 'position' | 'width' | 'depth' | 'rotation'>): Bounds {
  const cos = Math.abs(Math.cos(block.rotation));
  const sin = Math.abs(Math.sin(block.rotation));
  const halfX = (block.width * cos + block.depth * sin) / 2;
  const halfZ = (block.width * sin + block.depth * cos) / 2;
  return {
    minX: block.position.x - halfX,
    maxX: block.position.x + halfX,
    minZ: block.position.z - halfZ,
    maxZ: block.position.z + halfZ,
  };
}

export function unionBounds(input: (Bounds | null)[]): Bounds | null {
  const list = input.filter((b): b is Bounds => b !== null);
  if (list.length === 0) return null;
  return list.reduce((a, b) => ({
    minX: Math.min(a.minX, b.minX),
    maxX: Math.max(a.maxX, b.maxX),
    minZ: Math.min(a.minZ, b.minZ),
    maxZ: Math.max(a.maxZ, b.maxZ),
  }));
}
