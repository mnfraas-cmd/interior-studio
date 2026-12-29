import * as THREE from 'three';
import type { ModelTransform } from '../model/product';

export type Dims = { width: number; depth: number; height: number };

/** Afmetingen van een object na een draaiing, zonder schaal. */
export function rotatedSize(object: THREE.Object3D, rotation: [number, number, number]): Dims {
  const probe = new THREE.Group();
  const inner = object.clone(true);
  inner.rotation.set(...rotation);
  probe.add(inner);
  probe.updateMatrixWorld(true);
  const s = new THREE.Box3().setFromObject(probe).getSize(new THREE.Vector3());
  return { width: s.x, depth: s.z, height: s.y };
}

export interface Normalization {
  transform: ModelTransform;
  /** Afwijking van de verhoudingen van het model t.o.v. de echte maten, per as (0,1 = 10 %). */
  deviation: Dims;
  /** Waarom deze draaiing is gekozen. */
  note: string;
}

/**
 * Brengt een (AI-)model naar de bevestigde productmaten (fase 8):
 *  - rechtop (Y omhoog, zoals glTF voorschrijft) en met de onderkant op de vloer;
 *  - draaiing om de verticale as: de stand waarbij breedte en diepte het best passen
 *    (een AI-model kan een kwartslag gedraaid uitkomen);
 *  - per as geschaald naar exact de echte breedte, diepte en hoogte, zodat plaatsen,
 *    botsingen en plattegrond met de werkelijke maten rekenen.
 * De afwijking per as laat zien hoeveel de vorm van het AI-model moest worden aangepast.
 */
export function normalizeToDims(object: THREE.Object3D, target: Dims, opts: { yawQuarterTurns?: number; proportional?: boolean } = {}): Normalization {
  const options = opts.yawQuarterTurns !== undefined ? [opts.yawQuarterTurns] : [0, 1];
  let best: { yaw: number; size: Dims; err: number } | null = null;
  for (const q of options) {
    const size = rotatedSize(object, [0, (q * Math.PI) / 2, 0]);
    if (!(size.width > 0 && size.depth > 0 && size.height > 0)) continue;
    const r = (a: number, b: number) => Math.abs(Math.log(a / b));
    const err = r(size.width / size.height, target.width / target.height) + r(size.depth / size.height, target.depth / target.height);
    if (!best || err < best.err - 1e-6) best = { yaw: q, size, err };
  }
  if (!best) throw new Error('Het model heeft geen afmetingen (leeg of plat).');
  const { size, yaw } = best;
  let scale: [number, number, number] = [target.width / size.width, target.height / size.height, target.depth / size.depth];
  if (opts.proportional) {
    const k = target.height / size.height;
    scale = [k, k, k];
  }
  const k = scale[1];
  const deviation = { width: scale[0] / k - 1, depth: scale[2] / k - 1, height: 0 };
  return {
    transform: { rotation: [0, (yaw * Math.PI) / 2, 0], scale, alignToFloor: true },
    deviation,
    note: yaw ? 'Een kwartslag gedraaid: zo passen breedte en diepte bij de echte maten.' : 'Zoals gegenereerd (voorkant naar voren).',
  };
}
