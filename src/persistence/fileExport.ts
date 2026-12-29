import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { validateProject } from '../model/validate';
import type { Project } from '../model/types';
import { getAssetBlob } from './assetCache';

/**
 * Projectbestanden.
 *
 * - `.istudio`: een ZIP-pakket met `project.json`, `manifest.json` en een map
 *   `assets/` met alle bijbehorende bestanden (onderleggers nu; later ook
 *   afbeeldingen, texturen en 3D-modellen).
 * - `.istudio.json`: het oudere formaat uit fase 1, alleen de projectdata.
 *   Wordt nog steeds geopend.
 */

export const PACKAGE_EXTENSION = '.istudio';
export const PACKAGE_FORMAT = 'interior-studio-package';
export const PACKAGE_VERSION = 1;

export interface PackagedAsset {
  id: string;
  name: string;
  kind: string;
  mimeType: string;
  blob: Blob;
}

export interface ImportedPackage {
  project: Project;
  assets: PackagedAsset[];
  warnings: string[];
}

/** Leest een Blob als bytes (ook in omgevingen zonder Blob.arrayBuffer). */
export function blobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer().then((b) => new Uint8Array(b));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

const extensionFor = (mime: string) =>
  ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'application/pdf': 'pdf', 'model/gltf-binary': 'glb' })[mime] ?? 'bin';

export async function buildPackage(project: Project, resolveBlob = getAssetBlob): Promise<{ data: Uint8Array; missing: string[] }> {
  const files: Zippable = {};
  const missing: string[] = [];
  const manifestAssets: { id: string; path: string; name: string; mimeType: string; kind: string }[] = [];
  for (const asset of project.assets) {
    const blob = await resolveBlob(asset.id);
    if (!blob) {
      missing.push(asset.name);
      continue;
    }
    const path = `assets/${asset.id}.${extensionFor(asset.mimeType)}`;
    files[path] = [new Uint8Array(await blobBytes(blob)), { level: 0 }];
    manifestAssets.push({ id: asset.id, path, name: asset.name, mimeType: asset.mimeType, kind: asset.kind });
  }
  // Kopie in een gewone Uint8Array: fflate herkent bestanden aan dat type.
  files['project.json'] = new Uint8Array(strToU8(JSON.stringify(project, null, 2)));
  files['manifest.json'] = new Uint8Array(strToU8(
    JSON.stringify({ format: PACKAGE_FORMAT, version: PACKAGE_VERSION, createdAt: new Date().toISOString(), assets: manifestAssets }, null, 2),
  ));
  return { data: zipSync(files), missing };
}

const isZip = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b;

export async function readProjectFile(file: Blob | Uint8Array): Promise<ImportedPackage> {
  const bytes = file instanceof Uint8Array ? file : await blobBytes(file);
  if (!isZip(bytes)) {
    let json: unknown;
    try {
      json = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw new Error('Dit bestand is geen Interior Studio-project.');
    }
    const { project, warnings } = validateProject(json);
    return { project, assets: [], warnings };
  }

  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch {
    throw new Error('Het projectpakket is beschadigd en kon niet worden uitgepakt.');
  }
  if (!entries['project.json'] || !entries['manifest.json']) throw new Error('Het pakket mist project.json of manifest.json.');
  const manifest = JSON.parse(strFromU8(entries['manifest.json'])) as {
    format?: string;
    version?: number;
    assets?: { id: string; path: string; name: string; mimeType: string; kind: string }[];
  };
  if (manifest.format !== PACKAGE_FORMAT) throw new Error('Dit pakket is niet door Interior Studio gemaakt.');
  if ((manifest.version ?? 0) > PACKAGE_VERSION) throw new Error('Dit pakket is gemaakt met een nieuwere versie van Interior Studio.');

  const { project, warnings } = validateProject(JSON.parse(strFromU8(entries['project.json'])));
  const assets: PackagedAsset[] = [];
  for (const a of manifest.assets ?? []) {
    const data = entries[a.path];
    if (!data) {
      warnings.push(`Bestand “${a.name}” ontbreekt in het pakket.`);
      continue;
    }
    assets.push({ id: a.id, name: a.name, kind: a.kind, mimeType: a.mimeType, blob: new Blob([data], { type: a.mimeType }) });
  }
  const missingRefs = project.assets.filter((r) => !assets.some((a) => a.id === r.id));
  for (const r of missingRefs) warnings.push(`Bestand “${r.name}” ontbreekt; bijbehorende onderleggers worden zonder afbeelding getoond.`);
  return { project, assets, warnings };
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function safeFileName(name: string): string {
  return name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'project';
}
