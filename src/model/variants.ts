import type { LightElement, SavedCamera } from './lighting';
import { emptyFinish, type DesignElement, type Id, type Project } from './types';

/**
 * Ontwerpvarianten (fase 7).
 *
 * Eén woning, meerdere interieurontwerpen. De actieve variant staat "live" in
 * project.elements / lights / cameras, zodat alle bestaande functies ongewijzigd werken.
 * Niet-actieve varianten bewaren hun eigen kopie in `design`.
 *
 * Bouwkundige elementen (muren, openingen, ruimtes, maatlijnen) worden gedeeld tussen
 * varianten met een gedeelde plattegrond: hun vorm komt dan uit de actieve variant.
 * De afwerking op die elementen (wandzijden, vloer, plafond, raambekleding) hoort
 * altijd bij de variant zelf. Een variant met een eigen plattegrond deelt niets.
 */

export interface VariantDesign {
  elements: DesignElement[];
  lights: LightElement[];
  cameras: SavedCamera[];
}

export interface DesignVariant {
  id: Id;
  name: string;
  notes: string;
  /** Gemarkeerd als definitief ontwerp (maximaal één). */
  final: boolean;
  /** Eigen plattegrond: bouwkundige wijzigingen gelden alleen voor deze variant. */
  ownArchitecture: boolean;
  createdAt: string;
  updatedAt: string;
  /** Opgeslagen staat; null voor de actieve variant. */
  design: VariantDesign | null;
}

export const ARCHITECTURE_TYPES = new Set<DesignElement['type']>(['wall', 'opening', 'area', 'room', 'dimension', 'guide']);
export const isArchitecture = (e: DesignElement) => ARCHITECTURE_TYPES.has(e.type);

export const VARIANT_SUGGESTIONS = ['Warm Olive Living', 'Modern Organic', 'Japandi', 'Hotel Chique', 'Eigen ontwerp'];

/** De ontwerpdelen van een bouwkundig element (afwerking), los van de vorm. */
function designFieldsOf(e: DesignElement): Partial<DesignElement> {
  switch (e.type) {
    case 'wall':
      return { faces: structuredClone(e.faces) } as Partial<DesignElement>;
    case 'area':
      return { finish: structuredClone(e.finish), ceiling: e.ceiling ? structuredClone(e.ceiling) : undefined } as Partial<DesignElement>;
    case 'opening':
      return { treatment: e.treatment ? structuredClone(e.treatment) : null } as Partial<DesignElement>;
    default:
      return {};
  }
}

/** Standaardafwerking voor een bouwkundig element dat in deze variant nog niet bestond. */
function defaultDesignFields(e: DesignElement): Partial<DesignElement> {
  switch (e.type) {
    case 'wall':
      return { faces: { left: emptyFinish(), right: emptyFinish() } } as Partial<DesignElement>;
    case 'area':
      return { finish: emptyFinish(), ceiling: emptyFinish() } as Partial<DesignElement>;
    case 'opening':
      return { treatment: null } as Partial<DesignElement>;
    default:
      return {};
  }
}

/**
 * Bouwkundige vorm uit `source`, afwerking en inrichting uit `target`.
 * Nieuwe bouwkundige elementen krijgen de standaardafwerking (geen afwerking van een andere variant).
 */
export function mergeArchitecture(source: DesignElement[], target: DesignElement[]): DesignElement[] {
  const byId = new Map(target.map((e) => [e.id, e]));
  const arch = source
    .filter(isArchitecture)
    .map((e) => {
      const own = byId.get(e.id);
      const fields = own && own.type === e.type ? designFieldsOf(own) : defaultDesignFields(e);
      return { ...structuredClone(e), ...fields } as DesignElement;
    });
  const design = target.filter((e) => !isArchitecture(e));
  return [...arch, ...structuredClone(design)];
}

export function activeVariant(p: Project): DesignVariant | undefined {
  return p.variants.find((v) => v.id === p.activeVariantId);
}

