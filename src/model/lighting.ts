import type { Id, Vec2 } from './types';

/**
 * Licht en camera's (fase 6C). Alle maten in meters, hoeken in graden.
 *
 * Lichtsterkte staat in lumen zoals op de verpakking. De weergave rekent dat om naar
 * Three.js-eenheden met een vaste schaal (LUMEN_SCALE) en een instelbare belichting:
 * de verhoudingen tussen lampen kloppen, maar het is geen fotometrische lichtberekening.
 */

export type LightKind = 'pendant' | 'ceiling' | 'spot' | 'wall' | 'floor' | 'table' | 'strip' | 'indirect';

export const LIGHT_KINDS: { id: LightKind; label: string; elevation: number; lumen: number; beam: number; pitch: number }[] = [
  { id: 'pendant', label: 'Hanglamp', elevation: 1.9, lumen: 800, beam: 120, pitch: -90 },
  { id: 'ceiling', label: 'Plafondlamp', elevation: 2.5, lumen: 1200, beam: 140, pitch: -90 },
  { id: 'spot', label: 'Spot', elevation: 2.5, lumen: 450, beam: 36, pitch: -90 },
  { id: 'wall', label: 'Wandlamp', elevation: 1.8, lumen: 400, beam: 100, pitch: 0 },
  { id: 'floor', label: 'Vloerlamp', elevation: 1.6, lumen: 900, beam: 140, pitch: -90 },
  { id: 'table', label: 'Tafellamp', elevation: 0.55, lumen: 400, beam: 140, pitch: -90 },
  { id: 'strip', label: 'Ledstrip', elevation: 2.3, lumen: 600, beam: 120, pitch: -90 },
  { id: 'indirect', label: 'Indirect licht', elevation: 2.3, lumen: 700, beam: 160, pitch: 90 },
];

export const lightKindInfo = (k: LightKind) => LIGHT_KINDS.find((x) => x.id === k)!;

export interface LightSpec {
  kind: LightKind;
  /** Lichtstroom in lumen (verpakking). */
  lumen: number;
  /** Kleurtemperatuur in Kelvin (2200–6500). */
  kelvin: number;
  /** Eigen kleur (HEX) in plaats van de kleurtemperatuur; null = kleurtemperatuur. */
  color: string | null;
  /** Stralingshoek (volledige openingshoek) voor spots en gerichte lampen. */
  beamAngle: number;
  /** Richting: kanteling (−90 = recht naar beneden, 0 = horizontaal, 90 = omhoog) en draaiing. */
  pitch: number;
  yaw: number;
  castShadow: boolean;
  on: boolean;
  /** Lengte van een ledstrip in meters. */
  length: number;
}

export interface LightElement {
  id: Id;
  name: string;
  floorId: Id;
  position: Vec2;
  /** Hoogte van de lichtbron boven de vloer. */
  elevation: number;
  spec: LightSpec;
  /** Gekoppeld aan een geplaatst meubel (lamp uit de bibliotheek): volgt dat meubel. */
  furnitureId: Id | null;
}

export interface SunSettings {
  enabled: boolean;
  /** Richting van het noorden in de plattegrond: graden met de klok mee vanaf 'boven'. */
  northAngle: number;
  date: string;
  time: string;
  latitude: number;
  longitude: number;
  sky: 'sunny' | 'cloudy';
  /** Extra sterkte (1 = standaard). */
  strength: number;
}

export type CameraAspect = 'viewport' | '16:9' | '3:2' | '4:3' | '1:1' | '4:5' | '9:16';
export const CAMERA_ASPECTS: { id: CameraAspect; label: string; ratio: number | null }[] = [
  { id: 'viewport', label: 'Als werkruimte', ratio: null },
  { id: '16:9', label: 'Liggend 16:9', ratio: 16 / 9 },
  { id: '3:2', label: 'Liggend 3:2', ratio: 3 / 2 },
  { id: '4:3', label: 'Liggend 4:3', ratio: 4 / 3 },
  { id: '1:1', label: 'Vierkant', ratio: 1 },
  { id: '4:5', label: 'Staand 4:5', ratio: 4 / 5 },
  { id: '9:16', label: 'Staand 9:16', ratio: 9 / 16 },
];

