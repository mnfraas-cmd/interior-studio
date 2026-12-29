/**
 * Kleurtemperatuur (Kelvin) naar lineaire RGB (0..1), genormaliseerd op de helderste component.
 * Benadering van het zwartlichaamspectrum (Tanner Helland), nauwkeurig genoeg voor 1000–12000 K.
 */
export function kelvinToRgb(kelvin: number): [number, number, number] {
  const t = Math.min(12000, Math.max(1000, kelvin)) / 100;
  let r: number;
  let g: number;
  let b: number;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * (t - 60) ** -0.1332047592;
    g = 288.1221695283 * (t - 60) ** -0.0755148492;
    b = 255;
  }
  const c = (v: number) => Math.min(255, Math.max(0, v)) / 255;
  // sRGB → lineair, zodat Three.js (lineaire werkruimte) de juiste kleur toont.
  const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const rgb: [number, number, number] = [lin(c(r)), lin(c(g)), lin(c(b))];
  const m = Math.max(...rgb);
  return [rgb[0] / m, rgb[1] / m, rgb[2] / m];
}

export function kelvinToHex(kelvin: number): string {
  const enc = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
  return '#' + kelvinToRgb(kelvin).map((v) => Math.round(enc(v) * 255).toString(16).padStart(2, '0')).join('');
}
