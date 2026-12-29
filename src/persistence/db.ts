import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { validateProject } from '../model/validate';
import type { AssetKind, Project } from '../model/types';
import type { Product } from '../model/product';
import { materialAssetRefs, type Material } from '../model/materials';
import { cloudDeleteProject, cloudGetAsset, cloudLibrary, cloudListProjects, cloudLoadProject, cloudPutAsset, cloudSaveProject, isCloud } from './cloud';

/**
 * Lokale opslag in IndexedDB.
 *
 * - `projects`: projectdata.
 * - `assets`: binaire bestanden (onderleggers, afbeeldingen, texturen, 3D-modellen),
 *   per project. Een project verwijst naar zijn bestanden via `project.assets`.
 *
 * - `library`: de persoonlijke productbibliotheek (sinds databaseversie 2, fase 3).
 * - `materials`: de persoonlijke materialenbibliotheek (sinds databaseversie 3, fase 4).
 * - `collections`: persoonlijke collecties van producten en materialen (sinds databaseversie 4, fase 7).
 *
 * Bestanden kunnen door meerdere projecten en door de bibliotheek worden gebruikt.
 * Ze worden alleen verwijderd als niets er nog naar verwijst (zie collectGarbage).
 *
 * Fase 9: draait de app vanaf de online server (isCloud), dan gaat alles via de API naar de
 * serveropslag (zie cloud.ts) en dient IndexedDB alleen nog als lokale cache voor bestanden.
 */

const DB_NAME = 'interior-studio';
const DB_VERSION = 4;
export const LIBRARY_OWNER = 'library';

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: string;
}

interface StoredProject extends ProjectSummary {
  data: Project;
}

export interface StoredAsset {
  id: string;
  projectId: string;
  kind: AssetKind | 'floorplan' | 'model';
  mimeType: string;
  name: string;
  blob: Blob;
  createdAt: string;
}

interface StudioDB extends DBSchema {
  projects: { key: string; value: StoredProject; indexes: { 'by-updated': string } };
  assets: { key: string; value: StoredAsset; indexes: { 'by-project': string } };
  library: { key: string; value: Product };
  materials: { key: string; value: Material };
  collections: { key: string; value: import('../model/collections').Collection };
}

let dbPromise: Promise<IDBPDatabase<StudioDB>> | null = null;

function getDb(): Promise<IDBPDatabase<StudioDB>> {
  if (!dbPromise) {
    if (typeof indexedDB === 'undefined') return Promise.reject(new Error('Lokale opslag is niet beschikbaar in deze browser.'));
    dbPromise = openDB<StudioDB>(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          const projects = db.createObjectStore('projects', { keyPath: 'id' });
          projects.createIndex('by-updated', 'updatedAt');
          const assets = db.createObjectStore('assets', { keyPath: 'id' });
          assets.createIndex('by-project', 'projectId');
        }
        if (oldVersion < 2) db.createObjectStore('library', { keyPath: 'id' });
        if (oldVersion < 3) db.createObjectStore('materials', { keyPath: 'id' });
        if (oldVersion < 4) db.createObjectStore('collections', { keyPath: 'id' });
      },
    }).catch((error) => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}

/** Schrijft het project in één transactie weg. Geeft het opslagtijdstip terug. */
export async function saveProject(project: Project): Promise<string> {
  if (isCloud()) return cloudSaveProject(structuredClone(project));
  const db = await getDb();
  const savedAt = new Date().toISOString();
  const data: Project = structuredClone({ ...project, updatedAt: savedAt });
  await db.put('projects', { id: project.id, name: project.name, updatedAt: savedAt, data });
  return savedAt;
}

export async function loadProject(id: string): Promise<{ project: Project; warnings: string[] } | null> {
  if (isCloud()) {
    const p = await cloudLoadProject(id);
    return p ? validateProject(p) : null;
  }
  const db = await getDb();
  const stored = await db.get('projects', id);
  return stored ? validateProject(stored.data) : null;
}

