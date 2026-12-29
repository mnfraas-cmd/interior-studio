import { create } from 'zustand';
import { createId } from '../core/ids';
import { emptyFinish } from '../model/types';
import type { Product, ProductCategory } from '../model/product';
import { checkProduct } from '../model/validateProduct';
import { deleteLibraryProduct, listLibrary, LIBRARY_OWNER, putLibraryProduct } from '../persistence/db';
import { storeAsset } from '../persistence/assetCache';
import { useProjectStore } from './projectStore';

/**
 * De persoonlijke productbibliotheek. Los van projecten en van de undo-geschiedenis:
 * iedere wijziging wordt direct in IndexedDB bewaard.
 */

interface LibraryState {
  products: Product[];
  loaded: boolean;
  error: string | null;
  query: string;
  category: ProductCategory | 'all';
  favoritesOnly: boolean;
  /** Product dat in de editor openstaat; null = nieuw product. */
  editing: { product: Product | null } | null;

  load: () => Promise<void>;
  save: (product: Product) => Promise<void>;
  remove: (id: string) => Promise<void>;
  duplicate: (id: string) => Promise<Product | null>;
  toggleFavorite: (id: string) => Promise<void>;
  setQuery: (q: string) => void;
  setCategory: (c: ProductCategory | 'all') => void;
  setFavoritesOnly: (f: boolean) => void;
  openEditor: (product: Product | null) => void;
  closeEditor: () => void;
}

export function newProduct(category: ProductCategory = 'seating'): Product {
  const now = new Date().toISOString();
  return {
    id: createId('product'),
    name: '',
    category,
    brand: '',
    sku: '',
    shop: '',
    url: '',
    price: null,
    currency: 'EUR',
    width: null,
    depth: null,
    height: null,
    color: '',
    material: '',
    notes: '',
    photos: [],
    model: null,
    modelSource: 'none',
    slots: [{ id: 'body', name: 'Geheel', color: '#d9d1c4', finish: emptyFinish() }],
    favorite: false,
    provenance: { method: 'manual', readFields: [], readAt: null },
    createdAt: now,
    updatedAt: now,
  };
}

/** Bewaart bestanden voor de bibliotheek. Geeft per bestand id, type en grootte terug. */
export async function storeLibraryFile(file: Blob, name: string, kind: 'photo' | 'model'): Promise<{ assetId: string; mimeType: string; bytes: number; persisted: boolean }> {
  const assetId = createId('asset');
  const mimeType = file.type || (kind === 'model' ? 'application/octet-stream' : 'image/jpeg');
  const { persisted } = await storeAsset({ id: assetId, projectId: LIBRARY_OWNER, kind, mimeType, name, blob: file, createdAt: new Date().toISOString() });
  return { assetId, mimeType, bytes: file.size, persisted };
}

const keepIds = () => useProjectStore.getState().project.assets.map((a) => a.id);

export const useLibraryStore = create<LibraryState>()((set, get) => ({
  products: [],
  loaded: false,
  error: null,
  query: '',
  category: 'all',
  favoritesOnly: false,
  editing: null,

  load: async () => {
    try {
      const raw = await listLibrary();
      const products = raw.map(checkProduct).filter((p): p is Product => typeof p !== 'string');
      set({ products, loaded: true, error: null });
    } catch {
      set({ loaded: true, error: 'De bibliotheek kon niet worden geladen: lokale opslag is niet beschikbaar.' });
    }
  },

  save: async (product) => {
    const next = { ...product, updatedAt: new Date().toISOString() };
    set({ products: [...get().products.filter((p) => p.id !== next.id), next] });
    try {
      await putLibraryProduct(next);
    } catch {
      set({ error: 'Opslaan in de bibliotheek mislukt: lokale opslag is niet beschikbaar.' });
    }
  },

  remove: async (id) => {
    set({ products: get().products.filter((p) => p.id !== id) });
    try {
      await deleteLibraryProduct(id, keepIds());
    } catch {
      /* lokale opslag niet beschikbaar */
    }
  },

  duplicate: async (id) => {
    const source = get().products.find((p) => p.id === id);
    if (!source) return null;
    const now = new Date().toISOString();
    // De kopie deelt dezelfde bestanden; die worden pas opgeruimd als niets er meer naar verwijst.
    const copy: Product = { ...structuredClone(source), id: createId('product'), name: `${source.name} (kopie)`, favorite: false, createdAt: now, updatedAt: now };
    await get().save(copy);
    return copy;
  },

  toggleFavorite: async (id) => {
    const p = get().products.find((x) => x.id === id);
    if (p) await get().save({ ...p, favorite: !p.favorite });
  },

  setQuery: (query) => set({ query }),
  setCategory: (category) => set({ category }),
  setFavoritesOnly: (favoritesOnly) => set({ favoritesOnly }),
  openEditor: (product) => set({ editing: { product } }),
  closeEditor: () => set({ editing: null }),
}));

/** Zoeken in naam, merk, winkel, kleur en materiaal. */
export function filterProducts(products: Product[], query: string, category: ProductCategory | 'all', favoritesOnly: boolean): Product[] {
  const q = query.trim().toLowerCase();
  return products
    .filter((p) => category === 'all' || p.category === category)
    .filter((p) => !favoritesOnly || p.favorite)
    .filter((p) => !q || [p.name, p.brand, p.shop, p.color, p.material, p.notes].some((f) => f.toLowerCase().includes(q)))
    .sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name, 'nl'));
}
