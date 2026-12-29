import { create } from 'zustand';
import { createId } from '../core/ids';
import { createBlock, createFloor, createProject, createRoom, roomToWalls } from '../model/factory';
import type { AssetRef, BlockElement, DesignElement, FurnitureElement, Id, Project, ProjectSettings, Underlay, Vec2 } from '../model/types';
import { productAssetRefs, type Product } from '../model/product';
import type { Material } from '../model/materials';
import { defaultOrder, type BudgetItem, type BudgetSettings, type OrderInfo, type SavedRender } from '../model/planning';
import type { Moodboard } from '../model/moodboard';
import {
  copyToVariants as copyToVariantsFn,
  duplicateVariant as duplicateVariantFn,
  emptyVariant as emptyVariantFn,
  removeVariant as removeVariantFn,
  setOwnArchitecture as setOwnArchitectureFn,
  switchVariant as switchVariantFn,
} from '../model/variants';
import type { LightElement, LightSpec, SavedCamera, SunSettings } from '../model/lighting';
import { designElevation } from '../model/custom';
import { patchFinish, upsertMaterial, type SurfaceTarget } from '../model/surfaceTarget';
import type { SurfaceFinish } from '../model/types';

/**
 * Projectstore met undo/redo.
 *
 * Elke ontwerpactie loopt via `commit`, dat een kopie van het project
 * op de undo-stapel legt. Doorlopende acties zoals slepen gebruiken
 * `beginTransient` / `updateTransient` / `endTransient`: tijdens het slepen
 * wordt de weergave live bijgewerkt, maar er komt maar één undo-stap bij.
 */

const HISTORY_LIMIT = 100;

export interface HistoryEntry {
  project: Project;
  label: string;
}

interface ProjectState {
  project: Project;
  past: HistoryEntry[];
  future: HistoryEntry[];
  /** Verhoogt bij iedere wijziging; vergeleken met savedRevision voor de opslagstatus. */
  revision: number;
  savedRevision: number;
  lastSavedAt: string | null;
  transientStart: Project | null;

  commit: (label: string, mutate: (draft: Project) => void) => void;
  beginTransient: () => void;
  updateTransient: (mutate: (draft: Project) => void) => void;
  endTransient: (label: string) => void;
  undo: () => void;
  redo: () => void;

  loadProject: (project: Project, options?: { saved?: boolean }) => void;
  newProject: (options?: { withTestRoom?: boolean }) => void;
  /** Markeert als opgeslagen, maar alleen tot en met de revisie die daadwerkelijk is weggeschreven. */
  markSaved: (savedAt: string, revision?: number) => void;
  /** Instellingen horen bij het project maar niet in de undo-geschiedenis. */
  updateSettings: (settings: Partial<ProjectSettings>) => void;

  renameProject: (name: string) => void;
  updateElement: (id: Id, patch: Partial<DesignElement>, label?: string) => void;
  addRoom: (floorId: Id) => Id;
  addBlock: (floorId: Id, overrides?: Partial<BlockElement>) => Id;
  removeElement: (id: Id) => void;
  duplicateElement: (id: Id) => Id | null;
  addFloor: () => Id;
  renameFloor: (id: Id, name: string) => void;
  updateFloor: (id: Id, patch: Partial<Project['floors'][number]>) => void;

