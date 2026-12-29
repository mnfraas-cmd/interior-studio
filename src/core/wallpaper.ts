import type { Material, WallpaperSpec } from '../model/materials';
import { hash2 } from './patterns';

/**
 * Behang op ware grootte.
 *
 * Coördinaten op een wandvlak: x in meters vanaf de linkerrand van het vlak (zoals de kijker
 * het ziet), y in meters vanaf de vloer. Deze functies zijn de referentie voor de shader in
 * viewport/surfaceShader.ts: dezelfde formules, zodat tests aantonen wat je in 3D ziet.
 *
 * Banen beginnen op `stripStart` en zijn `rollWidth` breed. Bij een verspringende aanzet
 * schuift baan k het patroon k × `offset` omhoog (modulo het rapport): per baan, niet als
 * globale verschuiving van de muur.
 */

export interface WallpaperParams {
  /** Werkelijke maat van één textuurherhaling. */
  texWidth: number;
  texHeight: number;
  rollWidth: number;
  match: WallpaperSpec['match'];
  offset: number;
  kind: WallpaperSpec['kind'];
  direction: WallpaperSpec['direction'];
  /** Positie van de eerste naad op het vlak (x). */
  stripStart: number;
  /** Verticale patroonpositie. */
  offsetV: number;
  /** Extra horizontale patroonverschuiving binnen de baan (zelden nodig). */
  offsetU: number;
  /** Startwaarde voor vrije aanzet. */
  seed: number;
}

/** Banen en hun naden op een vlak van breedte `width`. */
export function stripIndex(x: number, p: Pick<WallpaperParams, 'stripStart' | 'rollWidth'>): number {
  return Math.floor((x - p.stripStart) / p.rollWidth + 1e-9);
}

/** Verticale verspringing (meters) van baan k ten opzichte van baan 0. */
export function stripDrop(k: number, p: Pick<WallpaperParams, 'match' | 'offset' | 'texHeight' | 'seed'>): number {
  if (p.match === 'offset') return k * p.offset;
  if (p.match === 'free') return hash2(k, 3, p.seed) * p.texHeight;
  return 0;
}

const fract = (v: number) => v - Math.floor(v);

/**
 * Welke plek in de textuur (0..1) hoort bij punt (x, y) op het vlak?
 * Geeft null bij een niet-herhalend paneel buiten de afbeelding.
 */
export function wallpaperSample(xIn: number, yIn: number, p: WallpaperParams): { u: number; v: number; strip: number } | null {
  // Bij liggend behang (draairichting horizontaal) lopen de banen horizontaal.
  const [x, y] = p.direction === 'horizontal' ? [yIn, xIn] : [xIn, yIn];
  const k = stripIndex(x, p);
  const seam = p.stripStart + k * p.rollWidth;
  const localX = x - seam - p.offsetU;
  const yy = y - p.offsetV + stripDrop(k, p);
  const u = localX / p.texWidth;
  const v = yy / p.texHeight;
  if (p.kind === 'panel') {
    if (u < 0 || u > 1 || v < 0 || v > 1) return null;
    return { u, v, strip: k };
  }
  return { u: fract(u), v: fract(v), strip: k };
}

export interface Strip {
  index: number;
  /** Linker- en rechterrand op het vlak (afgekapt op het vlak). */
  x0: number;
  x1: number;
  /** Volledige baan? Zo niet, dan is ze in de breedte op maat gesneden. */
  full: boolean;
}

/** Baanverdeling over een vlak van breedte `width`. */
export function stripLayout(width: number, rollWidth: number, stripStart: number): Strip[] {
  if (!(rollWidth > 0) || !(width > 0)) return [];
  const first = Math.floor((0 - stripStart) / rollWidth + 1e-9);
  const strips: Strip[] = [];
  for (let k = first; ; k += 1) {
    const a = stripStart + k * rollWidth;
    const b = a + rollWidth;
    if (a >= width - 1e-9) break;
    const x0 = Math.max(0, a);
    const x1 = Math.min(width, b);
    if (x1 - x0 > 1e-6) strips.push({ index: k, x0, x1, full: x0 - a < 1e-6 && b - x1 < 1e-6 });
    if (strips.length > 2000) break;
  }
  return strips;
}

/** Bouwt de behangparameters uit een materiaal en een vlakafwerking. Null als maten ontbreken. */
export function wallpaperParams(
  m: Material,
  finish: { stripStart?: number; offsetU: number; offsetV: number },
): WallpaperParams | null {
  const w = m.wallpaper;
  const tex = m.texture;
  if (!w || !tex || !tex.width || !tex.height) return null;
  const rollWidth = w.rollWidth ?? (w.kind === 'strip' ? tex.width : null);
  if (!rollWidth) return null;
  return {
    texWidth: tex.width,
    texHeight: tex.height,
    rollWidth,
    match: w.match,
    offset: w.offset,
    kind: w.kind,
    direction: w.direction,
    stripStart: finish.stripStart ?? 0,
    offsetV: finish.offsetV,
    offsetU: finish.offsetU,
    seed: 17,
  };
}

