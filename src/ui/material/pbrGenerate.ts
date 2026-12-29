import { aoFromHeight, heightMap, grayPixels, normalFromHeight, roughnessFromHeight } from '../../core/materialMaps';
import { resize } from '../../core/floorProcess';
import type { Pixels } from '../../core/textureProcess';
import type { PbrMaps } from '../../model/materials';
import { storeMaterialFile } from '../../store/materialStore';
import { canvasToBlob, pixelsToCanvas } from './imageUtils';

/**
 * Schat normal-, ruwheids-, hoogte- en AO-kaarten uit de (bewerkte) textuur en bewaart ze in de
 * materialenbibliotheek. De kaarten krijgen origin 'geschat': het zijn afleidingen uit één foto,
 * geen fabrikantgegevens. Maximaal 1024 px, zodat de Mac soepel blijft.
 */
export async function generateEstimatedMaps(texture: Pixels, opts: { relief: number; name: string; ao?: boolean }): Promise<PbrMaps> {
  const max = 1024;
  const p = texture.width > max || texture.height > max
    ? resize(texture, Math.round(texture.width * Math.min(1, max / Math.max(texture.width, texture.height))), Math.round(texture.height * Math.min(1, max / Math.max(texture.width, texture.height))))
    : texture;
  const h = heightMap(p);
  const store = async (px: Pixels, label: string) => {
    const blob = await canvasToBlob(pixelsToCanvas(px), true);
    const f = await storeMaterialFile(blob, `${opts.name} ${label}`);
    return { assetId: f.assetId, name: `${label} (geschat uit foto)`, mimeType: f.mimeType, bytes: f.bytes, origin: 'geschat' as const };
  };
  const out: PbrMaps = {};
  out.normal = await store(normalFromHeight(h, p.width, p.height, 1.5 + opts.relief), 'normal map');
  out.roughness = await store(roughnessFromHeight(h, p.width, p.height, 0.1), 'ruwheidsvariatie');
  out.height = await store(grayPixels(h, p.width, p.height), 'hoogte');
  if (opts.ao !== false) out.ao = await store(aoFromHeight(h, p.width, p.height), 'ambient occlusion');
  return out;
}
