import { getAsset, putAsset, type StoredAsset } from './db';

/**
 * Houdt geladen bestanden in het geheugen bij, zodat de weergave niet bij
 * iedere render IndexedDB hoeft te lezen. Werkt ook als lokale opslag niet
 * beschikbaar is: dan blijft het bestand alleen in het geheugen.
 */
const memory = new Map<string, Blob>();
const urls = new Map<string, string>();

export async function storeAsset(asset: StoredAsset): Promise<{ persisted: boolean }> {
  memory.set(asset.id, asset.blob);
  try {
    await putAsset(asset);
    return { persisted: true };
  } catch {
    return { persisted: false };
  }
}

export async function getAssetBlob(id: string): Promise<Blob | null> {
  const cached = memory.get(id);
  if (cached) return cached;
  try {
    const stored = await getAsset(id);
    if (stored) {
      memory.set(id, stored.blob);
      return stored.blob;
    }
  } catch {
    /* lokale opslag niet beschikbaar */
  }
  return null;
}

export async function getAssetUrl(id: string): Promise<string | null> {
  const existing = urls.get(id);
  if (existing) return existing;
  const blob = await getAssetBlob(id);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  urls.set(id, url);
  return url;
}
