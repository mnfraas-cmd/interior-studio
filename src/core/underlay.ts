import type { Underlay, Vec2 } from '../model/types';
import { add, distance, rotate, scale, sub } from './vec';

/**
 * Rekenwerk voor onderleggers. Een onderlegger is een afbeelding van
 * pixelWidth × pixelHeight pixels; metersPerPixel bepaalt de schaal.
 * position is het middelpunt in het grondvlak, rotation draait om dat middelpunt.
 */

export const underlaySize = (u: Underlay) => ({ width: u.pixelWidth * u.metersPerPixel, depth: u.pixelHeight * u.metersPerPixel });

/** Wereldpunt → pixelcoördinaat in de afbeelding (linksboven = 0,0). */
export function worldToPixel(u: Underlay, p: Vec2): Vec2 {
  const local = rotate(sub(p, u.position), -u.rotation);
  return { x: local.x / u.metersPerPixel + u.pixelWidth / 2, z: local.z / u.metersPerPixel + u.pixelHeight / 2 };
}

export function pixelToWorld(u: Underlay, px: Vec2): Vec2 {
  const local = { x: (px.x - u.pixelWidth / 2) * u.metersPerPixel, z: (px.z - u.pixelHeight / 2) * u.metersPerPixel };
  return add(u.position, rotate(local, u.rotation));
}

/**
 * Kalibratie met twee punten: de gemeten afstand tussen p1 en p2 moet
 * `realDistance` meter worden. Punt p1 blijft op zijn plek liggen.
 */
export function calibrateUnderlay(u: Underlay, p1: Vec2, p2: Vec2, realDistance: number): Pick<Underlay, 'metersPerPixel' | 'position' | 'calibrated'> {
  const measured = distance(p1, p2);
  if (measured <= 0 || realDistance <= 0) throw new Error('De twee punten moeten verschillend zijn en de afstand groter dan nul.');
  const k = realDistance / measured;
  return {
    metersPerPixel: u.metersPerPixel * k,
    position: add(p1, scale(sub(u.position, p1), k)),
    calibrated: true,
  };
}