/** De volledige ontwerpstaat van een variant, zonder het project te wijzigen. */
export function variantState(p: Project, variantId: Id): VariantDesign {
  const active = activeVariant(p);
  if (variantId === p.activeVariantId || !active) return { elements: p.elements, lights: p.lights, cameras: p.cameras };
  const v = p.variants.find((x) => x.id === variantId);
  if (!v || !v.design) return { elements: p.elements, lights: p.lights, cameras: p.cameras };
  if (!v.ownArchitecture && !active.ownArchitecture) return { ...v.design, elements: mergeArchitecture(p.elements, v.design.elements) };
  return v.design;
}

/** Geeft de staat van de actieve variant door aan gedeelde varianten (alleen de vorm). */
function propagateArchitecture(p: Project): void {
  const active = activeVariant(p);
  if (!active || active.ownArchitecture) return;
  for (const v of p.variants) {
    if (v.id === active.id || v.ownArchitecture || !v.design) continue;
    v.design.elements = mergeArchitecture(p.elements, v.design.elements);
  }
}

/** Wisselt van variant (muteert het concept-project). */
export function switchVariant(p: Project, targetId: Id): boolean {
  if (targetId === p.activeVariantId) return false;
  const target = p.variants.find((v) => v.id === targetId);
  const current = activeVariant(p);
  if (!target || !target.design || !current) return false;
  propagateArchitecture(p);
  current.design = { elements: p.elements, lights: p.lights, cameras: p.cameras };
  const d = target.design;
  p.elements = d.elements;
  p.lights = d.lights;
  p.cameras = d.cameras;
  target.design = null;
  p.activeVariantId = target.id;
  return true;
}

