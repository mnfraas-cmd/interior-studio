import { textureScaleKnown } from '../model/materials';
import { targetLabel, type SurfaceTarget } from '../model/surfaceTarget';
import { findMaterial } from '../store/materialStore';
import { useStatusStore } from '../store/projectActions';
import { useProjectStore } from '../store/projectStore';

export const MATERIAL_DRAG_TYPE = 'application/x-interior-studio-material';

/** Brengt een materiaal aan op een oppervlak (één stap in undo/redo) en meldt wat er gebeurde. */
export function applyMaterialTo(materialId: string, target: SurfaceTarget): boolean {
  const material = findMaterial(materialId);
  if (!material) return false;
  const store = useProjectStore.getState();
  const label = targetLabel(store.project, target);
  if ((material.category === 'wallpaper' || material.category === 'mural') && target.kind !== 'wall' && target.kind !== 'ceiling') {
    useStatusStore.getState().setMessage(`${material.category === 'mural' ? 'Fotobehang' : 'Behang'} hoort op een wand of plafond. Laat het los boven een wandzijde.`);
    return false;
  }
  store.applyMaterial(target, material, `${material.name} op ${label}`);
  const warn = !textureScaleKnown(material) ? ' Let op: de textuurmaat is onbekend, dus de textuur wordt niet getoond. Vul de maat in bij het materiaal.' : '';
  useStatusStore.getState().setMessage(`“${material.name}” toegepast op ${label}.${warn}`);
  return true;
}
