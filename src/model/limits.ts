/** Grenzen die we bij invoer bewaken, in meters. */
export const LIMITS = {
  minSize: 0.01,
  maxSize: 100,
  minWallThickness: 0.01,
  maxWallThickness: 1,
  maxCoordinate: 500,
} as const;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