export function newVariantId(): Id {
  return `variant-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
}

/** Nieuwe variant als kopie van een bestaande (standaard de actieve). Ids van inrichting blijven uniek per variant. */
export function duplicateVariant(p: Project, sourceId: Id, name: string, now = new Date().toISOString()): DesignVariant {
  const src = variantState(p, sourceId);
  const source = p.variants.find((v) => v.id === sourceId);
  const v: DesignVariant = {
    id: newVariantId(),
    name,
    notes: '',
    final: false,
    ownArchitecture: source?.ownArchitecture ?? false,
    createdAt: now,
    updatedAt: now,
    design: structuredClone(src),
  };
  p.variants.push(v);
  return v;
}

/** Een nieuwe, lege variant: zelfde plattegrond (gedeeld), zonder inrichting en afwerking. */
export function emptyVariant(p: Project, name: string, now = new Date().toISOString()): DesignVariant {
  const base = p.elements.filter(isArchitecture);
  const elements = base.map((e) => ({ ...structuredClone(e), ...defaultDesignFields(e) }) as DesignElement);
  const v: DesignVariant = { id: newVariantId(), name, notes: '', final: false, ownArchitecture: false, createdAt: now, updatedAt: now, design: { elements, lights: [], cameras: [] } };
  p.variants.push(v);
  return v;
}

/** Verwijdert een variant (niet de laatste). Is het de actieve, dan wordt eerst gewisseld. */
export function removeVariant(p: Project, id: Id): boolean {
  if (p.variants.length <= 1) return false;
  if (id === p.activeVariantId) {
    const other = p.variants.find((v) => v.id !== id)!;
    switchVariant(p, other.id);
  }
  p.variants = p.variants.filter((v) => v.id !== id);
  p.renders = p.renders.filter((r) => r.variantId !== id);
  for (const m of p.moodboards) if (m.variantId === id) m.variantId = null;
  for (const b of p.budget.items) if (b.variantId === id) b.variantId = null;
  return true;
}

/**
 * Eigen of gedeelde plattegrond. Van gedeeld naar eigen: de huidige vorm wordt eerst nog aan
 * de andere gedeelde varianten doorgegeven, daarna staat deze variant los. Van eigen naar gedeeld:
 * deze variant neemt de gedeelde plattegrond over (afwerking en inrichting blijven).
 */
export function setOwnArchitecture(p: Project, id: Id, own: boolean): void {
  const v = p.variants.find((x) => x.id === id);
  if (!v || v.ownArchitecture === own) return;
  if (id === p.activeVariantId) {
    if (own) {
      propagateArchitecture(p);
      v.ownArchitecture = true;
      return;
    }
    const shared = p.variants.find((x) => x.id !== id && !x.ownArchitecture && x.design);
    v.ownArchitecture = false;
    if (shared?.design) p.elements = mergeArchitecture(shared.design.elements, p.elements);
    return;
  }
  if (!v.design) return;
  if (own) {
    // Vastleggen wat deze variant nu ziet.
    v.design = structuredClone(variantState(p, id));
    v.ownArchitecture = true;
  } else {
    const active = activeVariant(p);
    const source = active && !active.ownArchitecture ? p.elements : p.variants.find((x) => x.id !== id && !x.ownArchitecture && x.design)?.design?.elements;
    v.ownArchitecture = false;
    if (source) v.design.elements = mergeArchitecture(source, v.design.elements);
  }
}

const newId = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * Kopieert inrichting (meubels, maatwerk, lampen) of afwerking naar andere varianten.
 * Inrichting krijgt nieuwe ids; afwerking gaat naar hetzelfde bouwkundige element als dat bestaat.
 */
export function copyToVariants(
  p: Project,
  what: { elementIds?: Id[]; lightIds?: Id[]; finishOf?: { kind: 'wall'; wallId: Id; side: 'left' | 'right' } | { kind: 'floor' | 'ceiling'; areaId: Id } | { kind: 'treatment'; openingId: Id } },
  targetIds: Id[],
): { copied: number; skipped: string[] } {
  const skipped: string[] = [];
  let copied = 0;
  const source = { elements: p.elements, lights: p.lights };
  for (const tid of targetIds) {
    if (tid === p.activeVariantId) continue;
    const t = p.variants.find((v) => v.id === tid);
    if (!t?.design) continue;
    // Gedeelde plattegrond eerst bijwerken, zodat afwerking op het juiste element landt.
    if (!t.ownArchitecture && !activeVariant(p)?.ownArchitecture) t.design.elements = mergeArchitecture(p.elements, t.design.elements);
    for (const id of what.elementIds ?? []) {
      const e = source.elements.find((x) => x.id === id);
      if (!e || isArchitecture(e)) continue;
      const copy = { ...structuredClone(e), id: newId(e.type) } as DesignElement;
      t.design.elements.push(copy);
      copied += 1;
      // Gekoppelde lampen gaan mee.
      for (const l of source.lights.filter((x) => x.furnitureId === id)) t.design.lights.push({ ...structuredClone(l), id: newId('light'), furnitureId: copy.id });
    }
    for (const id of what.lightIds ?? []) {
      const l = source.lights.find((x) => x.id === id);
      if (!l || l.furnitureId) continue;
      t.design.lights.push({ ...structuredClone(l), id: newId('light') });
      copied += 1;
    }
    const f = what.finishOf;
    if (f) {
      const srcId = f.kind === 'wall' ? f.wallId : f.kind === 'treatment' ? f.openingId : f.areaId;
      const src = source.elements.find((e) => e.id === srcId);
      const dst = t.design.elements.find((e) => e.id === srcId);
      if (!src || !dst || dst.type !== src.type) {
        skipped.push(`${t.name}: dit oppervlak bestaat niet in deze variant`);
        continue;
      }
      if (f.kind === 'wall' && src.type === 'wall' && dst.type === 'wall') dst.faces[f.side] = structuredClone(src.faces[f.side]);
      if ((f.kind === 'floor' || f.kind === 'ceiling') && src.type === 'area' && dst.type === 'area') {
        if (f.kind === 'floor') dst.finish = structuredClone(src.finish);
        else dst.ceiling = structuredClone(src.ceiling);
      }
      if (f.kind === 'treatment' && src.type === 'opening' && dst.type === 'opening') dst.treatment = src.treatment ? structuredClone(src.treatment) : null;
      copied += 1;
    }
    t.updatedAt = new Date().toISOString();
  }
  return { copied, skipped };
}