  addElements: (elements: DesignElement[], label: string) => void;
  removeElements: (ids: Id[], label?: string) => void;
  convertRoomToWalls: (id: Id) => Id[];
  addUnderlay: (underlay: Underlay, asset: AssetRef) => void;
  updateUnderlay: (id: Id, patch: Partial<Underlay>, label?: string) => void;
  removeUnderlay: (id: Id) => void;
  /** Plaatst een product: kopieert het product (met bestandsverwijzingen) naar het project. */
  placeProduct: (product: Product, floorId: Id, position: Vec2, rotation?: number, options?: { materials?: Material[]; elevation?: number }) => Id | null;
  /** Werkt de projectkopie van een product bij (bijvoorbeeld na bewerken in de bibliotheek). */
  syncProduct: (product: Product, materials?: Material[]) => void;
  /** Materiaal op een oppervlak; null = terug naar de standaardafwerking. */
  applyMaterial: (target: SurfaceTarget, material: Material | null, label?: string) => void;
  /** Zelfde materiaal op meerdere oppervlakken in één stap (één undo). */
  applyMaterialMany: (targets: SurfaceTarget[], material: Material | null, label?: string) => void;
  updateFinish: (target: SurfaceTarget, patch: Partial<SurfaceFinish>, label?: string) => void;
  createVariant: (name: string, mode: 'duplicate' | 'empty', sourceId?: Id) => Id;
  switchVariant: (id: Id) => void;
  /** Wisselen zonder geschiedenis (voor opnames in de vergelijkingsmodus); de projectstaat blijft consistent. */
  switchVariantSilently: (id: Id) => void;
  renameVariant: (id: Id, name: string) => void;
  setVariantNotes: (id: Id, notes: string) => void;
  removeVariant: (id: Id) => boolean;
  setFinalVariant: (id: Id | null) => void;
  setVariantArchitecture: (id: Id, own: boolean) => void;
  copyToVariants: (what: Parameters<typeof copyToVariantsFn>[1], targets: Id[], label?: string) => { copied: number; skipped: string[] };
  replaceFurniture: (next: FurnitureElement, product: Product, label?: string) => void;
  setTreatment: (openingId: Id, treatment: import('../model/planning').WindowTreatment | null, material?: Material | null, label?: string) => void;
  updateOrder: (key: string, patch: Partial<OrderInfo>, label?: string) => void;
  setBudget: (patch: Partial<Omit<BudgetSettings, 'items'>>, label?: string) => void;
  upsertBudgetItem: (item: BudgetItem) => void;
  removeBudgetItem: (id: Id) => void;
  saveMoodboard: (board: Moodboard, assets: AssetRef[], label?: string) => void;
  removeMoodboard: (id: Id) => void;
  addRender: (render: SavedRender, asset: AssetRef) => void;
  removeRender: (id: Id) => void;
  addLight: (light: LightElement, label?: string) => void;
  updateLight: (id: Id, patch: Partial<Omit<LightElement, 'spec'>> & { spec?: Partial<LightSpec> }, label?: string) => void;
  removeLight: (id: Id) => void;
  setSun: (patch: Partial<SunSettings>, label?: string) => void;
  addCamera: (camera: SavedCamera) => void;
  updateCamera: (id: Id, patch: Partial<SavedCamera>, label?: string) => void;
  removeCamera: (id: Id) => void;
  /** Materiaal met dezelfde legrichting en startpunt op meerdere vloeren (doorlopend patroon), één undo. */
  applyFloorMany: (areaIds: string[], material: Material, patch: Partial<SurfaceFinish>, transitions: boolean | null, label?: string) => void;
  /** Werkt de projectkopie van een materiaal bij (bijv. na bewerken in de bibliotheek). */
  syncMaterial: (material: Material) => void;
}

