import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/**
 * Zet een afbeelding of PDF-pagina om naar een PNG/JPG-afbeelding die als
 * onderlegger kan dienen. PDF's worden in de browser gerenderd met pdf.js.
 */

export const MAX_UNDERLAY_PIXELS = 4096;

export interface RasterResult {
  blob: Blob;
  width: number;
  height: number;
  mimeType: string;
}

export async function pdfPageCount(file: Blob): Promise<number> {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const n = doc.numPages;
  await doc.destroy();
  return n;
}

export async function renderPdfPage(file: Blob, pageNumber: number): Promise<RasterResult> {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  try {
    const page = await doc.getPage(pageNumber);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(4, MAX_UNDERLAY_PIXELS / Math.max(base.width, base.height));
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Renderen mislukt'))), 'image/png'));
    return { blob, width: canvas.width, height: canvas.height, mimeType: 'image/png' };
  } finally {
    await doc.destroy();
  }
}

export async function readImage(file: Blob): Promise<RasterResult> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Deze afbeelding kon niet worden gelezen.'));
      i.src = url;
    });
    return { blob: file, width: img.naturalWidth, height: img.naturalHeight, mimeType: file.type || 'image/png' };
  } finally {
    URL.revokeObjectURL(url);
  }
}
