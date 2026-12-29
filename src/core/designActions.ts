import { clearances, convexOverlap, footprintCorners, footprintOf } from './furniture';
import { placementConflicts } from './replace';
import { computeWallGeometries } from './walls';
import { createId } from './ids';
import { productAssetRefs, type Product } from '../model/product';
import { materialAssetRefs, type Material } from '../model/materials';
import { patchFinish, targetKey, type SurfaceTarget } from '../model/surfaceTarget';
import type { DesignElement, FurnitureElement, OpeningElement, Project, Vec2, WallElement } from '../model/types';

/**
 * Ontwerpacties (fase 8.4 en 8.6): de enige manier waarop de AI-ontwerper en de assistent het
 * project mogen veranderen. Elke actie wordt vooraf gecontroleerd (bestaat het, is het
 * vergrendeld, botst het met muren, meubels, deuren of ramen, blijft er een doorloop) en pas
 * na goedkeuring in één stap (één keer ongedaan te maken) toegepast. Muren, deuren en ramen
 * zitten bewust níet in de acties: die past de AI nooit aan.
 */

export type DesignAction =
  | { type: 'move'; elementId: string; x: number; z: number; rotationDeg?: number; reason?: string }
  | { type: 'rotate'; elementId: string; rotationDeg: number; reason?: string }
  | { type: 'add_product'; productId: string; x: number; z: number; rotationDeg?: number; floorId?: string; reason?: string }
  | { type: 'remove'; elementId: string; reason?: string }
  | { type: 'replace_product'; elementId: string; productId: string; reason?: string }
  | { type: 'set_material'; target: SurfaceTarget; materialId: string; reason?: string };

export interface ActionCheck {
  action: DesignAction;
  ok: boolean;
  problems: string[];
  warnings: string[];
  label: string;
}

export interface ActionContext {
  /** Producten die de AI mag gebruiken (bibliotheek en project). */
  products: Product[];
  materials: Material[];
}

const deg = (r: number) => (r * Math.PI) / 180;
const MIN_WALKWAY = 0.6;

function productById(project: Project, ctx: ActionContext, id: string): Product | undefined {
  return project.products.find((p) => p.id === id) ?? ctx.products.find((p) => p.id === id);
}

/** Valideert ruwe AI-uitvoer naar acties; onbekende vormen vallen weg. */
export function parseActions(raw: unknown): { actions: DesignAction[]; rejected: number } {
  if (!Array.isArray(raw)) return { actions: [], rejected: 0 };
  const out: DesignAction[] = [];
  let rejected = 0;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  for (const a of raw) {
    if (!a || typeof a !== 'object') {
      rejected += 1;
      continue;
    }
    const r = a as Record<string, unknown>;
    const reason = typeof r.reason === 'string' ? r.reason.slice(0, 240) : undefined;
    const t = r.type;
    if (t === 'move' && s(r.elementId) && n(r.x) !== null && n(r.z) !== null) out.push({ type: 'move', elementId: s(r.elementId)!, x: n(r.x)!, z: n(r.z)!, rotationDeg: n(r.rotationDeg) ?? undefined, reason });
    else if (t === 'rotate' && s(r.elementId) && n(r.rotationDeg) !== null) out.push({ type: 'rotate', elementId: s(r.elementId)!, rotationDeg: n(r.rotationDeg)!, reason });
    else if (t === 'add_product' && s(r.productId) && n(r.x) !== null && n(r.z) !== null) out.push({ type: 'add_product', productId: s(r.productId)!, x: n(r.x)!, z: n(r.z)!, rotationDeg: n(r.rotationDeg) ?? 0, floorId: s(r.floorId) ?? undefined, reason });
    else if (t === 'remove' && s(r.elementId)) out.push({ type: 'remove', elementId: s(r.elementId)!, reason });
    else if (t === 'replace_product' && s(r.elementId) && s(r.productId)) out.push({ type: 'replace_product', elementId: s(r.elementId)!, productId: s(r.productId)!, reason });
    else if (t === 'set_material' && s(r.materialId) && r.target && typeof r.target === 'object') {
      const tg = r.target as Record<string, unknown>;
      let target: SurfaceTarget | null = null;
      if ((tg.kind === 'floor' || tg.kind === 'ceiling') && s(tg.areaId)) target = { kind: tg.kind, areaId: s(tg.areaId)! };
      else if (tg.kind === 'wall' && s(tg.wallId) && (tg.side === 'left' || tg.side === 'right')) target = { kind: 'wall', wallId: s(tg.wallId)!, side: tg.side };
      if (target) out.push({ type: 'set_material', target, materialId: s(r.materialId)!, reason });
      else rejected += 1;
    } else rejected += 1;
  }
  return { actions: out.slice(0, 40), rejected };
}

