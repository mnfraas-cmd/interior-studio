/**
 * Eenheden. Intern rekent Interior Studio altijd in meters.
 * De interface toont en accepteert millimeters, centimeters of meters.
 */

export type LengthUnit = 'mm' | 'cm' | 'm';

export const UNIT_FACTORS: Record<LengthUnit, number> = {
  mm: 0.001,
  cm: 0.01,
  m: 1,
};

export const UNIT_LABELS: Record<LengthUnit, string> = {
  mm: 'Millimeter',
  cm: 'Centimeter',
  m: 'Meter',
};

/** Aantal decimalen dat we tonen per eenheid (0,1 mm nauwkeurig). */
const DISPLAY_DECIMALS: Record<LengthUnit, number> = {
  mm: 1,
  cm: 2,
  m: 4,
};

export function toUnit(meters: number, unit: LengthUnit): number {
  return meters / UNIT_FACTORS[unit];
}

export function fromUnit(value: number, unit: LengthUnit): number {
  return value * UNIT_FACTORS[unit];
}

/** Rondt af op 0,1 mm om drijvende-kommaruis (0,30000000004) te voorkomen. */
export function roundMeters(meters: number): number {
  return Math.round(meters * 10000) / 10000;
}

/** Getal als Nederlandse notatie, zonder overbodige nullen. */
export function formatNumber(value: number, maxDecimals: number): string {
  const factor = 10 ** maxDecimals;
  const rounded = Math.round(value * factor) / factor;
  return rounded.toLocaleString('nl-NL', {
    maximumFractionDigits: maxDecimals,
    useGrouping: false,
  });
}

export function formatLength(meters: number, unit: LengthUnit, withUnit = true): string {
  const text = formatNumber(toUnit(meters, unit), DISPLAY_DECIMALS[unit]);
  return withUnit ? `${text} ${unit}` : text;
}

/**
 * Leest invoer zoals "120", "120 cm", "1,2m", "1.200 mm" of "2,5".
 * Zonder eenheid geldt de huidige interface-eenheid.
 * Geeft de lengte in meters terug, of null als de invoer ongeldig is.
 */
export function parseLength(input: string, defaultUnit: LengthUnit): number | null {
  const trimmed = input.trim().toLowerCase().replace(/\s+/g, '');
  if (trimmed === '') return null;

  const match = trimmed.match(/^(-?[\d.,]+)(mm|cm|m)?$/);
  if (!match) return null;

  const unit = (match[2] as LengthUnit | undefined) ?? defaultUnit;
  let numeric = match[1];

  // Nederlandse notatie: komma is decimaalteken. Een punt is alleen een
  // decimaalteken als er geen komma staat en het geen duizendtal-scheiding lijkt.
  if (numeric.includes(',')) {
    numeric = numeric.replace(/\./g, '').replace(',', '.');
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(numeric)) {
    numeric = numeric.replace(/\./g, '');
  }

  if ((numeric.match(/\./g) ?? []).length > 1) return null;
  const value = Number(numeric);
  if (!Number.isFinite(value)) return null;

  return roundMeters(fromUnit(value, unit));
}

/** Rondt een waarde af op het dichtstbijzijnde veelvoud van `step`. */
export function snapTo(value: number, step: number): number {
  if (step <= 0) return value;
  return roundMeters(Math.round(value / step) * step);
}