export async function listProjects(): Promise<ProjectSummary[]> {
  if (isCloud()) return cloudListProjects();
  const db = await getDb();
  const all = await db.getAll('projects');
  return all
    .map(({ id, name, updatedAt }) => ({ id, name, updatedAt }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function deleteProject(id: string, keep: Iterable<string> = []): Promise<void> {
  if (isCloud()) return cloudDeleteProject(id);
  const db = await getDb();
  await db.delete('projects', id);
  await collectGarbage(keep);
}

/** Bewaart een bestand. Bestaat het al, dan blijft het bestaande record staan (zelfde inhoud, zelfde id). */
export async function putAsset(asset: StoredAsset): Promise<void> {
  if (isCloud()) {
    await cloudPutAsset({ id: asset.id, projectId: asset.projectId, kind: asset.kind, mimeType: asset.mimeType, name: asset.name, createdAt: asset.createdAt }, asset.blob);
    await cacheAsset(asset);
    return;
  }
  const db = await getDb();
  const tx = db.transaction('assets', 'readwrite');
  if (!(await tx.store.get(asset.id))) await tx.store.put(asset);
  await tx.done;
}

/**
 * Verwijdert bestanden waar geen opgeslagen project en geen bibliotheekproduct meer naar verwijst.
 * `keep`: extra ids die moeten blijven (bijvoorbeeld van het open, nog niet opgeslagen project).
 */
export async function collectGarbage(keep: Iterable<string> = []): Promise<number> {
  // Online: opruimen gebeurt op de server (bestanden blijven bewaard zolang een versie ernaar verwijst).
  if (isCloud()) return 0;
  const db = await getDb();
  const used = new Set<string>(keep);
  for (const p of await db.getAll('projects')) for (const a of p.data.assets ?? []) used.add(a.id);
  for (const product of await db.getAll('library')) {
    for (const ph of product.photos ?? []) used.add(ph.assetId);
    if (product.model?.kind === 'file') for (const f of product.model.files) used.add(f.assetId);
  }
  for (const m of await db.getAll('materials')) for (const r of materialAssetRefs(m)) used.add(r.id);
  const tx = db.transaction('assets', 'readwrite');
  let removed = 0;
  for (const key of await tx.store.getAllKeys()) {
    if (!used.has(key)) {
      await tx.store.delete(key);
      removed += 1;
    }
  }
  await tx.done;
  return removed;
}

export async function listLibrary(): Promise<Product[]> {
  if (isCloud()) return cloudLibrary.list<Product>('products');
  const db = await getDb();
  return db.getAll('library');
}

export async function putLibraryProduct(product: Product): Promise<void> {
  if (isCloud()) {
    await cloudLibrary.put('products', structuredClone(product));
    return;
  }
  const db = await getDb();
  await db.put('library', structuredClone(product));
}

export async function deleteLibraryProduct(id: string, keep: Iterable<string> = []): Promise<void> {
  if (isCloud()) {
    await cloudLibrary.remove('products', id);
    return;
  }
  const db = await getDb();
  await db.delete('library', id);
  await collectGarbage(keep);
}

export async function listMaterialLibrary(): Promise<Material[]> {
  if (isCloud()) return cloudLibrary.list<Material>('materials');
  const db = await getDb();
  return db.getAll('materials');
}

export async function putLibraryMaterial(material: Material): Promise<void> {
  if (isCloud()) {
    await cloudLibrary.put('materials', structuredClone(material));
    return;
  }
  const db = await getDb();
  await db.put('materials', structuredClone(material));
}

export async function deleteLibraryMaterial(id: string, keep: Iterable<string> = []): Promise<void> {
  if (isCloud()) {
    await cloudLibrary.remove('materials', id);
    return;
  }
  const db = await getDb();
  await db.delete('materials', id);
  await collectGarbage(keep);
}

export async function getAsset(id: string): Promise<StoredAsset | undefined> {
  if (isCloud()) {
    const cached = await getDb().then((db) => db.get('assets', id)).catch(() => undefined);
    if (cached) return cached;
    const r = await cloudGetAsset(id);
    if (!r) return undefined;
    const asset: StoredAsset = { id, projectId: r.meta.projectId, kind: r.meta.kind as StoredAsset['kind'], mimeType: r.meta.mimeType, name: r.meta.name, blob: r.blob, createdAt: r.meta.createdAt };
    await cacheAsset(asset);
    return asset;
  }
  const db = await getDb();
  return db.get('assets', id);
}

/** Alleen voor tests: sluit de verbinding zodat een nieuwe database kan worden geopend. */
export async function resetDbForTests(): Promise<void> {
  if (dbPromise) (await dbPromise).close();
  dbPromise = null;
}

export async function listCollections(): Promise<import('../model/collections').Collection[]> {
  if (isCloud()) return cloudLibrary.list<import('../model/collections').Collection>('collections');
  const db = await getDb();
  return db.getAll('collections');
}

export async function putCollection(c: import('../model/collections').Collection): Promise<void> {
  if (isCloud()) {
    await cloudLibrary.put('collections', structuredClone(c));
    return;
  }
  const db = await getDb();
  await db.put('collections', structuredClone(c));
}

export async function deleteCollection(id: string): Promise<void> {
  if (isCloud()) {
    await cloudLibrary.remove('collections', id);
    return;
  }
  const db = await getDb();
  await db.delete('collections', id);
}

/** Online: bestand ook lokaal bewaren, zodat het niet steeds opnieuw wordt gedownload. Mislukken mag. */
async function cacheAsset(asset: StoredAsset): Promise<void> {
  try {
    const db = await getDb();
    await db.put('assets', asset);
  } catch {
    /* cache is optioneel */
  }
}

/** Alles uit de lokale opslag, voor een volledige back-up (lokale versie). */
export async function dumpLocalDb(): Promise<{ projects: Project[]; assets: StoredAsset[]; library: Product[]; materials: Material[]; collections: import('../model/collections').Collection[] }> {
  const db = await getDb();
  return {
    projects: (await db.getAll('projects')).map((p) => p.data),
    assets: await db.getAll('assets'),
    library: await db.getAll('library'),
    materials: await db.getAll('materials'),
    collections: await db.getAll('collections'),
  };
}