/** Fotobehang: positie in de afbeelding, of null buiten het fotobehang. */
export function muralSample(
  x: number,
  y: number,
  spec: { totalWidth: number; totalHeight: number },
  place: { muralX: number; muralY: number; muralScale: number },
): { u: number; v: number } | null {
  const w = spec.totalWidth * place.muralScale;
  const h = spec.totalHeight * place.muralScale;
  const u = (x - place.muralX) / w;
  const v = (y - place.muralY) / h;
  if (u < 0 || u > 1 || v < 0 || v > 1) return null;
  return { u, v };
}

/** Paneelverdeling van fotobehang (x-posities van de naden op het vlak). */
export function muralPanels(
  spec: { totalWidth: number; panelWidth: number | null },
  place: { muralX: number; muralScale: number },
): number[] {
  if (!spec.panelWidth) return [];
  const pw = spec.panelWidth * place.muralScale;
  const n = Math.round((spec.totalWidth * place.muralScale) / pw);
  const seams: number[] = [];
  for (let i = 0; i <= Math.max(1, n); i += 1) seams.push(place.muralX + Math.min(i * pw, spec.totalWidth * place.muralScale));
  return [...new Set(seams.map((s) => Math.round(s * 1e6) / 1e6))];
}

/**
 * Controleert of de fysieke textuurmaat past bij de opgegeven behangmaten.
 * Geeft duidelijke waarschuwingen in plaats van stilzwijgend iets aan te passen.
 */
export function wallpaperChecks(m: Material): string[] {
  const w = m.wallpaper;
  const t = m.texture;
  if (!w || m.category !== 'wallpaper') return [];
  const out: string[] = [];
  const cm = (v: number) => `${(Math.round(v * 1000) / 10).toLocaleString('nl-NL')} cm`;
  const multiple = (a: number, b: number) => {
    const r = a / b;
    return Math.abs(r - Math.round(r)) * b < 0.0005 || Math.abs(r - Math.round(r)) < 0.005;
  };
  if (!t) return w.kind === 'pattern' ? ['Er is nog geen textuur: het behang wordt als effen kleur getoond.'] : [];
  if (!t.width || !t.height) return ['De werkelijke maat van de textuur ontbreekt: de textuur wordt niet getoond.'];
  if (!w.rollWidth && w.kind !== 'strip') out.push('De rolbreedte ontbreekt: er worden geen banen getoond en de calculator kan niet rekenen.');
  if (w.kind === 'pattern') {
    if (w.patternRepeat && w.match !== 'free' && !(t.height >= w.patternRepeat - 0.0005 && multiple(t.height, w.patternRepeat))) {
      out.push(`De textuurhoogte (${cm(t.height)}) is geen veelvoud van het rapport (${cm(w.patternRepeat)}). In beeld herhaalt het patroon zich dan om de ${cm(t.height)}, niet om de ${cm(w.patternRepeat)}.`);
    }
    if (w.horizontalRepeat && !multiple(t.width, w.horizontalRepeat)) out.push(`De textuurbreedte (${cm(t.width)}) is geen veelvoud van de horizontale herhaling (${cm(w.horizontalRepeat)}).`);
    if (w.rollWidth && !multiple(w.rollWidth, t.width)) out.push(`De rolbreedte (${cm(w.rollWidth)}) is geen veelvoud van de textuurbreedte (${cm(t.width)}): op de naden sluit het patroon dan niet aan.`);
    if (w.match === 'offset' && w.offset <= 0) out.push('Verspringende aanzet zonder verspringing: vul de verspringing in (vaak een half rapport).');
    if (w.match === 'offset' && w.patternRepeat && w.offset > w.patternRepeat + 0.0005) out.push(`De verspringing (${cm(w.offset)}) is groter dan het rapport (${cm(w.patternRepeat)}).`);
  }
  if (w.kind === 'strip' && w.rollWidth && Math.abs(t.width - w.rollWidth) > 0.001) out.push(`Bij een afbeelding van één baan hoort de textuurbreedte (${cm(t.width)}) gelijk te zijn aan de rolbreedte (${cm(w.rollWidth)}).`);
  const stretch = t.pixelWidth / t.pixelHeight / (t.width / t.height) - 1;
  if (Math.abs(stretch) > 0.03) out.push(`De afbeelding wordt ${Math.round(Math.abs(stretch) * 100)}% ${stretch > 0 ? 'in de hoogte' : 'in de breedte'} uitgerekt: de verhouding van de pixels past niet bij de opgegeven maat. Controleer de maat of de uitsnede.`);
  return out;
}