export interface SavedCamera {
  id: Id;
  name: string;
  floorId: Id;
  /** Positie in wereldcoördinaten (y = absolute hoogte). */
  position: [number, number, number];
  /** Kijkrichting: draaiing (0 = naar −z, met de klok mee) en kanteling (graden, + = omhoog). */
  yaw: number;
  pitch: number;
  /** Brandpuntsafstand in mm (kleinbeeld-equivalent, 36 × 24 mm). */
  focalLength: number;
  aspect: CameraAspect;
  /** Verticale lijnen recht houden (camera horizontaal, beeld verschoven). */
  verticalCorrection: boolean;
}

/** Verticale beeldhoek (graden) bij een brandpuntsafstand, voor de beeldhoogte van kleinbeeld (24 mm). */
export const focalToFov = (mm: number) => (2 * Math.atan(12 / Math.max(8, mm)) * 180) / Math.PI;
export const fovToFocal = (fov: number) => 12 / Math.tan((fov * Math.PI) / 360);

/** Omrekening lumen → Three.js-lichtsterkte (candela × schaal). */
export const LUMEN_SCALE = 0.05;

export function lightCandela(spec: LightSpec): number {
  const directional = spec.kind === 'spot' || spec.kind === 'wall';
  if (directional) {
    const half = (Math.min(170, Math.max(5, spec.beamAngle)) * Math.PI) / 360;
    return (spec.lumen / (2 * Math.PI * (1 - Math.cos(half)))) * LUMEN_SCALE;
  }
  return (spec.lumen / (4 * Math.PI)) * LUMEN_SCALE;
}

export function defaultLightSpec(kind: LightKind): LightSpec {
  const k = lightKindInfo(kind);
  return { kind, lumen: k.lumen, kelvin: 2700, color: null, beamAngle: k.beam, pitch: k.pitch, yaw: 0, castShadow: kind !== 'strip' && kind !== 'indirect', on: true, length: kind === 'strip' ? 2 : 0 };
}

export function defaultSun(): SunSettings {
  return { enabled: true, northAngle: 0, date: '2027-06-21', time: '14:00', latitude: 52.1, longitude: 5.1, sky: 'sunny', strength: 1 };
}

// ── Validatie ─────────────────────────────────────────────────────────
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const num = (x: unknown, d: number, lo = -Infinity, hi = Infinity) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d);
const str = (x: unknown, d: string) => (typeof x === 'string' ? x : d);

export function checkLightSpec(x: unknown): LightSpec {
  const kind = LIGHT_KINDS.some((k) => k.id === (isObj(x) ? x.kind : null)) ? ((x as Record<string, unknown>).kind as LightKind) : 'pendant';
  const d = defaultLightSpec(kind);
  if (!isObj(x)) return d;
  return {
    kind,
    lumen: num(x.lumen, d.lumen, 0, 20000),
    kelvin: num(x.kelvin, d.kelvin, 1800, 6500),
    color: typeof x.color === 'string' && /^#[0-9a-f]{6}$/i.test(x.color) ? x.color : null,
    beamAngle: num(x.beamAngle, d.beamAngle, 5, 170),
    pitch: num(x.pitch, d.pitch, -90, 90),
    yaw: num(x.yaw, 0, -360, 360),
    castShadow: typeof x.castShadow === 'boolean' ? x.castShadow : d.castShadow,
    on: x.on !== false,
    length: num(x.length, d.length, 0, 20),
  };
}

