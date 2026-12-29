/**
 * Volledige back-up van Interior Studio (fase 9): alle projecten, de product- en materialenbibliotheek,
 * collecties, instellingen en alle bestanden (foto's, texturen, 3D-modellen, renders) in één
 * `.istudio-backup`-bestand. Werkt in de lokale én de online versie, en in beide richtingen:
 * zo zet je ook je projecten uit fase 1–8 over naar de online versie.
 *
 * Indeling (zip): backup.json, projects/<id>.json, library/{products,materials,collections}.json,
 * settings.json, assets/<id>.json (gegevens) + assets/<id>.bin (inhoud). API-sleutels zitten er nooit in.
 */
import { strFromU8, strToU8, unzip, zipSync, type Zippable } from 'fflate';
import { validateProject } from '../model/validate';
import type { Project } from '../model/types';
import { dumpLocalDb, putAsset, putCollection, putLibraryMaterial, putLibraryProduct, saveProject } from './db';
import { cloudSaveProject, isCloud } from './cloud';
import { downloadBlob } from './fileExport';

export const BACKUP_EXTENSION = '.istudio-backup';
export const BACKUP_FORMAT = 'interior-studio-backup';

const settingsSnapshot = () => {
  const out: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i += 1) {
    const k = localStorage.key(i)!;
    if (k.startsWith('interior-studio')) out[k] = localStorage.getItem(k)!;
  }
  return out;
};

/** Back-up downloaden. Online streamt de server het bestand; lokaal wordt het in de browser gemaakt. */
export async function downloadBackup(): Promise<void> {
  const date = new Date().toISOString().slice(0, 10);
  if (isCloud()) {
    const a = document.createElement('a');
    a.href = '/api/backup';
    a.click();
    return;
  }
  const d = await dumpLocalDb();
  const files: Zippable = {};
  files['backup.json'] = strToU8(JSON.stringify({ format: BACKUP_FORMAT, version: 1, createdAt: new Date().toISOString(), app: 'lokaal', projects: d.projects.map((p) => ({ id: p.id, name: p.name, updatedAt: p.updatedAt })) }, null, 2));
  for (const p of d.projects) files[`projects/${p.id}.json`] = strToU8(JSON.stringify(p));
  files['library/products.json'] = strToU8(JSON.stringify(d.library));
  files['library/materials.json'] = strToU8(JSON.stringify(d.materials));
  files['library/collections.json'] = strToU8(JSON.stringify(d.collections));
  files['settings.json'] = strToU8(JSON.stringify(settingsSnapshot()));
  for (const a of d.assets) {
    files[`assets/${a.id}.json`] = strToU8(JSON.stringify({ id: a.id, projectId: a.projectId, kind: a.kind, mimeType: a.mimeType, name: a.name, createdAt: a.createdAt, bytes: a.blob.size }));
    files[`assets/${a.id}.bin`] = [new Uint8Array(await a.blob.arrayBuffer()), { level: 0 }];
  }
  const data = zipSync(files, { level: 6 });
  downloadBlob(new Blob([data], { type: 'application/zip' }), `Interior Studio back-up ${date}${BACKUP_EXTENSION}`);
}

export interface RestoreReport {
  projects: number;
  products: number;
  materials: number;
  collections: number;
  assets: number;
  failedAssets: string[];
  warnings: string[];
}

const unzipAsync = (data: Uint8Array) => new Promise<Record<string, Uint8Array>>((resolve, reject) => unzip(data, (err, out) => (err ? reject(err) : resolve(out))));

/**
 * Zet een back-up terug. Bestaande projecten met hetzelfde id worden overschreven, maar online blijft
 * de vorige versie in de versiegeschiedenis. Bibliotheekitems worden toegevoegd of bijgewerkt.
 */
export async function restoreBackup(file: Blob, onProgress: (done: number, total: number, label: string) => void): Promise<RestoreReport> {
  const files = await unzipAsync(new Uint8Array(await file.arrayBuffer()));
  const manifest = files['backup.json'] ? JSON.parse(strFromU8(files['backup.json'])) : null;
  if (!manifest || manifest.format !== BACKUP_FORMAT) throw new Error('Dit is geen Interior Studio-back-up.');
  const report: RestoreReport = { projects: 0, products: 0, materials: 0, collections: 0, assets: 0, failedAssets: [], warnings: [] };
  const assetIds = Object.keys(files).filter((k) => k.startsWith('assets/') && k.endsWith('.json')).map((k) => k.slice(7, -5));
  const projectKeys = Object.keys(files).filter((k) => k.startsWith('projects/') && k.endsWith('.json'));
  const read = <T,>(k: string, fallback: T): T => (files[k] ? (JSON.parse(strFromU8(files[k])) as T) : fallback);
  const total = assetIds.length + projectKeys.length + 4;
  let done = 0;
  const step = (label: string) => onProgress(++done, total, label);

  // Eerst de bestanden, zodat projecten en bibliotheek er meteen naar kunnen verwijzen.
  for (const id of assetIds) {
    const meta = read<Record<string, string>>(`assets/${id}.json`, {});
    const bin = files[`assets/${id}.bin`];
    if (!bin) {
      report.failedAssets.push(meta.name || id);
      step(meta.name || id);
      continue;
    }
    try {
      await putAsset({ id, projectId: meta.projectId ?? '', kind: (meta.kind ?? 'image') as never, mimeType: meta.mimeType || 'application/octet-stream', name: meta.name || id, blob: new Blob([bin], { type: meta.mimeType || 'application/octet-stream' }), createdAt: meta.createdAt || new Date().toISOString() });
      report.assets += 1;
    } catch {
      report.failedAssets.push(meta.name || id);
    }
    step(meta.name || id);
  }
  for (const p of read<Record<string, unknown>[]>('library/products.json', [])) {
    await putLibraryProduct(p as never);
    report.products += 1;
  }
  step('productbibliotheek');
  for (const m of read<Record<string, unknown>[]>('library/materials.json', [])) {
    await putLibraryMaterial(m as never);
    report.materials += 1;
  }
  step('materialenbibliotheek');
  for (const c of read<Record<string, unknown>[]>('library/collections.json', [])) {
    await putCollection(c as never);
    report.collections += 1;
  }
  step('collecties');
  for (const [k, v] of Object.entries(read<Record<string, string>>('settings.json', {}))) if (k.startsWith('interior-studio') && typeof v === 'string') localStorage.setItem(k, v);
  step('instellingen');
  for (const k of projectKeys) {
    const raw = read<unknown>(k, null);
    let v: ReturnType<typeof validateProject> | null = null;
    try {
      v = raw ? validateProject(raw) : null;
    } catch {
      v = null;
    }
    if (!v) {
      report.warnings.push(`Project ${k} kon niet worden gelezen.`);
      step(k);
      continue;
    }
    report.warnings.push(...v.warnings.map((w) => `${v.project.name}: ${w}`));
    const project: Project = v.project;
    if (isCloud()) await cloudSaveProject(project, { force: true, snapshot: true });
    else await saveProject(project);
    report.projects += 1;
    step(project.name);
  }
  return report;
}
