import { materialAssetRefs, type Material } from './materials';
import { normalizeFinish, type Id, type Project, type SurfaceFinish, type WallSide } from './types';

/**
 * Een oppervlak waar een materiaal op kan: een wandzijde, een vloer, een plafond,
 * een maatwerkobject of één onderdeel (materiaalslot) van één geplaatst meubel.
 *
 * Meubelonderdelen horen bij het geplaatste exemplaar (slotOverrides), niet bij het product:
 * een ander exemplaar van hetzelfde product verandert dus niet mee.
 */
export type SurfaceTarget =
  | { kind: 'wall'; wallId: Id; side: WallSide }
  | { kind: 'floor'; areaId: Id }
  | { kind: 'ceiling'; areaId: Id }
  | { kind: 'block'; blockId: Id }
  | { kind: 'slot'; furnitureId: Id; slot: string };

export function targetKey(t: SurfaceTarget): string {
  switch (t.kind) {
    case 'wall':
      return `wall:${t.wallId}:${t.side}`;
    case 'floor':
      return `floor:${t.areaId}`;
    case 'ceiling':
      return `ceiling:${t.areaId}`;
    case 'block':
      return `block:${t.blockId}`;
    case 'slot':
      return `slot:${t.furnitureId}:${t.slot}`;
  }
}

export function targetLabel(project: Project, t: SurfaceTarget): string {
  const el = project.elements.find((e) => e.id === ('wallId' in t ? t.wallId : 'areaId' in t ? t.areaId : 'blockId' in t ? t.blockId : t.furnitureId));
  const name = el?.name ?? 'Onbekend';
  switch (t.kind) {
    case 'wall':
      return `${name} (${t.side === 'left' ? 'linkerzijde' : 'rechterzijde'})`;
    case 'floor':
      return `vloer ${name}`;
    case 'ceiling':
      return `plafond ${name}`;
    case 'block':
      return name;
    case 'slot': {
      const product = el?.type === 'furniture' ? project.products.find((p) => p.id === el.productId) : undefined;
      const slotName = product?.slots.find((s) => s.id === t.slot)?.name ?? t.slot;
      return `${name} · ${slotName}`;
    }
  }
}

export function getFinish(project: Project, t: SurfaceTarget): SurfaceFinish | null {
  if (t.kind === 'slot') {
    const f = project.elements.find((e) => e.id === t.furnitureId);
    if (!f || f.type !== 'furniture') return null;
    return normalizeFinish({ materialId: f.slotOverrides[t.slot]?.materialId ?? null });
  }
  const id = 'wallId' in t ? t.wallId : 'areaId' in t ? t.areaId : t.blockId;
  const e = project.elements.find((x) => x.id === id);
  if (!e) return null;
  if (t.kind === 'wall' && e.type === 'wall') return normalizeFinish(e.faces[t.side]);
  if (t.kind === 'floor' && e.type === 'area') return normalizeFinish(e.finish);
  if (t.kind === 'ceiling' && e.type === 'area') return normalizeFinish(e.ceiling);
  if (t.kind === 'block' && e.type === 'block') return normalizeFinish(e.finish);
  return null;
}

/** Past de afwerking van een oppervlak aan in een (concept)project. Geeft false als het oppervlak niet bestaat. */
export function patchFinish(draft: Project, t: SurfaceTarget, patch: Partial<SurfaceFinish>): boolean {
  if (t.kind === 'slot') {
    const f = draft.elements.find((e) => e.id === t.furnitureId);
    if (!f || f.type !== 'furniture') return false;
    if ('materialId' in patch) {
      const current = f.slotOverrides[t.slot] ?? {};
      f.slotOverrides = { ...f.slotOverrides, [t.slot]: { ...current, materialId: patch.materialId ?? null } };
    }
    return true;
  }
  const id = 'wallId' in t ? t.wallId : 'areaId' in t ? t.areaId : t.blockId;
  const e = draft.elements.find((x) => x.id === id);
  if (!e) return false;
  if (t.kind === 'wall' && e.type === 'wall') e.faces = { ...e.faces, [t.side]: { ...normalizeFinish(e.faces[t.side]), ...patch } };
  else if (t.kind === 'floor' && e.type === 'area') e.finish = { ...normalizeFinish(e.finish), ...patch };
  else if (t.kind === 'ceiling' && e.type === 'area') e.ceiling = { ...normalizeFinish(e.ceiling), ...patch };
  else if (t.kind === 'block' && e.type === 'block') e.finish = { ...normalizeFinish(e.finish), ...patch };
  else return false;
  return true;
}

/** Zet een materiaal (met zijn bestanden) als kopie in het project, of werkt de kopie bij. */
export function upsertMaterial(draft: Project, material: Material): void {
  const copy = structuredClone(material);
  const i = draft.materials.findIndex((m) => m.id === material.id);
  if (i >= 0) draft.materials[i] = copy;
  else draft.materials.push(copy);
  for (const ref of materialAssetRefs(material)) if (!draft.assets.some((a) => a.id === ref.id)) draft.assets.push(ref);
}

/** Alle oppervlakken die een bepaald materiaal gebruiken. */
export function usagesOf(project: Project, materialId: Id): SurfaceTarget[] {
  const out: SurfaceTarget[] = [];
  for (const e of project.elements) {
    if (e.type === 'wall') for (const side of ['left', 'right'] as const) if (e.faces[side]?.materialId === materialId) out.push({ kind: 'wall', wallId: e.id, side });
    if (e.type === 'area') {
      if (e.finish?.materialId === materialId) out.push({ kind: 'floor', areaId: e.id });
      if (e.ceiling?.materialId === materialId) out.push({ kind: 'ceiling', areaId: e.id });
    }
    if (e.type === 'block' && e.finish?.materialId === materialId) out.push({ kind: 'block', blockId: e.id });
    if (e.type === 'furniture') for (const [slot, o] of Object.entries(e.slotOverrides)) if (o?.materialId === materialId) out.push({ kind: 'slot', furnitureId: e.id, slot });
  }
  return out;
}
