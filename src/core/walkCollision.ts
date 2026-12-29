import type { OpeningElement, Vec2, WallElement } from '../model/types';

export interface Blocker {
  a: Vec2;
  b: Vec2;
  /** Halve wanddikte. */
  half: number;
}

/**
 * Muren als botsingsobjecten voor het rondlopen. Deuren en doorgangen (vanaf de vloer)
 * zijn openingen waar je doorheen kunt; ramen niet.
 */
export function wallBlockers(walls: WallElement[], openings: OpeningElement[]): Blocker[] {
  const out: Blocker[] = [];
  for (const w of walls) {
    const len = Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z);
    if (len < 1e-6) continue;
    const d = { x: (w.b.x - w.a.x) / len, z: (w.b.z - w.a.z) / len };
    const gaps = openings
      .filter((o) => o.wallId === w.id && o.kind !== 'window' && o.sill < 0.3 && o.height > 1.7)
      .map((o) => [o.offset - o.width / 2, o.offset + o.width / 2] as [number, number])
      .sort((p, q) => p[0] - q[0]);
    let t = 0;
    const push = (t0: number, t1: number) => {
      if (t1 - t0 > 1e-4) out.push({ a: { x: w.a.x + d.x * t0, z: w.a.z + d.z * t0 }, b: { x: w.a.x + d.x * t1, z: w.a.z + d.z * t1 }, half: w.thickness / 2 });
    };
    for (const [g0, g1] of gaps) {
      push(t, Math.max(t, g0));
      t = Math.max(t, g1);
    }
    push(t, len);
  }
  return out;
}

/** Schuift een positie uit alle muren (cirkel met straal `radius`). Glijdt langs muren. */
export function resolveCollision(p: Vec2, blockers: Blocker[], radius = 0.25): Vec2 {
  let x = p.x;
  let z = p.z;
  for (let iter = 0; iter < 4; iter += 1) {
    let moved = false;
    for (const b of blockers) {
      const abx = b.b.x - b.a.x;
      const abz = b.b.z - b.a.z;
      const l2 = abx * abx + abz * abz;
      const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - b.a.x) * abx + (z - b.a.z) * abz) / l2)) : 0;
      const cx = b.a.x + abx * t;
      const cz = b.a.z + abz * t;
      const dx = x - cx;
      const dz = z - cz;
      const dist = Math.hypot(dx, dz);
      const min = b.half + radius;
      if (dist < min) {
        if (dist < 1e-9) {
          // Precies op de hartlijn: naar links van de muur.
          const n = { x: -abz / Math.sqrt(l2), z: abx / Math.sqrt(l2) };
          x = cx + n.x * min;
          z = cz + n.z * min;
        } else {
          x = cx + (dx / dist) * min;
          z = cz + (dz / dist) * min;
        }
        moved = true;
      }
    }
    if (!moved) break;
  }
  return { x, z };
}
