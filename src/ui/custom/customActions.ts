import { newDesign } from '../../model/custom';
import { designMaterialIds } from '../../model/customProduct';
import type { Material } from '../../model/materials';
import type { Product } from '../../model/product';
import { useCustomEditorStore } from '../../store/customEditorStore';
import { useMaterialStore } from '../../store/materialStore';
import { useProjectStore } from '../../store/projectStore';
import { useUiStore } from '../../store/uiStore';

/** Materialen die een maatwerkontwerp gebruikt (uit project of bibliotheek), om mee te nemen bij plaatsen. */
export function designMaterials(product: Product): Material[] {
  if (product.model?.kind !== 'custom') return [];
  const proj = useProjectStore.getState().project.materials;
  const lib = useMaterialStore.getState().materials;
  return designMaterialIds(product.model.design)
    .map((id) => proj.find((m) => m.id === id) ?? lib.find((m) => m.id === id))
    .filter((m): m is Material => !!m);
}

/** Bestaand ontwerp bewerken: vanuit de bibliotheek of vanuit een geplaatst exemplaar. */
export function editDesign(product: Product, furnitureId?: string, scope: 'all' | 'single' = 'all') {
  if (product.model?.kind !== 'custom') return;
  const proj = useProjectStore.getState().project;
  const floorId = (furnitureId && proj.elements.find((e) => e.id === furnitureId)?.floorId) || useUiStore.getState().activeFloorId || proj.floors[0].id;
  useCustomEditorStore.getState().open({
    product,
    design: structuredClone(product.model.design),
    name: product.name,
    context: { floorId, furnitureId, scope },
  });
}

export function emptyFreeDesign() {
  return newDesign(null);
}