export function checkLights(raw: unknown, floorIds: Set<string>): LightElement[] {
  if (!Array.isArray(raw)) return [];
  const out: LightElement[] = [];
  for (const x of raw) {
    if (!isObj(x) || typeof x.id !== 'string' || typeof x.floorId !== 'string' || !floorIds.has(x.floorId) || !isObj(x.position)) continue;
    out.push({
      id: x.id,
      name: str(x.name, 'Lamp'),
      floorId: x.floorId,
      position: { x: num(x.position.x, 0), z: num(x.position.z, 0) },
      elevation: num(x.elevation, 2, -1, 20),
      spec: checkLightSpec(x.spec),
      furnitureId: typeof x.furnitureId === 'string' ? x.furnitureId : null,
    });
  }
  return out;
}

export function checkSun(x: unknown): SunSettings {
  const d = defaultSun();
  if (!isObj(x)) return d;
  return {
    enabled: x.enabled !== false,
    northAngle: num(x.northAngle, 0, -360, 360),
    date: typeof x.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.date) ? x.date : d.date,
    time: typeof x.time === 'string' && /^\d{1,2}:\d{2}$/.test(x.time) ? x.time : d.time,
    latitude: num(x.latitude, d.latitude, -66, 66),
    longitude: num(x.longitude, d.longitude, -180, 180),
    sky: x.sky === 'cloudy' ? 'cloudy' : 'sunny',
    strength: num(x.strength, 1, 0, 4),
  };
}

export function checkCameras(raw: unknown, floorIds: Set<string>): SavedCamera[] {
  if (!Array.isArray(raw)) return [];
  const out: SavedCamera[] = [];
  for (const x of raw) {
    if (!isObj(x) || typeof x.id !== 'string' || !Array.isArray(x.position) || x.position.length !== 3) continue;
    const floorId = typeof x.floorId === 'string' && floorIds.has(x.floorId) ? x.floorId : [...floorIds][0];
    out.push({
      id: x.id,
      name: str(x.name, 'Camera'),
      floorId,
      position: [num(x.position[0], 0), num(x.position[1], 1.6), num(x.position[2], 0)],
      yaw: num(x.yaw, 0, -720, 720),
      pitch: num(x.pitch, 0, -89, 89),
      focalLength: num(x.focalLength, 24, 10, 200),
      aspect: CAMERA_ASPECTS.some((a) => a.id === x.aspect) ? (x.aspect as CameraAspect) : 'viewport',
      verticalCorrection: x.verticalCorrection === true,
    });
  }
  return out;
}

/**
 * Werkelijke positie van een lamp. Bij een gekoppelde lamp zijn positie en hoogte relatief
 * ten opzichte van het meubel (gedraaid mee met het meubel).
 */
export function resolveLight(
  light: LightElement,
  furniture: Map<string, { position: Vec2; elevation: number; rotation: number; floorId: string }>,
): { position: Vec2; elevation: number; yaw: number; floorId: string } | null {
  if (!light.furnitureId) return { position: light.position, elevation: light.elevation, yaw: light.spec.yaw, floorId: light.floorId };
  const f = furniture.get(light.furnitureId);
  if (!f) return null;
  const c = Math.cos(f.rotation);
  const s = Math.sin(f.rotation);
  // Zelfde draairichting als meubels (rotatie om de y-as).
  const x = light.position.x * c + light.position.z * s;
  const z = -light.position.x * s + light.position.z * c;
  return { position: { x: f.position.x + x, z: f.position.z + z }, elevation: f.elevation + light.elevation, yaw: light.spec.yaw - (f.rotation * 180) / Math.PI, floorId: f.floorId };
}

/**
 * Automatische witbalans zoals een camera die half meegaat met het licht: het gewogen gemiddelde
 * van de kleurtemperatuur van daglicht en lampen, voor de helft gecompenseerd. Warm licht blijft
 * zo warm, maar wordt niet oranjebruin.
 */
export function autoWhiteBalance(lights: LightElement[], daylight: number): number {
  let w = daylight * 6000;
  let k = daylight * 6000 * 6000;
  for (const l of lights) {
    if (!l.spec.on || l.spec.color) continue;
    w += l.spec.lumen;
    k += l.spec.lumen * l.spec.kelvin;
  }
  const avg = w > 0 ? k / w : 6500;
  return Math.round(6500 - (6500 - avg) * 0.5);
}