/** Zet een product (met zijn bestanden) in het project, of werkt het bij. */
function upsertProduct(draft: Project, product: Product) {
  const copy = structuredClone(product);
  const i = draft.products.findIndex((p) => p.id === product.id);
  if (i >= 0) draft.products[i] = copy;
  else draft.products.push(copy);
  for (const ref of productAssetRefs(product)) if (!draft.assets.some((a) => a.id === ref.id)) draft.assets.push(ref);
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function pushHistory(past: HistoryEntry[], entry: HistoryEntry): HistoryEntry[] {
  const next = [...past, entry];
  return next.length > HISTORY_LIMIT ? next.slice(next.length - HISTORY_LIMIT) : next;
}

function nextName(elements: DesignElement[], base: string): string {
  const used = new Set(elements.map((e) => e.name));
  let i = 1;
  while (used.has(`${base} ${i}`)) i += 1;
  return `${base} ${i}`;
}

export const useProjectStore = create<ProjectState>()((set, get) => ({
  project: createProject(),
  past: [],
  future: [],
  revision: 0,
  savedRevision: -1,
  lastSavedAt: null,
  transientStart: null,

  commit: (label, mutate) => {
    const { project, past, revision } = get();
    const draft = clone(project);
    mutate(draft);
    if (JSON.stringify(draft) === JSON.stringify(project)) return;
    draft.updatedAt = new Date().toISOString();
    set({
      project: draft,
      past: pushHistory(past, { project, label }),
      future: [],
      revision: revision + 1,
    });
  },

  beginTransient: () => {
    set({ transientStart: get().project });
  },

  updateTransient: (mutate) => {
    const draft = clone(get().project);
    mutate(draft);
    set({ project: draft });
  },

  endTransient: (label) => {
    const { transientStart, project, past, revision } = get();
    if (!transientStart) return;
    if (JSON.stringify(transientStart) === JSON.stringify(project)) {
      set({ transientStart: null });
      return;
    }
    set({
      transientStart: null,
      project: { ...project, updatedAt: new Date().toISOString() },
      past: pushHistory(past, { project: transientStart, label }),
      future: [],
      revision: revision + 1,
    });
  },

  undo: () => {
    const { past, future, project, revision } = get();
    const entry = past[past.length - 1];
    if (!entry) return;
    set({
      project: entry.project,
      past: past.slice(0, -1),
      future: [{ project, label: entry.label }, ...future],
      revision: revision + 1,
    });
  },

  redo: () => {
    const { past, future, project, revision } = get();
    const entry = future[0];
    if (!entry) return;
    set({
      project: entry.project,
      past: pushHistory(past, { project, label: entry.label }),
      future: future.slice(1),
      revision: revision + 1,
    });
  },

  loadProject: (project, options = {}) => {
    const revision = get().revision + 1;
    set({
      project,
      past: [],
      future: [],
      revision,
      savedRevision: options.saved ? revision : -1,
      lastSavedAt: options.saved ? project.updatedAt : null,
      transientStart: null,
    });
  },

  newProject: (options) => get().loadProject(createProject(undefined, options)),

  markSaved: (savedAt, revision) => set({ savedRevision: revision ?? get().revision, lastSavedAt: savedAt }),

  updateSettings: (settings) => {
    const { project, revision } = get();
    set({
      project: { ...project, settings: { ...project.settings, ...settings } },
      revision: revision + 1,
    });
  },

  renameProject: (name) =>
    get().commit('Project hernoemen', (draft) => {
      draft.name = name.trim() || draft.name;
    }),

  updateElement: (id, patch, label = 'Eigenschap wijzigen') =>
    get().commit(label, (draft) => {
      const index = draft.elements.findIndex((e) => e.id === id);
      if (index === -1) return;
      draft.elements[index] = { ...draft.elements[index], ...patch } as DesignElement;
    }),

  addRoom: (floorId) => {
    const room = createRoom(floorId, { name: nextName(get().project.elements, 'Kamer') });
    get().commit('Kamer toevoegen', (draft) => {
      draft.elements.push(room);
    });
    return room.id;
  },

  addBlock: (floorId, overrides = {}) => {
    const block = createBlock(floorId, {
      name: nextName(get().project.elements, 'Blok'),
      ...overrides,
    });
    get().commit('Blok toevoegen', (draft) => {
      draft.elements.push(block);
    });
    return block.id;
  },

  removeElement: (id) => get().removeElements([id]),

  removeElements: (ids, label = 'Verwijderen') =>
    get().commit(label, (draft) => {
      const remove = new Set(ids);
      // Openingen verdwijnen met hun muur.
      for (const e of draft.elements) if (e.type === 'opening' && remove.has(e.wallId)) remove.add(e.id);
      draft.elements = draft.elements.filter((e) => !remove.has(e.id));
      // Lampen: direct gekozen, of gekoppeld aan een verwijderd meubel.
      draft.lights = draft.lights.filter((l) => !remove.has(l.id) && !(l.furnitureId && remove.has(l.furnitureId)));
      draft.cameras = draft.cameras.filter((c) => !remove.has(c.id));
    }),

  addElements: (elements, label) =>
    get().commit(label, (draft) => {
      draft.elements.push(...elements);
    }),

  convertRoomToWalls: (id) => {
    const room = get().project.elements.find((e) => e.id === id);
    if (!room || room.type !== 'room') return [];
    const { walls, area } = roomToWalls(room);
    get().commit(`${room.name} omzetten naar muren`, (draft) => {
      draft.elements = draft.elements.filter((e) => e.id !== id);
      draft.elements.push(area, ...walls);
    });
    return walls.map((w) => w.id);
  },

  placeProduct: (product, floorId, position, rotation = 0, options = {}) => {
    if (!product.width || !product.depth || !product.height) return null;
    const furniture: FurnitureElement = {
      id: createId('furniture'),
      type: 'furniture',
      name: product.name || 'Product',
      floorId,
      productId: product.id,
      position: { x: Math.round(position.x * 10000) / 10000, z: Math.round(position.z * 10000) / 10000 },
      elevation: 0,
      rotation,
      width: product.width,
      depth: product.depth,
      height: product.height,
      sizeLocked: true,
      slotOverrides: {},
    };
    // Hanglampen hangen standaard tegen het plafond.
    if (product.model?.kind === 'parametric' && product.model.shape === 'lamp' && product.model.params.kind === 'pendant') {
      const floor = get().project.floors.find((f) => f.id === floorId);
      if (floor) furniture.elevation = Math.max(0, Math.round((floor.height - product.height) * 10000) / 10000);
    }
    if (product.model?.kind === 'custom') furniture.elevation = options.elevation ?? designElevation(product.model.design);
    get().commit(`${furniture.name} plaatsen`, (draft) => {
      upsertProduct(draft, product);
      // Materialen die het (maatwerk)ontwerp gebruikt, gaan als kopie mee het project in.
      for (const m of options.materials ?? []) if (!draft.materials.some((x) => x.id === m.id)) upsertMaterial(draft, m);
      draft.elements.push(furniture);
    });
    return furniture.id;
  },

  syncProduct: (product, materials = []) =>
    get().commit(`${product.name} bijwerken uit bibliotheek`, (draft) => {
      upsertProduct(draft, product);
      for (const m of materials) upsertMaterial(draft, m);
      for (const e of draft.elements) {
        if (e.type === 'furniture' && e.productId === product.id && e.sizeLocked && product.width && product.depth && product.height) {
          e.width = product.width;
          e.depth = product.depth;
          e.height = product.height;
        }
      }
    }),

  applyMaterial: (target, material, label) => get().applyMaterialMany([target], material, label),

  applyMaterialMany: (targets, material, label) =>
    get().commit(label ?? (material ? `${material.name} toepassen` : 'Materiaal verwijderen'), (draft) => {
      if (material) upsertMaterial(draft, material);
      for (const t of targets) patchFinish(draft, t, { materialId: material?.id ?? null });
    }),

  createVariant: (name, mode, sourceId) => {
    let id = '';
    get().commit(`Variant “${name}” maken`, (draft) => {
      const v = mode === 'empty' ? emptyVariantFn(draft, name) : duplicateVariantFn(draft, sourceId ?? draft.activeVariantId, name);
      id = v.id;
      switchVariantFn(draft, v.id);
    });
    return id;
  },
  switchVariant: (id) => {
    const v = get().project.variants.find((x) => x.id === id);
    if (!v || id === get().project.activeVariantId) return;
    get().commit(`Naar variant “${v.name}”`, (draft) => {
      switchVariantFn(draft, id);
    });
  },
  switchVariantSilently: (id) => {
    const { project, revision } = get();
    if (id === project.activeVariantId) return;
    const draft = clone(project);
    if (switchVariantFn(draft, id)) set({ project: draft, revision: revision + 1 });
  },
  renameVariant: (id, name) =>
    get().commit('Variant hernoemen', (draft) => {
      const v = draft.variants.find((x) => x.id === id);
      if (v && name.trim()) v.name = name.trim();
    }),
  setVariantNotes: (id, notes) =>
    get().commit('Notitie variant', (draft) => {
      const v = draft.variants.find((x) => x.id === id);
      if (v) v.notes = notes;
    }),
  removeVariant: (id) => {
    if (get().project.variants.length <= 1) return false;
    const v = get().project.variants.find((x) => x.id === id);
    get().commit(`Variant “${v?.name ?? ''}” verwijderen`, (draft) => {
      removeVariantFn(draft, id);
    });
    return true;
  },
  setFinalVariant: (id) =>
    get().commit(id ? 'Definitief ontwerp kiezen' : 'Definitief ontwerp intrekken', (draft) => {
      for (const v of draft.variants) v.final = v.id === id;
    }),
  setVariantArchitecture: (id, own) =>
    get().commit(own ? 'Eigen plattegrond voor variant' : 'Gedeelde plattegrond voor variant', (draft) => {
      setOwnArchitectureFn(draft, id, own);
    }),
  copyToVariants: (what, targets, label = 'Naar andere varianten kopiëren') => {
    let result = { copied: 0, skipped: [] as string[] };
    get().commit(label, (draft) => {
      result = copyToVariantsFn(draft, what, targets);
    });
    return result;
  },

  replaceFurniture: (next, product, label = 'Product vervangen') =>
    get().commit(label, (draft) => {
      upsertProduct(draft, product);
      const i = draft.elements.findIndex((e) => e.id === next.id);
      if (i >= 0) draft.elements[i] = structuredClone(next);
    }),
  setTreatment: (openingId, treatment, material, label = 'Raambekleding wijzigen') =>
    get().commit(label, (draft) => {
      const o = draft.elements.find((e) => e.id === openingId);
      if (!o || o.type !== 'opening') return;
      if (material) upsertMaterial(draft, material);
      o.treatment = treatment ? structuredClone(treatment) : null;
    }),
  updateOrder: (key, patch, label = 'Bestelgegevens wijzigen') =>
    get().commit(label, (draft) => {
      draft.orders[key] = { ...(draft.orders[key] ?? defaultOrder()), ...patch };
    }),
  setBudget: (patch, label = 'Budget wijzigen') =>
    get().commit(label, (draft) => {
      Object.assign(draft.budget, patch);
    }),
  upsertBudgetItem: (item) =>
    get().commit('Budgetpost wijzigen', (draft) => {
      const i = draft.budget.items.findIndex((x) => x.id === item.id);
      if (i >= 0) draft.budget.items[i] = structuredClone(item);
      else draft.budget.items.push(structuredClone(item));
    }),
  removeBudgetItem: (id) =>
    get().commit('Budgetpost verwijderen', (draft) => {
      draft.budget.items = draft.budget.items.filter((x) => x.id !== id);
    }),
  saveMoodboard: (board, assets, label = 'Moodboard wijzigen') =>
    get().commit(label, (draft) => {
      const next = { ...structuredClone(board), updatedAt: new Date().toISOString() };
      const i = draft.moodboards.findIndex((x) => x.id === board.id);
      if (i >= 0) draft.moodboards[i] = next;
      else draft.moodboards.push(next);
      for (const a of assets) if (!draft.assets.some((x) => x.id === a.id)) draft.assets.push(a);
    }),
  removeMoodboard: (id) =>
    get().commit('Moodboard verwijderen', (draft) => {
      draft.moodboards = draft.moodboards.filter((x) => x.id !== id);
    }),
  addRender: (render, asset) =>
    get().commit(`Render “${render.name}” opslaan`, (draft) => {
      draft.renders.push(structuredClone(render));
      if (!draft.assets.some((x) => x.id === asset.id)) draft.assets.push(asset);
    }),
  removeRender: (id) =>
    get().commit('Render verwijderen', (draft) => {
      draft.renders = draft.renders.filter((x) => x.id !== id);
    }),

  addLight: (light, label) =>
    get().commit(label ?? `${light.name} toevoegen`, (draft) => {
      draft.lights.push(structuredClone(light));
    }),
  updateLight: (id, patch, label = 'Lamp wijzigen') =>
    get().commit(label, (draft) => {
      const l = draft.lights.find((x) => x.id === id);
      if (!l) return;
      const { spec, ...rest } = patch;
      Object.assign(l, rest);
      if (spec) Object.assign(l.spec, spec);
    }),
  removeLight: (id) =>
    get().commit('Lamp verwijderen', (draft) => {
      draft.lights = draft.lights.filter((l) => l.id !== id);
    }),
  setSun: (patch, label = 'Daglicht wijzigen') =>
    get().commit(label, (draft) => {
      Object.assign(draft.sun, patch);
    }),
  addCamera: (camera) =>
    get().commit(`${camera.name} opslaan`, (draft) => {
      draft.cameras.push(structuredClone(camera));
    }),
  updateCamera: (id, patch, label = 'Camera wijzigen') =>
    get().commit(label, (draft) => {
      const c = draft.cameras.find((x) => x.id === id);
      if (c) Object.assign(c, patch);
    }),
  removeCamera: (id) =>
    get().commit('Camera verwijderen', (draft) => {
      draft.cameras = draft.cameras.filter((c) => c.id !== id);
    }),

  applyFloorMany: (areaIds, material, patch, transitions, label) =>
    get().commit(label ?? `${material.name} op ${areaIds.length} ${areaIds.length === 1 ? 'vloer' : 'vloeren'}`, (draft) => {
      upsertMaterial(draft, material);
      for (const areaId of areaIds) patchFinish(draft, { kind: 'floor', areaId }, { ...patch, materialId: material.id });
      if (transitions !== null) draft.settings.transitionProfiles = transitions;
    }),

  updateFinish: (target, patch, label = 'Afwerking wijzigen') =>
    get().commit(label, (draft) => {
      patchFinish(draft, target, patch);
    }),

  syncMaterial: (material) =>
    get().commit(`${material.name} bijwerken`, (draft) => {
      if (draft.materials.some((m) => m.id === material.id)) upsertMaterial(draft, material);
    }),

  addUnderlay: (underlay, asset) =>
    get().commit('Onderlegger toevoegen', (draft) => {
      draft.underlays.push(underlay);
      if (!draft.assets.some((a) => a.id === asset.id)) draft.assets.push(asset);
    }),

  updateUnderlay: (id, patch, label = 'Onderlegger wijzigen') =>
    get().commit(label, (draft) => {
      const u = draft.underlays.find((x) => x.id === id);
      if (u) Object.assign(u, patch);
    }),

  removeUnderlay: (id) =>
    get().commit('Onderlegger verwijderen', (draft) => {
      const u = draft.underlays.find((x) => x.id === id);
      draft.underlays = draft.underlays.filter((x) => x.id !== id);
      if (u && !draft.underlays.some((x) => x.assetId === u.assetId)) draft.assets = draft.assets.filter((a) => a.id !== u.assetId);
    }),

  duplicateElement: (id) => {
    const source = get().project.elements.find((e) => e.id === id);
    if (!source) return null;
    const copy = clone(source);
    copy.id = createId(source.type);
    copy.name = `${source.name} (kopie)`;
    const shift = (p: { x: number; z: number }) => ({ x: p.x + 0.5, z: p.z + 0.5 });
    const extra: DesignElement[] = [];
    if (copy.type === 'room' || copy.type === 'block' || copy.type === 'furniture') copy.position = shift(copy.position);
    if (copy.type === 'wall' || copy.type === 'dimension' || copy.type === 'guide') {
      copy.a = shift(copy.a);
      copy.b = shift(copy.b);
    }
    if (copy.type === 'area') copy.points = copy.points.map(shift);
    if (copy.type === 'opening') copy.offset += copy.width + 0.1;
    if (copy.type === 'wall') {
      for (const o of get().project.elements) {
        if (o.type === 'opening' && o.wallId === source.id) extra.push({ ...clone(o), id: createId('opening'), wallId: copy.id });
      }
    }
    get().commit('Dupliceren', (draft) => {
      draft.elements.push(copy, ...extra);
    });
    return copy.id;
  },

  addFloor: () => {
    const floors = get().project.floors;
    const top = floors.reduce((a, b) => (b.elevation > a.elevation ? b : a));
    const floor = createFloor(`Verdieping ${floors.length}`, top.elevation + top.height, top.height);
    get().commit('Verdieping toevoegen', (draft) => {
      draft.floors.push(floor);
    });
    return floor.id;
  },

  updateFloor: (id, patch) =>
    get().commit('Verdieping wijzigen', (draft) => {
      const floor = draft.floors.find((f) => f.id === id);
      if (floor) Object.assign(floor, patch);
    }),

  renameFloor: (id, name) =>
    get().commit('Verdieping hernoemen', (draft) => {
      const floor = draft.floors.find((f) => f.id === id);
      if (floor && name.trim()) floor.name = name.trim();
    }),
}));

export const selectCanUndo = (s: ProjectState) => s.past.length > 0;
export const selectCanRedo = (s: ProjectState) => s.future.length > 0;
export const selectIsDirty = (s: ProjectState) => s.revision !== s.savedRevision;
