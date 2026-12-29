import { create } from 'zustand';
import { createId } from '../core/ids';
import { checkCollection, type Collection } from '../model/collections';
import { deleteCollection, listCollections, putCollection } from '../persistence/db';

interface CollectionState {
  collections: Collection[];
  loaded: boolean;
  load: () => Promise<void>;
  create: (name: string, kind: Collection['kind'], itemIds?: string[]) => Promise<Collection>;
  rename: (id: string, name: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  toggleItem: (id: string, itemId: string) => Promise<void>;
}

/** Collecties staan in de bibliotheek (niet in een project), net als producten en materialen. */
export const useCollectionStore = create<CollectionState>()((set, get) => {
  const save = async (c: Collection) => {
    set({ collections: [...get().collections.filter((x) => x.id !== c.id), c].sort((a, b) => a.name.localeCompare(b.name)) });
    try {
      await putCollection(c);
    } catch {
      /* lokale opslag niet beschikbaar: blijft in het geheugen */
    }
  };
  return {
    collections: [],
    loaded: false,
    load: async () => {
      try {
        const list = (await listCollections()).map(checkCollection).filter((c): c is Collection => !!c);
        set({ collections: list.sort((a, b) => a.name.localeCompare(b.name)), loaded: true });
      } catch {
        set({ loaded: true });
      }
    },
    create: async (name, kind, itemIds = []) => {
      const c: Collection = { id: createId('coll'), name: name.trim() || 'Collectie', kind, itemIds, createdAt: new Date().toISOString() };
      await save(c);
      return c;
    },
    rename: async (id, name) => {
      const c = get().collections.find((x) => x.id === id);
      if (c && name.trim()) await save({ ...c, name: name.trim() });
    },
    remove: async (id) => {
      set({ collections: get().collections.filter((x) => x.id !== id) });
      try {
        await deleteCollection(id);
      } catch {
        /* niets */
      }
    },
    toggleItem: async (id, itemId) => {
      const c = get().collections.find((x) => x.id === id);
      if (!c) return;
      await save({ ...c, itemIds: c.itemIds.includes(itemId) ? c.itemIds.filter((i) => i !== itemId) : [...c.itemIds, itemId] });
    },
  };
});
