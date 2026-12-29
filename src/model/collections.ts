import type { Id } from './types';

/** Persoonlijke collecties in de bibliotheek (fase 7), zoals "Favoriete banken" of "Mogelijke PVC-vloeren". */
export interface Collection {
  id: Id;
  name: string;
  kind: 'product' | 'material';
  itemIds: Id[];
  createdAt: string;
}

export const COLLECTION_SUGGESTIONS = { product: ['Favoriete banken', 'Mooie verlichting', 'Alternatieven voor de eettafel'], material: ['Mogelijke PVC-vloeren', 'Behang woonkamer'] };

export function checkCollection(x: unknown): Collection | null {
  if (!x || typeof x !== 'object') return null;
  const c = x as Record<string, unknown>;
  if (typeof c.id !== 'string' || (c.kind !== 'product' && c.kind !== 'material')) return null;
  return {
    id: c.id,
    name: typeof c.name === 'string' && c.name.trim() ? c.name : 'Collectie',
    kind: c.kind,
    itemIds: Array.isArray(c.itemIds) ? [...new Set(c.itemIds.filter((i): i is string => typeof i === 'string'))] : [],
    createdAt: typeof c.createdAt === 'string' ? c.createdAt : new Date().toISOString(),
  };
}
