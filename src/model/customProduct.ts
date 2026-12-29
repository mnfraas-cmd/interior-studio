import { designParts, designSize, normalizeDesign, type CustomDesign } from './custom';
import type { Product } from './product';
import { emptyFinish } from './types';

/** Van een ontwerp naar een product in de bibliotheek (en terug). */

export function productFromDesign(design: CustomDesign, base: Product, name: string): Product {
  const d = normalizeDesign(design);
  // (free-ontwerpen staan na normaliseren op de vloer; configuratoren via placedParts)
  const size = designSize(d);
  const parts = designParts(d);
  return {
    ...base,
    name: name.trim() || 'Maatwerk',
    width: size.width || null,
    depth: size.depth || null,
    height: size.height || null,
    model: { kind: 'custom', design: d },
    modelSource: 'manual',
    // Ieder onderdeel is een materiaalslot: per geplaatst exemplaar aan te passen.
    slots: parts.map((p) => ({ id: p.id, name: p.name, color: p.color, finish: { ...emptyFinish(), materialId: p.materialId } })),
    provenance: { method: 'manual', readFields: [], readAt: null },
  };
}

/** Alle materialen die het ontwerp zelf gebruikt. */
export function designMaterialIds(design: CustomDesign): string[] {
  return [...new Set(designParts(design).map((p) => p.materialId).filter((id): id is string => !!id))];
}

/** Standaardmateriaal en nerfrichting per onderdeel, uit het ontwerp. */
export function designSlotDefaults(design: CustomDesign): { materials: Record<string, { materialId: string | null }>; rotations: Record<string, number> } {
  const materials: Record<string, { materialId: string | null }> = {};
  const rotations: Record<string, number> = {};
  for (const p of designParts(design)) {
    materials[p.id] = { materialId: p.materialId };
    rotations[p.id] = p.grain === 'vertical' ? Math.PI / 2 : 0;
  }
  return { materials, rotations };
}
