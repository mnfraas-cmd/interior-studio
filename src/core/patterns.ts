import type { LayoutPattern, LayoutSpec } from '../model/materials';

/**
 * Tegel- en plankpatronen, per punt berekend.
 *
 * Dezelfde rekenregels staan in de shader (viewport/patternShader.ts), zodat wat je
 * in 3D ziet, de calculator en de voorvertoning exact overeenkomen. Alles in meters.
 * Variatie gebruikt een vaste startwaarde (seed): het patroon is reproduceerbaar en
 * verandert niet bij een volgende weergave.
 */

export interface Cell {
  /** Unieke celcoördinaat (voor variatie). */
  id: [number, number];
  /** Positie binnen de tegel of plank: along = langs de lengte, across = langs de breedte (meters). */
  along: number;
  across: number;
  /** Afstand tot de dichtstbijzijnde rand van de eenheid (voor vellingkanten). */
  edge: number;
  joint: boolean;
  /** Ligt de eenheid in de 'andere' richting (visgraat, Hongaarse punt)? */
  turned: boolean;
}

/** Reproduceerbare pseudo-willekeur 0..1 op basis van twee gehele getallen en een seed. */
export function hash2(a: number, b: number, seed: number): number {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Visgraat vereist dat (lengte + voeg) een veelvoud is van (breedte + voeg). Geeft het gebruikte aantal en de lengte. */
export function herringboneRatio(spec: Pick<LayoutSpec, 'width' | 'length' | 'joint'>): { n: number; effectiveLength: number } {
  const wp = spec.width + spec.joint;
  const n = Math.max(1, Math.round((spec.length + spec.joint) / wp));
  return { n, effectiveLength: Math.round((n * wp - spec.joint) * 1e6) / 1e6 };
}

export function rotatePoint(x: number, y: number, angle: number): [number, number] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [x * c - y * s, x * s + y * c];
}

const mod = (a: number, b: number) => a - b * Math.floor(a / b);

function grid(x: number, y: number, spec: LayoutSpec, rowShift: (row: number) => number): Cell {
  const pl = spec.length + spec.joint;
  const pw = spec.width + spec.joint;
  const row = Math.floor(y / pw);
  const xs = x + rowShift(row);
  const col = Math.floor(xs / pl);
  const along = xs - col * pl;
  const across = y - row * pw;
  const joint = along > spec.length || across > spec.width;
  return { id: [col, row], along, across, edge: Math.min(along, spec.length - along, across, spec.width - across), joint, turned: false };
}

/** In welke tegel of plank ligt punt (x, y) van het oppervlak? */
export function cellAt(xIn: number, yIn: number, spec: LayoutSpec): Cell {
  const pattern: LayoutPattern = spec.pattern;
  const extra = pattern === 'diagonal' ? Math.PI / 4 : 0;
  const [x, y] = rotatePoint(xIn, yIn, -(spec.angle + extra));
  const pl = spec.length + spec.joint;

  switch (pattern) {
    case 'half':
      return grid(x, y, spec, (row) => (mod(row, 2) === 1 ? pl / 2 : 0));
    case 'random':
      return grid(x, y, spec, (row) => hash2(row, 7, spec.seed) * pl);
    case 'herringbone': {
      const wp = spec.width + spec.joint;
      const { n } = herringboneRatio(spec);
      // In eenheden van (breedte + voeg). Rooster: a·(1,1) + b·(n,−n); per roosterpunt een liggende
      // plank [0,n)×[0,1) en een staande plank [0,1)×[1,1+n).
      const X = x / wp;
      const Y = y / wp;
      const b0 = Math.floor((X - Y) / (2 * n));
      const len = n * wp - spec.joint;
      for (let db = -1; db <= 1; db += 1) {
        const bb = b0 + db;
        // Liggende plank: ly = Y − a + b·n ∈ [0, 1) ⇒ a = floor(Y + b·n)
        const ah = Math.floor(Y + bb * n);
        const hx = X - (ah + bb * n);
        const hy = Y - (ah - bb * n);
        if (hx >= 0 && hx < n && hy >= 0 && hy < 1) {
          const along = hx * wp;
          const across = hy * wp;
          return { id: [ah * 2, bb], along, across, edge: Math.min(along, len - along, across, spec.width - across), joint: along > len || across > spec.width, turned: false };
        }
        // Staande plank: lx = X − a − b·n ∈ [0, 1) ⇒ a = floor(X − b·n)
        const av = Math.floor(X - bb * n);
        const vx = X - (av + bb * n);
        const vy = Y - (av - bb * n) - 1;
        if (vx >= 0 && vx < 1 && vy >= 0 && vy < n) {
          const along = vy * wp;
          const across = vx * wp;
          return { id: [av * 2 + 1, bb], along, across, edge: Math.min(along, len - along, across, spec.width - across), joint: along > len || across > spec.width, turned: true };
        }
      }
      return { id: [0, 0], along: 0, across: 0, edge: 0, joint: true, turned: false };
    }
    case 'basket': {
      // Blokverband: vierkante blokken van n planken naast elkaar, om en om liggend en staand.
      const wp = spec.width + spec.joint;
      const { n } = herringboneRatio(spec);
      const X = x / wp;
      const Y = y / wp;
      const bx = Math.floor(X / n);
      const by = Math.floor(Y / n);
      const lx = X - bx * n;
      const ly = Y - by * n;
      const turned = mod(bx + by, 2) === 1;
      const a = turned ? ly : lx;
      const c = turned ? lx : ly;
      const k = Math.floor(c);
      const len = n * wp - spec.joint;
      const along = a * wp;
      const across = (c - k) * wp;
      return { id: [bx * 97 + k, by], along, across, edge: Math.min(along, len - along, across, spec.width - across), joint: along > len || across > spec.width, turned };
    }
    case 'chevron': {
      // Hongaarse punt: planken onder 45° die in kolommen tegen elkaar komen.
      const s2 = Math.SQRT1_2;
      const colW = spec.length * s2;
      const col = Math.floor(x / colW);
      const lx = x - col * colW;
      const t = mod(col, 2) === 0 ? lx : colW - lx;
      const yy = y - t;
      const rowPitch = (spec.width + spec.joint) / s2;
      const row = Math.floor(yy / rowPitch);
      const across = (yy - row * rowPitch) * s2;
      const along = t / s2;
      const joint = across > spec.width || lx < spec.joint / 2 || lx > colW - spec.joint / 2;
      return { id: [col, row], along, across, edge: Math.min(along, spec.length - along, across, spec.width - across), joint, turned: mod(col, 2) === 1 };
    }
    default:
      return grid(x, y, spec, () => 0);
  }
}

