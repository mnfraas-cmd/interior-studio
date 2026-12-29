import { create } from 'zustand';
import { createId } from '../core/ids';
import type { Material, MaterialCategory } from '../model/materials';
import { checkMaterial } from '../model/validateMaterial';
import { deleteLibraryMaterial, LIBRARY_OWNER, listMaterialLibrary, putLibraryMaterial } from '../persistence/db';
import { storeAsset } from '../persistence/assetCache';
import { useProjectStore } from './projectStore';

/**
 * De persoonlijke materialenbibliotheek. Net als de productbibliotheek los van projecten:
 * elke wijziging wordt direct bewaard. Een project gebruikt een kopie.
 */

interface MaterialLibraryState {
  materials: Material[];
  loaded: boolean;
  error: string | null;
  query: string;
  category: MaterialCategory | 'all';
  favoritesOnly: boolean;
  editing: { material: Material | null; category?: MaterialCategory } | null;

  load: () => Promise<void>;
  save: (m: Material) => Promise<Material>;
  remove: (id: string) => Promise<void>;
  duplicate: (id: string) => Promise<Material | null>;
  toggleFavorite: (id: string) => Promise<void>;
  setQuery: (q: string) => void;
  setCategory: (c: MaterialCategory | 'all') => void;
  setFavoritesOnly: (f: boolean) => void;
  openEditor: (material: Material | null, category?: MaterialCategory) => void;
  closeEditor: () => void;
  /** Eenvoudige wizards (fase 6B). */
  wizard: 'floor' | 'wallpaper' | null;
  setWizard: (w: 'floor' | 'wallpaper' | null) => void;
  /** Materiaal dat op een of meer vloeren wordt toegepast (dialoog). */
  applyFloorId: string | null;
  setApplyFloor: (id: string | null) => void;
}

/** Bewaart een afbeelding voor de materialenbibliotheek. */
export async function storeMaterialFile(file: Blob, name: string): Promise<{ assetId: string; mimeType: string; bytes: number; persisted: boolean }> {
  const assetId = createId('asset');
  const mimeType = file.type || 'image/png';
  const { persisted } = await storeAsset({ id: assetId, projectId: LIBRARY_OWNER, kind: 'texture', mimeType, name, blob: file, createdAt: new Date().toISOString() });
  return { assetId, mimeType, bytes: file.size, persisted };
}

const keepIds = () => useProjectStore.getState().project.assets.map((a) => a.id);

export const useMaterialStore = create<MaterialLibraryState>()((set, get) => ({
  materials: [],
  loaded: false,
  error: null,
  query: '',
  category: 'all',
  favoritesOnly: false,
  editing: null,

  load: async () => {
    try {
      const raw = await listMaterialLibrary();
      const materials = raw.map(checkMaterial).filter((m): m is Material => typeof m !== 'string');
      set({ materials, loaded: true, error: null });
    } catch {
      set({ loaded: true, error: 'De materialenbibliotheek kon niet worden geladen: lokale opslag is niet beschikbaar.' });
    }
  },

  save: async (material) => {
    const next = { ...material, updatedAt: new Date().toISOString() };
    set({ materials: [...get().materials.filter((m) => m.id !== next.id), next] });
    try {
      await putLibraryMaterial(next);
    } catch {
      set({ error: 'Opslaan in de materialenbibliotheek mislukt: lokale opslag is niet beschikbaar.' });
    }
    return next;
  },

  remove: async (id) => {
    set({ materials: get().materials.filter((m) => m.id !== id) });
    try {
      await deleteLibraryMaterial(id, keepIds());
    } catch {
      /* lokale opslag niet beschikbaar */
    }
  },

  duplicate: async (id) => {
    const source = get().materials.find((m) => m.id === id);
    if (!source) return null;
    const now = new Date().toISOString();
    const copy: Material = { ...structuredClone(source), id: createId('mat'), name: `${source.name} (kopie)`, favorite: false, createdAt: now, updatedAt: now };
    await get().save(copy);
    return copy;
  },

  toggleFavorite: async (id) => {
    const m = get().materials.find((x) => x.id === id);
    if (m) await get().save({ ...m, favorite: !m.favorite });
  },

  setQuery: (query) => set({ query }),
  setCategory: (category) => set({ category }),
  setFavoritesOnly: (favoritesOnly) => set({ favoritesOnly }),
  openEditor: (material, category) => set({ editing: { material, category } }),
  closeEditor: () => set({ editing: null }),
  wizard: null,
  setWizard: (wizard) => set({ wizard }),
  applyFloorId: null,
  setApplyFloor: (applyFloorId) => set({ applyFloorId }),
}));

export function filterMaterials(materials: Material[], query: string, category: MaterialCategory | 'all', favoritesOnly: boolean): Material[] {
  const q = query.trim().toLowerCase();
  return materials
    .filter((m) => category === 'all' || m.category === category)
    .filter((m) => !favoritesOnly || m.favorite)
    .filter((m) => !q || [m.name, m.brand, m.manufacturer, m.shop, m.sku, m.notes, ...(m.paint?.colorRefs.map((r) => r.code) ?? [])].some((f) => f.toLowerCase().includes(q)))
    .sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name, 'nl'));
}

/** Materiaal zoals het in het open project staat, anders uit de bibliotheek. */
export function findMaterial(id: string | null | undefined): Material | undefined {
  if (!id) return undefined;
  return useProjectStore.getState().project.materials.find((m) => m.id === id) ?? useMaterialStore.getState().materials.find((m) => m.id === id);
}
