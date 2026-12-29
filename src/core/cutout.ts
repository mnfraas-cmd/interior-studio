import type { Pixels } from './textureProcess';

/**
 * Achtergrond verwijderen, lokaal en zonder AI (fase 7): vulling vanaf de randen met de
 * achtergrondkleur. Werkt goed bij productfoto's op een egale (witte, grijze of gekleurde)
 * achtergrond; bij een drukke achtergrond meldt `uniform` dat het resultaat onbetrouwbaar is.
 */

export interface CutoutResult {
  pixels: Pixels;
  /** Aandeel dat transparant is geworden. */
  removed: number;
  /** Was de rand van de foto egaal genoeg om de achtergrond te herkennen? */
  uniform: boolean;
  background: [number, number, number];
}

export function removeBackground(p: Pixels, tolerance = 34): CutoutResult {
  const { width: W, height: H, data } = p;
  const border: number[][] = [];
  for (let x = 0; x < W; x += 1) border.push([x, 0], [x, H - 1]);
  for (let y = 1; y < H - 1; y += 1) border.push([0, y], [W - 1, y]);
  const cols = border.map(([x, y]) => {
    const i = (y * W + x) * 4;
    return [data[i], data[i + 1], data[i + 2]];
  });
  const med = (c: number) => {
    const v = cols.map((x) => x[c]).sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)];
  };
  const bg: [number, number, number] = [med(0), med(1), med(2)];
  const dist = (i: number) => Math.hypot(data[i] - bg[0], data[i + 1] - bg[1], data[i + 2] - bg[2]);
  const near = cols.filter((c) => Math.hypot(c[0] - bg[0], c[1] - bg[1], c[2] - bg[2]) < tolerance).length / cols.length;
  const uniform = near > 0.8;

  const alpha = new Uint8ClampedArray(W * H).fill(255);
  const seen = new Uint8Array(W * H);
  const stack: number[] = [];
  for (const [x, y] of border) {
    const k = y * W + x;
    if (!seen[k] && dist(k * 4) < tolerance) {
      seen[k] = 1;
      stack.push(k);
    }
  }
  while (stack.length) {
    const k = stack.pop()!;
    alpha[k] = 0;
    const x = k % W;
    const y = (k - x) / W;
    const nb = [x > 0 ? k - 1 : -1, x < W - 1 ? k + 1 : -1, y > 0 ? k - W : -1, y < H - 1 ? k + W : -1];
    for (const n of nb) {
      if (n < 0 || seen[n]) continue;
      seen[n] = 1;
      if (dist(n * 4) < tolerance) stack.push(n);
    }
  }
  // Zachte rand: pixels naast de achtergrond half doorzichtig naar gelang hun gelijkenis.
  const out = new Uint8ClampedArray(data);
  let removed = 0;
  for (let k = 0; k < W * H; k += 1) {
    let a = alpha[k];
    if (a === 255) {
      const x = k % W;
      const y = (k - x) / W;
      const edge = (x > 0 && alpha[k - 1] === 0) || (x < W - 1 && alpha[k + 1] === 0) || (y > 0 && alpha[k - W] === 0) || (y < H - 1 && alpha[k + W] === 0);
      if (edge) a = Math.round(255 * Math.min(1, dist(k * 4) / (tolerance * 2)));
    } else removed += 1;
    out[k * 4 + 3] = Math.min(out[k * 4 + 3], a);
  }
  return { pixels: { width: W, height: H, data: out }, removed: removed / (W * H), uniform, background: bg };
}