/**
 * Waarschuwingen bij een legpatroon. Maten worden nooit stilzwijgend aangepast: als een
 * patroon een andere verhouding nodig heeft, staat hier wat er gebeurt.
 */
export function patternWarnings(spec: LayoutSpec): string[] {
  const out: string[] = [];
  if (!(spec.width > 0 && spec.length > 0)) return ['Vul de breedte en lengte in.'];
  const ratio = (spec.length + spec.joint) / (spec.width + spec.joint);
  if (spec.pattern === 'herringbone' || spec.pattern === 'basket') {
    const { n, effectiveLength } = herringboneRatio(spec);
    const name = spec.pattern === 'herringbone' ? 'Visgraat' : 'Blokverband';
    if (Math.abs(effectiveLength - spec.length) > 0.0005)
      out.push(`${name} vraagt een lengte die precies ${n} × de breedte (incl. voeg) is. Deze maat past niet: de weergave en de calculator gebruiken ${Math.round(effectiveLength * 1000)} mm in plaats van ${Math.round(spec.length * 1000)} mm. Kies een plank die voor ${name.toLowerCase()} is gemaakt, of een ander patroon.`);
    if (ratio < 2) out.push(`${name} met een verhouding kleiner dan 1 : 2 geeft geen herkenbaar patroon.`);
  }
  if (spec.pattern === 'chevron' && spec.unit === 'plank' && ratio < 3) out.push('Hongaarse punt wordt meestal gelegd met planken die minstens 3 × zo lang als breed zijn.');
  if (spec.pattern === 'chevron' && spec.unit === 'plank') out.push('Hongaarse punt vraagt planken met schuin (45°) gezaagde kopse kanten. Controleer of de gekozen plank daarvoor geschikt is.');
  if (spec.pattern === 'random' && spec.unit === 'tile') out.push('Wildverband is bedoeld voor planken.');
  if (spec.pattern === 'half' && spec.unit === 'tile' && ratio >= 2) out.push('Halfsteens bij langwerpige tegels (vanaf 1 : 2) wordt vaak afgeraden: tegels zijn zelden helemaal vlak, de randen kunnen zichtbaar verspringen. Een derde verband is gebruikelijker.');
  return out;
}

/** Kleurvariatie-factor per eenheid (rond 1), reproduceerbaar. */
export function cellShade(cell: Cell, spec: LayoutSpec): number {
  return 1 + (hash2(cell.id[0], cell.id[1], spec.seed + 11) - 0.5) * spec.colorVariation * 0.4;
}

/** Welke textuurvariant (of kleur) krijgt deze eenheid? */
export function cellVariant(cell: Cell, spec: LayoutSpec, count: number): number {
  if (count <= 1) return 0;
  return Math.min(count - 1, Math.floor(hash2(cell.id[0], cell.id[1], spec.seed + 23) * count));
}