/** Draaicirkel van een deur, benaderd als vierkant aan de draaikant (deurbreedte × deurbreedte). */
export function doorSwingPolygon(door: OpeningElement, wall: WallElement): Vec2[] | null {
  if (door.kind !== 'door') return null;
  const dx = wall.b.x - wall.a.x;
  const dz = wall.b.z - wall.a.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return null;
  const u = { x: dx / len, z: dz / len };
  const left = { x: -u.z, z: u.x };
  const n = door.opensToRight ? { x: -left.x, z: -left.z } : left;
  const c = { x: wall.a.x + u.x * door.offset, z: wall.a.z + u.z * door.offset };
  const w = door.width;
  const t = wall.thickness / 2;
  const p = (along: number, out: number) => ({ x: c.x + u.x * along + n.x * out, z: c.z + u.z * along + n.z * out });
  return [p(-w / 2, t), p(w / 2, t), p(w / 2, t + w), p(-w / 2, t + w)];
}

function actionLabel(project: Project, ctx: ActionContext, a: DesignAction): string {
  const el = 'elementId' in a ? project.elements.find((e) => e.id === a.elementId) : undefined;
  const name = el?.name ?? ('elementId' in a ? `onbekend element (${a.elementId})` : '');
  switch (a.type) {
    case 'move':
      return `${name} verplaatsen`;
    case 'rotate':
      return `${name} draaien naar ${Math.round(a.rotationDeg)}°`;
    case 'add_product':
      return `${productById(project, ctx, a.productId)?.name ?? `onbekend product (${a.productId})`} toevoegen`;
    case 'remove':
      return `${name} verwijderen`;
    case 'replace_product':
      return `${name} vervangen door ${productById(project, ctx, a.productId)?.name ?? `onbekend product (${a.productId})`}`;
    case 'set_material':
      return `${ctx.materials.find((m) => m.id === a.materialId)?.name ?? project.materials.find((m) => m.id === a.materialId)?.name ?? 'onbekend materiaal'} op ${a.target.kind === 'floor' ? 'vloer' : a.target.kind === 'ceiling' ? 'plafond' : 'wand'}`;
  }
}

/**
 * Past één actie toe op een conceptproject. Geeft het betrokken meubel terug (voor de
 * geometrische controle) of een probleem als de actie niet kan.
 */
function applyOne(draft: Project, ctx: ActionContext, a: DesignAction, newId: () => string): { furniture?: FurnitureElement; problem?: string } {
  const locks = draft.aiLocks ?? { elementIds: [], surfaceKeys: [] };
  const findF = (id: string) => draft.elements.find((e): e is FurnitureElement => e.id === id && e.type === 'furniture');
  if ('elementId' in a) {
    const any = draft.elements.find((e) => e.id === a.elementId);
    if (!any) return { problem: 'Dit element bestaat niet (meer) in het ontwerp.' };
    if (any.type !== 'furniture') return { problem: 'De AI mag alleen meubels en producten aanpassen, geen muren, deuren of ramen.' };
    if (locks.elementIds.includes(a.elementId)) return { problem: 'Dit product is vergrendeld.' };
  }
  switch (a.type) {
    case 'move': {
      const f = findF(a.elementId)!;
      f.position = { x: Math.round(a.x * 1000) / 1000, z: Math.round(a.z * 1000) / 1000 };
      if (a.rotationDeg !== undefined) f.rotation = deg(a.rotationDeg);
      return { furniture: f };
    }
    case 'rotate': {
      const f = findF(a.elementId)!;
      f.rotation = deg(a.rotationDeg);
      return { furniture: f };
    }
    case 'remove': {
      draft.elements = draft.elements.filter((e) => e.id !== a.elementId);
      return {};
    }
    case 'add_product':
    case 'replace_product': {
      const product = productById(draft, ctx, a.productId);
      if (!product) return { problem: 'Dit product staat niet in je bibliotheek of het project.' };
      if (!product.width || !product.depth || !product.height) return { problem: 'Van dit product zijn de maten niet bekend.' };
      if (!draft.products.some((p) => p.id === product.id)) {
        draft.products.push(structuredClone(product));
        for (const ref of productAssetRefs(product)) if (!draft.assets.some((x) => x.id === ref.id)) draft.assets.push(ref);
      }
      if (a.type === 'replace_product') {
        const f = findF(a.elementId)!;
        f.productId = product.id;
        f.name = product.name || f.name;
        f.width = product.width;
        f.depth = product.depth;
        f.height = product.height;
        f.sizeLocked = true;
        f.slotOverrides = {};
        return { furniture: f };
      }
      const floorId = a.floorId && draft.floors.some((fl) => fl.id === a.floorId) ? a.floorId : draft.floors[0]?.id;
      if (!floorId) return { problem: 'Er is geen verdieping.' };
      const f: FurnitureElement = {
        id: newId(),
        type: 'furniture',
        name: product.name || 'Product',
        floorId,
        productId: product.id,
        position: { x: Math.round(a.x * 1000) / 1000, z: Math.round(a.z * 1000) / 1000 },
        elevation: 0,
        rotation: deg(a.rotationDeg ?? 0),
        width: product.width,
        depth: product.depth,
        height: product.height,
        sizeLocked: true,
        slotOverrides: {},
      };
      draft.elements.push(f);
      return { furniture: f };
    }
    case 'set_material': {
      if (locks.surfaceKeys.includes(targetKey(a.target))) return { problem: 'Dit oppervlak is vergrendeld.' };
      const material = draft.materials.find((m) => m.id === a.materialId) ?? ctx.materials.find((m) => m.id === a.materialId);
      if (!material) return { problem: 'Dit materiaal staat niet in je bibliotheek of het project.' };
      if (!draft.materials.some((m) => m.id === material.id)) {
        draft.materials.push(structuredClone(material));
        for (const ref of materialAssetRefs(material)) if (!draft.assets.some((x) => x.id === ref.id)) draft.assets.push(ref);
      }
      if (!patchFinish(draft, a.target, { materialId: material.id })) return { problem: 'Dit oppervlak bestaat niet.' };
      return {};
    }
  }
}

