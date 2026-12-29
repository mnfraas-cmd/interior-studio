/**
 * Zonnestand (NOAA-benadering, nauwkeurig tot ongeveer een halve graad) voor daglicht.
 * Tijd is de kloktijd in Nederland: CET (UTC+1) in de winter, CEST (UTC+2) in de zomer.
 */

export interface SunPosition {
  /** Hoogte boven de horizon in graden (negatief = onder de horizon). */
  elevation: number;
  /** Azimut in graden vanaf het noorden, met de klok mee (90 = oost, 180 = zuid). */
  azimuth: number;
}

const rad = Math.PI / 180;

/** Laatste zondag van een maand (voor zomertijd). */
function lastSunday(year: number, month: number): number {
  const d = new Date(Date.UTC(year, month + 1, 0));
  return d.getUTCDate() - d.getUTCDay();
}

/** Is het zomertijd op deze datum (Europese regel: laatste zondag maart t/m laatste zondag oktober)? */
export function isSummerTime(year: number, month: number, day: number): boolean {
  if (month < 2 || month > 9) return false;
  if (month > 2 && month < 9) return true;
  if (month === 2) return day >= lastSunday(year, 2);
  return day < lastSunday(year, 9);
}

/**
 * @param date 'JJJJ-MM-DD'
 * @param time 'UU:MM' (kloktijd)
 * @param latitude breedtegraad (NL ≈ 52,1)
 * @param longitude lengtegraad (NL ≈ 5,1)
 */
export function sunPosition(date: string, time: string, latitude = 52.1, longitude = 5.1): SunPosition {
  const [y, mo, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const offset = isSummerTime(y, mo - 1, d) ? 2 : 1;
  const utcMinutes = hh * 60 + mm - offset * 60;
  const dayStart = Date.UTC(y, mo - 1, d);
  const jd = dayStart / 86400000 + 2440587.5 + utcMinutes / 1440;
  const T = (jd - 2451545) / 36525;
  const L0 = (280.46646 + T * (36000.76983 + 0.0003032 * T)) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const C = Math.sin(M * rad) * (1.914602 - T * (0.004817 + 0.000014 * T)) + Math.sin(2 * M * rad) * (0.019993 - 0.000101 * T) + Math.sin(3 * M * rad) * 0.000289;
  const trueLong = L0 + C;
  const omega = 125.04 - 1934.136 * T;
  const lambda = trueLong - 0.00569 - 0.00478 * Math.sin(omega * rad);
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * rad);
  const decl = Math.asin(Math.sin(eps * rad) * Math.sin(lambda * rad));
  const yv = Math.tan((eps / 2) * rad) ** 2;
  const eqTime = 4 * (yv * Math.sin(2 * L0 * rad) - 2 * e * Math.sin(M * rad) + 4 * e * yv * Math.sin(M * rad) * Math.cos(2 * L0 * rad) - 0.5 * yv * yv * Math.sin(4 * L0 * rad) - 1.25 * e * e * Math.sin(2 * M * rad)) / rad;
  const trueSolar = (((utcMinutes + eqTime + 4 * longitude) % 1440) + 1440) % 1440;
  const hourAngle = trueSolar / 4 < 0 ? trueSolar / 4 + 180 : trueSolar / 4 - 180;
  const lat = latitude * rad;
  const cosZen = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(hourAngle * rad);
  const zenith = Math.acos(Math.min(1, Math.max(-1, cosZen)));
  const elevation = 90 - zenith / rad;
  let azimuth = Math.atan2(Math.sin(hourAngle * rad), Math.cos(hourAngle * rad) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat)) / rad + 180;
  azimuth = ((azimuth % 360) + 360) % 360;
  return { elevation, azimuth };
}

/**
 * Richting náár de zon in de plattegrond (x naar rechts, z naar beneden op het scherm, y omhoog).
 * `northAngle`: richting van het noorden in de plattegrond, in graden met de klok mee vanaf
 * 'boven' op het scherm (0 = noorden is boven).
 */
export function sunDirection(sun: SunPosition, northAngle: number): [number, number, number] {
  const az = (sun.azimuth + northAngle) * rad;
  const el = sun.elevation * rad;
  const h = Math.cos(el);
  // Azimut 0 = 'boven' op het scherm = −z; met de klok mee naar +x.
  return [Math.sin(az) * h, Math.sin(el), -Math.cos(az) * h];
}
