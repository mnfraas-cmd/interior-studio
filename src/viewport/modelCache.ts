import { track } from './loadTracker';
import * as THREE from 'three';
import { loadModelFiles, prepareModel } from '../import/modelImport';
import type { FileModel, Product } from '../model/product';
import type { SlotOverride } from '../model/types';
import { getAssetBlob } from '../persistence/assetCache';

/**
 * Cache van geladen 3D-modellen per product. Ieder geplaatst exemplaar krijgt een
 * kloon (gedeelde geometrie), zodat tien dezelfde stoelen maar één keer worden geladen.
 */

const cache = new Map<string, Promise<THREE.Object3D>>();

export function modelKey(product: Product): string {
  return `${product.id}:${product.updatedAt}`;
}

export function loadFileModelTemplate(model: FileModel): Promise<THREE.Object3D> {
  return track(loadFileModelTemplateInner(model));
}

async function loadFileModelTemplateInner(model: FileModel): Promise<THREE.Object3D> {
  const files = await Promise.all(
    model.files.map(async (f) => {
      const blob = await getAssetBlob(f.assetId);
      return blob ? { name: f.name, blob } : null;
    }),
  );
  const present = files.filter((f): f is { name: string; blob: Blob } => !!f);
  if (!present.some((f) => f.name === model.mainFile.name)) throw new Error('Het modelbestand ontbreekt in de lokale opslag.');
  const loaded = await loadModelFiles(present);
  tagSlots(loaded.object);
  return prepareModel(loaded.object, model.transform);
}

export function getProductTemplate(product: Product): Promise<THREE.Object3D> | null {
  if (product.model?.kind !== 'file') return null;
  const key = modelKey(product);
  let promise = cache.get(key);
  if (!promise) {
    promise = loadFileModelTemplate(product.model);
    cache.set(key, promise);
    promise.catch(() => cache.delete(key));
  }
  return promise;
}

/**
 * Materiaalnaam wordt het materiaalslot. Een mesh met meerdere materialen krijgt een slot per
 * materiaal (userData.slots, in volgorde van de materiaallijst).
 */
export function tagSlots(object: THREE.Object3D): void {
  object.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mesh.userData.slots = mats.map((m) => m?.name || 'Materiaal');
    // Namen zijn bij het laden uniek gemaakt (assignSlotNames), dus elk slot verwijst naar één materiaal.
    mesh.userData.slot = mesh.userData.slots[0];
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  });
}

/** Past een slotaanpassing toe op een kopie van het originele materiaal. Het origineel blijft ongemoeid. */
export function tweakMaterial(original: THREE.Material, o: SlotOverride): THREE.Material {
  if (o.color === undefined && o.roughness === undefined && o.metalness === undefined && o.keepTexture === undefined) return original;
  const c = original.clone() as THREE.MeshPhysicalMaterial;
  if (o.color && c.color) {
    c.color.set(o.color);
    if (o.keepTexture === false) {
      c.map = null;
      if ('sheenColorMap' in c) c.sheenColorMap = null;
    }
    // Fluweel: de glans volgt de nieuwe kleur.
    if (c.sheen > 0 && c.sheenColor && o.keepTexture === false) c.sheenColor.set(o.color).multiplyScalar(0.8);
  }
  if (o.roughness !== undefined && 'roughness' in c) {
    c.roughness = o.roughness;
    c.roughnessMap = null;
  }
  if (o.metalness !== undefined && 'metalness' in c) {
    c.metalness = o.metalness;
    c.metalnessMap = null;
  }
  c.needsUpdate = true;
  return c;
}

/** Kloon (gedeelde geometrie) met eigen materialen alleen voor slots die afwijken. */
export function instantiate(template: THREE.Object3D, overrides: Record<string, SlotOverride>): THREE.Object3D {
  const clone = template.clone(true);
  if (Object.keys(overrides).length === 0) return clone;
  clone.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const slots = (mesh.userData.slots as string[] | undefined) ?? [mesh.userData.slot as string];
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const next = mats.map((m, i) => (overrides[slots[i]] ? tweakMaterial(m, overrides[slots[i]]) : m));
    mesh.material = Array.isArray(mesh.material) ? next : next[0];
  });
  return clone;
}