/** Doorloop vóór een meubel: te smal als er minder dan 60 cm tot de volgende muur of het volgende meubel is. */
function walkwayWarnings(f: FurnitureElement, elements: DesignElement[]): string[] {
  const onFloor = elements.filter((e) => e.floorId === f.floorId);
  const walls = onFloor.filter((e): e is WallElement => e.type === 'wall');
  const openings = onFloor.filter((e): e is OpeningElement => e.type === 'opening');
  const wallPolys = [...computeWallGeometries(walls, openings).values()].map((g) => g.footprint);
  const others = onFloor.filter((e): e is FurnitureElement => e.type === 'furniture' && e.id !== f.id && e.elevation < 0.9 && e.height > 0.2).map((o) => footprintCorners(footprintOf(o)));
  const out: string[] = [];
  for (const c of clearances(f, wallPolys, others, 3)) {
    if (c.direction === 'voor' && c.distance > 0.02 && c.distance < MIN_WALKWAY) out.push(`Doorloop vóór “${f.name}” is maar ${Math.round(c.distance * 100)} cm (aanbevolen minimaal ${MIN_WALKWAY * 100} cm).`);
  }
  return out;
}

function doorConflicts(f: FurnitureElement, elements: DesignElement[]): string[] {
  if (f.elevation > 2) return [];
  const poly = footprintCorners(footprintOf(f));
  const out: string[] = [];
  for (const o of elements) {
    if (o.type !== 'opening' || o.kind !== 'door' || o.floorId !== f.floorId) continue;
    const wall = elements.find((w): w is WallElement => w.id === o.wallId && w.type === 'wall');
    const swing = wall && doorSwingPolygon(o, wall);
    if (swing && convexOverlap(poly, swing)) out.push(`staat in de draaicirkel van deur “${o.name}”`);
  }
  return out;
}

/**
 * Controleert acties in volgorde op een kopie van het project. Elke actie ziet het resultaat van
 * de vorige geldige acties. Ongeldige acties worden overgeslagen (niet toegepast).
 */
export function checkActions(project: Project, actions: DesignAction[], ctx: ActionContext): ActionCheck[] {
  const draft = structuredClone(project);
  const floorH = (id: string) => draft.floors.find((f) => f.id === id)?.height ?? 2.6;
  let n = 0;
  const out: ActionCheck[] = [];
  for (const a of actions) {
    const label = actionLabel(project, ctx, a);
    const trial = structuredClone(draft);
    const r = applyOne(trial, ctx, a, () => `ai-preview-${(n += 1)}`);
    const problems: string[] = [];
    const warnings: string[] = [];
    if (r.problem) problems.push(r.problem);
    if (r.furniture) {
      const f = r.furniture;
      problems.push(...placementConflicts(f, trial.elements, floorH(f.floorId)).map((m) => (m.startsWith(f.name) ? m : `${f.name} ${m}`)));
      problems.push(...doorConflicts(f, trial.elements).map((m) => `${f.name} ${m}`));
      warnings.push(...walkwayWarnings(f, trial.elements));
    }
    const ok = problems.length === 0;
    if (ok) {
      // Geldig: doorvoeren in het concept zodat volgende acties hierop voortbouwen.
      draft.elements = trial.elements;
      draft.products = trial.products;
      draft.materials = trial.materials;
      draft.assets = trial.assets;
    }
    out.push({ action: a, ok, problems: [...new Set(problems)], warnings, label });
  }
  return out;
}

/** Past de goedgekeurde, geldige acties toe op een (concept)project. */
export function applyActions(draft: Project, actions: DesignAction[], ctx: ActionContext): { applied: number; skipped: number } {
  const checks = checkActions(draft, actions, ctx);
  let applied = 0;
  for (const c of checks) {
    if (!c.ok) continue;
    const r = applyOne(draft, ctx, c.action, () => createId('furniture'));
    if (!r.problem) applied += 1;
  }
  return { applied, skipped: checks.length - applied };
}
