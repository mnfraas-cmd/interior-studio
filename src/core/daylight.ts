import type { AreaElement, DesignElement, OpeningElement, Vec2, WallElement } from '../model/types';
import type { SunPosition } from './sun';
import { pointInPolygon } from './polygon';

export interface WindowPortal {
  openingId: string;
  /** Midden van de opening aan de binnenkant van de muur (wereld x, z) en hoogte van het midden. */
  center: Vec2;
  centerY: number;
  /** Eenheidsvector de ruimte in. */
  inward: Vec2;
  width: number;
  height: number;
  areaId: string;
}

/**
 * Ramen (en glazen deuren) met aan één kant een ruimte en aan de andere kant buiten.
 * Daar komt daglicht binnen; binnenramen en ramen zonder ruimte erachter tellen niet mee.
 */
export function windowPortals(elements: DesignElement[], floorId: string, includeDoors = true): WindowPortal[] {
  const areas = elements.filter((e): e is AreaElement => e.type === 'area' && e.floorId === floorId);
  const walls = new Map(elements.filter((e): e is WallElement => e.type === 'wall').map((w) => [w.id, w]));
  const out: WindowPortal[] = [];
  for (const e of elements) {
    if (e.type !== 'opening' || e.floorId !== floorId) continue;
    const o = e as OpeningElement;
    if (o.kind === 'passage' || (o.kind === 'door' && !includeDoors)) continue;
    const w = walls.get(o.wallId);
    if (!w) continue;
    const dx = w.b.x - w.a.x;
    const dz = w.b.z - w.a.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) continue;
    const d = { x: dx / len, z: dz / len };
    const n = { x: -d.z, z: d.x };
    const c = { x: w.a.x + d.x * o.offset, z: w.a.z + d.z * o.offset };
    const reach = w.thickness / 2 + 0.1;
    const inArea = (s: number) => areas.find((a) => pointInPolygon({ x: c.x + n.x * reach * s, z: c.z + n.z * reach * s }, a.points));
    const left = inArea(1);
    const right = inArea(-1);
    if (!!left === !!right) continue; // binnenraam of geen ruimte
    const s = left ? 1 : -1;
    const area = (left ?? right)!;
    out.push({
      openingId: o.id,
      center: { x: c.x + n.x * (w.thickness / 2 + 0.005) * s, z: c.z + n.z * (w.thickness / 2 + 0.005) * s },
      centerY: o.sill + o.height / 2,
      inward: { x: n.x * s, z: n.z * s },
      width: o.width,
      height: o.height,
      areaId: area.id,
    });
  }
  return out;
}

/**
 * Hoeveel daglicht er is (0..1) bij deze zonnestand: 0 's nachts, oplopend in de schemering
 * (tot 6° onder de horizon) en vol vanaf ongeveer 15° hoogte.
 */
export function daylightFactor(sun: SunPosition): number {
  const t = Math.min(1, Math.max(0, (sun.elevation + 6) / 21));
  return t * t * (3 - 2 * t);
}

/** Directe zon (0..1): alleen boven de horizon, zacht aflopend bij een lage zon. */
export function directSunFactor(sun: SunPosition): number {
  const t = Math.min(1, Math.max(0, sun.elevation / 10));
  return t * t * (3 - 2 * t);
}

/** Kleurtemperatuur van zonlicht: warm bij een lage zon, ±5500 K hoog aan de hemel. */
export function sunKelvin(sun: SunPosition): number {
  const t = Math.min(1, Math.max(0, sun.elevation / 35));
  return 2400 + (5500 - 2400) * Math.sqrt(t);
}
