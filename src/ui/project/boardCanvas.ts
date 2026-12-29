import type { BoardItem, Moodboard } from '../../model/moodboard';
import { getAssetUrl } from '../../persistence/assetCache';

/**
 * Tekent een moodboard op een canvas: dezelfde opmaak als de editor, voor PNG/JPG/PDF-export,
 * miniaturen en het interieurplan.
 */

const imgCache = new Map<string, Promise<HTMLImageElement | null>>();

export function loadAssetImage(id: string): Promise<HTMLImageElement | null> {
  let p = imgCache.get(id);
  if (!p) {
    p = getAssetUrl(id).then(
      (url) =>
        new Promise<HTMLImageElement | null>((res) => {
          if (!url) return res(null);
          const i = new Image();
          i.onload = () => res(i);
          i.onerror = () => res(null);
          i.src = url;
        }),
    );
    imgCache.set(id, p);
  }
  return p;
}

export const SANS = '-apple-system, "Segoe UI", Inter, "Helvetica Neue", Helvetica, Arial, sans-serif';
export const SERIF = '"Cormorant Garamond", "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif';

export function fontOf(it: BoardItem, scale = 1): string {
  return `${it.fontWeight ?? 400} ${(it.fontSize ?? 28) * scale}px ${it.fontFamily === 'serif' ? SERIF : SANS}`;
}

/** Tekst afbreken op woorden binnen een breedte. */
export function wrapLines(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    const words = para.split(/\s+/);
    let line = '';
    for (const w of words) {
      const t = line ? `${line} ${w}` : w;
      if (ctx.measureText(t).width > width && line) {
        out.push(line);
        line = w;
      } else line = t;
    }
    out.push(line);
  }
  return out;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Labelhoogte van een kleurstaal (fractie van de hoogte). */
export const SWATCH_LABEL = 0.24;

export async function drawBoard(board: Moodboard, scale = 1): Promise<HTMLCanvasElement> {
  const c = document.createElement('canvas');
  c.width = Math.round(board.width * scale);
  c.height = Math.round(board.height * scale);
  const ctx = c.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.fillStyle = board.background;
  ctx.fillRect(0, 0, board.width, board.height);
  const images = new Map<string, HTMLImageElement | null>();
  await Promise.all(board.items.filter((i) => i.kind === 'image').map(async (i) => images.set(i.id, await loadAssetImage(i.cutoutAssetId || i.assetId!))));
  for (const it of board.items) {
    ctx.save();
    ctx.globalAlpha = it.opacity;
    ctx.translate(it.x + it.w / 2, it.y + it.h / 2);
    ctx.rotate((it.rotation * Math.PI) / 180);
    const x = -it.w / 2;
    const y = -it.h / 2;
    if (it.shadow) {
      ctx.shadowColor = 'rgba(40,30,20,0.22)';
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 8;
    }
    if (it.kind === 'image') {
      const img = images.get(it.id);
      if (img) {
        const cr = it.crop ?? { x: 0, y: 0, w: 1, h: 1 };
        if (it.radius) {
          roundRect(ctx, x, y, it.w, it.h, it.radius);
          ctx.clip();
        }
        ctx.drawImage(img, cr.x * img.naturalWidth, cr.y * img.naturalHeight, cr.w * img.naturalWidth, cr.h * img.naturalHeight, x, y, it.w, it.h);
      } else {
        ctx.fillStyle = '#e6e1d8';
        ctx.fillRect(x, y, it.w, it.h);
      }
    } else if (it.kind === 'color') {
      roundRect(ctx, x, y, it.w, it.h, it.radius ?? 0);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.shadowColor = 'transparent';
      const lh = it.label ? it.h * SWATCH_LABEL : 0;
      ctx.save();
      roundRect(ctx, x, y, it.w, it.h, it.radius ?? 0);
      ctx.clip();
      ctx.fillStyle = it.fill ?? '#cccccc';
      ctx.fillRect(x, y, it.w, it.h - lh);
      ctx.restore();
      if (it.label) {
        ctx.fillStyle = '#3a342d';
        ctx.font = `500 ${Math.max(10, lh * 0.36)}px ${SANS}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const lines = it.label.split('\n');
        lines.forEach((l, i) => ctx.fillText(l, x + it.w * 0.08, y + it.h - lh + (lh * (i + 1)) / (lines.length + 1)));
      }
    } else if (it.kind === 'note' || it.kind === 'shape') {
      roundRect(ctx, x, y, it.w, it.h, it.radius ?? 0);
      ctx.fillStyle = it.fill ?? '#ffffff';
      ctx.fill();
    }
    if (it.kind === 'text' || it.kind === 'note') {
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = it.color ?? '#2b2722';
      ctx.font = fontOf(it);
      ctx.textBaseline = 'top';
      ctx.textAlign = it.align ?? 'left';
      const pad = it.kind === 'note' ? 18 : 0;
      const lines = wrapLines(ctx, it.text ?? '', it.w - pad * 2);
      const lh = (it.fontSize ?? 28) * 1.3;
      const tx = it.align === 'center' ? 0 : it.align === 'right' ? x + it.w - pad : x + pad;
      lines.forEach((l, i) => ctx.fillText(l, tx, y + pad + i * lh));
    }
    ctx.restore();
  }
  return c;
}

export function canvasBlob(c: HTMLCanvasElement, type: 'image/png' | 'image/jpeg'): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Exporteren mislukt'))), type, 0.92));
}
