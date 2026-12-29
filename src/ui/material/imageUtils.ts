import type { Pixels } from '../../core/textureProcess';
import { getAssetUrl } from '../../persistence/assetCache';

/** Hulpfuncties rond canvas: afbeeldingen inlezen als pixels en terug naar een bestand. */

export async function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('De afbeelding kon niet worden gelezen.'));
    img.src = url;
  });
}

/** Leest een opgeslagen afbeelding als pixels, verkleind tot `max` pixels aan de langste zijde. */
export async function assetPixels(assetId: string, max = 4096): Promise<Pixels & { image: HTMLImageElement }> {
  const url = await getAssetUrl(assetId);
  if (!url) throw new Error('De afbeelding ontbreekt in de lokale opslag.');
  const image = await loadImage(url);
  const s = Math.min(1, max / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * s));
  const height = Math.max(1, Math.round(image.naturalHeight * s));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0, width, height);
  const data = ctx.getImageData(0, 0, width, height).data;
  return { width, height, data, image };
}

export function pixelsToCanvas(p: Pixels): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = p.width;
  canvas.height = p.height;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(p.width, p.height);
  img.data.set(p.data);
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** PNG voor kleine of transparante texturen, anders JPEG (kleiner, prima voor foto's). */
export function canvasToBlob(canvas: HTMLCanvasElement, preferPng = false): Promise<Blob> {
  const png = preferPng || canvas.width * canvas.height <= 1024 * 1024;
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Opslaan van de textuur mislukt.'))), png ? 'image/png' : 'image/jpeg', 0.92),
  );
}

export async function imageSize(file: Blob): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    return { width: img.naturalWidth, height: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp';
export const isImageFile = (f: File) => /^image\/(png|jpeg|webp)$/.test(f.type);
