import { checkProduct } from './validateProduct';
import { checkMaterial } from './validateMaterial';
import type { Material } from './materials';
import type { Product } from './product';
import { checkCameras, checkLights, checkSun } from './lighting';
import { checkBudget, checkOrders, checkRenders, checkTreatment } from './planning';
import { checkMoodboards } from './moodboard';
import type { DesignVariant } from './variants';
import { SCHEMA_VERSION, emptyFinish, type DesignElement, type Project, type SurfaceFinish, type Underlay } from './types';

/**
 * Validatie en migratie van projectdata.
 *
 * - Schema 1 (fase 1) wordt omgezet naar schema 2.
 * - Fatale fouten (geen id, geen verdieping) leveren een ProjectFormatError op.
 * - Losse ongeldige elementen worden overgeslagen en als waarschuwing gemeld,
 *   zodat de rest van het project bruikbaar blijft.
 */

export class ProjectFormatError extends Error {
  constructor(message: string, readonly details: string[] = []) {
    super(message);
  }
}

export interface ValidationResult {
  project: Project;
  warnings: string[];
}

type Raw = Record<string, unknown>;

const isObj = (x: unknown): x is Raw => !!x && typeof x === 'object' && !Array.isArray(x);
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isStr = (x: unknown): x is string => typeof x === 'string' && x.length > 0;
const isVec = (x: unknown) => isObj(x) && isNum(x.x) && isNum(x.z);
const pos = (x: unknown) => isNum(x) && x > 0;
const nonNeg = (x: unknown) => isNum(x) && x >= 0;

function finish(x: unknown): SurfaceFinish {
  if (!isObj(x)) return emptyFinish();
  return {
    materialId: typeof x.materialId === 'string' ? x.materialId : null,
    offsetU: isNum(x.offsetU) ? x.offsetU : 0,
    offsetV: isNum(x.offsetV) ? x.offsetV : 0,
    rotation: isNum(x.rotation) ? x.rotation : 0,
    stripStart: isNum(x.stripStart) ? x.stripStart : 0,
    continuous: x.continuous === true,
    muralX: isNum(x.muralX) ? x.muralX : 0,
    muralY: isNum(x.muralY) ? x.muralY : 0,
    muralScale: isNum(x.muralScale) && x.muralScale > 0 ? Math.min(4, Math.max(0.25, x.muralScale)) : 1,
  };
}

/** Controleert één element; geeft het (aangevulde) element terug of een foutmelding. */
function checkElement(e: Raw): DesignElement | string {
  if (!isStr(e.id) || !isStr(e.floorId)) return 'element zonder id of verdieping';
  const name = typeof e.name === 'string' ? e.name : '';
  const label = `${String(e.type)} “${name || e.id}”`;
  switch (e.type) {
    case 'room':
      if (!isVec(e.position) || ![e.width, e.depth, e.height, e.wallThickness].every(pos)) return `${label}: ongeldige maten`;
      return { ...(e as unknown as DesignElement), floorThickness: pos(e.floorThickness) ? e.floorThickness : 0.05 } as DesignElement;
    case 'block':
      if (!isVec(e.position) || ![e.width, e.depth, e.height].every(pos) || !nonNeg(e.elevation)) return `${label}: ongeldige maten`;
      return { ...(e as unknown as DesignElement), rotation: isNum(e.rotation) ? e.rotation : 0, finish: finish(e.finish) } as DesignElement;
    case 'wall':
      if (!isVec(e.a) || !isVec(e.b) || !pos(e.thickness) || !pos(e.height)) return `${label}: ongeldige punten of maten`;
      return {
        ...(e as unknown as DesignElement),
        faces: { left: finish(isObj(e.faces) ? e.faces.left : null), right: finish(isObj(e.faces) ? e.faces.right : null) },
      } as DesignElement;
    case 'opening':
      if (!isStr(e.wallId) || !['door', 'window', 'passage'].includes(String(e.kind))) return `${label}: onbekende muur of soort`;
      if (!nonNeg(e.offset) || !pos(e.width) || !pos(e.height) || !nonNeg(e.sill)) return `${label}: ongeldige maten`;
      return { ...(e as unknown as DesignElement), hingeAtEnd: !!e.hingeAtEnd, opensToRight: !!e.opensToRight, treatment: checkTreatment(e.treatment) } as DesignElement;
    case 'area':
      if (!Array.isArray(e.points) || e.points.length < 3 || !e.points.every(isVec)) return `${label}: contour heeft minder dan drie geldige punten`;
      return { ...(e as unknown as DesignElement), finish: finish(e.finish), ceiling: finish(e.ceiling) } as DesignElement;
    case 'dimension':
      if (!isVec(e.a) || !isVec(e.b)) return `${label}: ongeldige punten`;
      return { ...(e as unknown as DesignElement), offset: isNum(e.offset) ? e.offset : 0.3 } as DesignElement;
    case 'furniture':
      if (!isStr(e.productId) || !isVec(e.position) || ![e.width, e.depth, e.height].every(pos) || !nonNeg(e.elevation)) return `${label}: ongeldige gegevens`;
      return {
        ...(e as unknown as DesignElement),
        rotation: isNum(e.rotation) ? e.rotation : 0,
        sizeLocked: e.sizeLocked !== false,
        slotOverrides: isObj(e.slotOverrides) ? cleanOverrides(e.slotOverrides) : {},
      } as DesignElement;
    case 'guide':
      if (!isVec(e.a) || !isVec(e.b)) return `${label}: ongeldige punten`;
      return { ...(e as unknown as DesignElement), dashed: !!e.dashed, color: typeof e.color === 'string' ? e.color : '#6b7480' } as DesignElement;
    default:
      return `onbekend elementtype “${String(e.type)}”`;
  }
}

function checkUnderlay(u: Raw): Underlay | string {
  if (!isStr(u.id) || !isStr(u.floorId) || !isStr(u.assetId)) return 'onderlegger zonder id, verdieping of bestand';
  if (!pos(u.pixelWidth) || !pos(u.pixelHeight) || !pos(u.metersPerPixel) || !isVec(u.position)) return `onderlegger “${String(u.name)}”: ongeldige maten`;
  return {
    id: u.id,
    floorId: u.floorId,
    assetId: u.assetId,
    name: typeof u.name === 'string' ? u.name : 'Onderlegger',
    sourceKind: u.sourceKind === 'pdf' ? 'pdf' : 'image',
    pixelWidth: u.pixelWidth as number,
    pixelHeight: u.pixelHeight as number,
    position: u.position as Underlay['position'],
    rotation: isNum(u.rotation) ? u.rotation : 0,
    metersPerPixel: u.metersPerPixel as number,
    opacity: isNum(u.opacity) ? Math.min(1, Math.max(0, u.opacity)) : 0.6,
    locked: !!u.locked,
    visible: u.visible !== false,
    calibrated: !!u.calibrated,
  };
}

export function validateProject(raw: unknown): ValidationResult {
  if (!isObj(raw)) throw new ProjectFormatError('Dit bestand bevat geen geldig project.');
  const version = isNum(raw.schemaVersion) ? raw.schemaVersion : 1;
  if (version > SCHEMA_VERSION) {
    throw new ProjectFormatError(`Dit project is gemaakt met een nieuwere versie van Interior Studio (schema ${version}).`);
  }
  const fatal: string[] = [];
  if (!isStr(raw.id)) fatal.push('Het project heeft geen id.');
  if (!isStr(raw.name)) fatal.push('Het project heeft geen naam.');
  if (!Array.isArray(raw.floors) || raw.floors.length === 0) fatal.push('Het project heeft geen verdieping.');
  if (!Array.isArray(raw.elements)) fatal.push('Het project heeft geen lijst met elementen.');
  if (fatal.length) throw new ProjectFormatError('Het project mist verplichte onderdelen.', fatal);

  const warnings: string[] = [];
  const floors = (raw.floors as unknown[]).filter((f): f is Raw => {
    const ok = isObj(f) && isStr(f.id) && isNum(f.elevation) && pos(f.height);
    if (!ok) warnings.push('Een verdieping met ongeldige gegevens is overgeslagen.');
    return ok;
  });
  if (floors.length === 0) throw new ProjectFormatError('Het project heeft geen geldige verdieping.');
  const floorIds = new Set(floors.map((f) => f.id as string));

  const products: Product[] = [];
  for (const p of Array.isArray(raw.products) ? raw.products : []) {
    const checked = checkProduct(p);
    if (typeof checked === 'string') warnings.push(`Overgeslagen: ${checked}.`);
    else products.push(checked);
  }
  const productIds = new Set(products.map((p) => p.id));

  const materials: Material[] = [];
  for (const m of Array.isArray(raw.materials) ? raw.materials : []) {
    const checked = checkMaterial(m);
    if (typeof checked === 'string') warnings.push(`Overgeslagen: ${checked}.`);
    else if (!materials.some((x) => x.id === checked.id)) materials.push(checked);
  }
  const materialIds = new Set(materials.map((m) => m.id));

  const kept = cleanElements(raw.elements as unknown[], { floorIds, productIds, materialIds }, warnings, '');

  // Ontwerpvarianten (fase 7). Oudere projecten krijgen één variant met het huidige ontwerp.
  const nowIso = new Date().toISOString();
  const rawVariants = Array.isArray(raw.variants) ? raw.variants.filter(isObj) : [];
  const variants: DesignVariant[] = [];
  for (const v of rawVariants) {
    if (!isStr(v.id) || variants.some((x) => x.id === v.id)) continue;
    const name = typeof v.name === 'string' && v.name.trim() ? v.name : 'Variant';
    const d = isObj(v.design) ? v.design : null;
    variants.push({
      id: v.id,
      name,
      notes: typeof v.notes === 'string' ? v.notes : '',
      final: v.final === true,
      ownArchitecture: v.ownArchitecture === true,
      createdAt: typeof v.createdAt === 'string' ? v.createdAt : nowIso,
      updatedAt: typeof v.updatedAt === 'string' ? v.updatedAt : nowIso,
      design: d
        ? {
            elements: cleanElements(Array.isArray(d.elements) ? d.elements : [], { floorIds, productIds, materialIds }, warnings, `variant “${name}”: `),
            lights: checkLights(d.lights, floorIds),
            cameras: checkCameras(d.cameras, floorIds),
          }
        : null,
    });
  }
  let activeVariantId = typeof raw.activeVariantId === 'string' && variants.some((v) => v.id === raw.activeVariantId) ? raw.activeVariantId : null;
  if (!variants.length) {
    activeVariantId = 'variant-hoofdontwerp';
    variants.push({ id: activeVariantId, name: 'Hoofdontwerp', notes: '', final: false, ownArchitecture: false, createdAt: nowIso, updatedAt: nowIso, design: null });
  }
  if (!activeVariantId) {
    activeVariantId = variants.find((v) => !v.design)?.id ?? variants[0].id;
    warnings.push('De actieve ontwerpvariant was onbekend; de eerste variant is gekozen.');
  }
  for (const v of variants) {
    if (v.id === activeVariantId) v.design = null;
    else if (!v.design) {
      warnings.push(`Variant “${v.name}” had geen opgeslagen ontwerp en is leeg aangemaakt.`);
      v.design = { elements: kept.filter((e) => ['wall', 'opening', 'area', 'room', 'dimension', 'guide'].includes(e.type)).map((e) => structuredClone(e)), lights: [], cameras: [] };
    }
  }
  if (variants.filter((v) => v.final).length > 1) variants.forEach((v, i) => (v.final = v.final && i === variants.findIndex((x) => x.final)));
  const variantIds = new Set(variants.map((v) => v.id));

  const underlays: Underlay[] = [];
  for (const u of Array.isArray(raw.underlays) ? raw.underlays : []) {
    const checked = isObj(u) ? checkUnderlay(u) : 'ongeldige onderlegger';
    if (typeof checked === 'string') warnings.push(`Overgeslagen: ${checked}.`);
    else if (floorIds.has(checked.floorId)) underlays.push(checked);
  }

  const settings = isObj(raw.settings) ? raw.settings : {};
  const now = new Date().toISOString();
  return {
    warnings,
    project: {
      schemaVersion: SCHEMA_VERSION,
      id: raw.id as string,
      name: raw.name as string,
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : now,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : now,
      floors: floors as unknown as Project['floors'],
      elements: kept,
      underlays,
      products,
      materials,
      assets: Array.isArray(raw.assets) ? (raw.assets.filter((a) => isObj(a) && isStr(a.id)) as unknown as Project['assets']) : [],
      lights: checkLights(raw.lights, floorIds),
      cameras: checkCameras(raw.cameras, floorIds),
      sun: checkSun(raw.sun),
      variants,
      activeVariantId,
      renders: checkRenders(raw.renders, variantIds),
      ...(raw.aiLocks && typeof raw.aiLocks === 'object'
        ? {
            aiLocks: {
              elementIds: Array.isArray((raw.aiLocks as Record<string, unknown>).elementIds) ? ((raw.aiLocks as Record<string, unknown>).elementIds as unknown[]).filter((x): x is string => typeof x === 'string') : [],
              surfaceKeys: Array.isArray((raw.aiLocks as Record<string, unknown>).surfaceKeys) ? ((raw.aiLocks as Record<string, unknown>).surfaceKeys as unknown[]).filter((x): x is string => typeof x === 'string') : [],
            },
          }
        : {}),
      moodboards: checkMoodboards(raw.moodboards, variantIds),
      budget: checkBudget(raw.budget, variantIds),
      orders: checkOrders(raw.orders),
      settings: {
        displayUnit: ['mm', 'cm', 'm'].includes(String(settings.displayUnit)) ? (settings.displayUnit as 'mm' | 'cm' | 'm') : 'cm',
        gridSize: pos(settings.gridSize) ? (settings.gridSize as number) : 0.1,
        autosave: settings.autosave !== false,
        transitionProfiles: settings.transitionProfiles === true,
      },
    },
  };
}

/** Voor bestaande aanroepen: alleen het project, zonder waarschuwingen. */
export function migrateProject(raw: unknown): Project {
  return validateProject(raw).project;
}

/**
 * Controleert een lijst elementen: geldige vorm, unieke ids, bekende verdieping, bestaande muur
 * (openingen) en product (meubels). Verwijzingen naar onbekende materialen worden losgemaakt.
 */
function cleanElements(list: unknown[], ctx: { floorIds: Set<string>; productIds: Set<string>; materialIds: Set<string> }, warnings: string[], prefix: string): DesignElement[] {
  const seen = new Set<string>();
  const elements: DesignElement[] = [];
  for (const item of list) {
    if (!isObj(item)) {
      warnings.push(`${prefix}Een leeg element is overgeslagen.`);
      continue;
    }
    const checked = checkElement(item);
    if (typeof checked === 'string') {
      warnings.push(`${prefix}Overgeslagen: ${checked}.`);
      continue;
    }
    if (seen.has(checked.id)) {
      warnings.push(`${prefix}Overgeslagen: dubbel id ${checked.id}.`);
      continue;
    }
    if (!ctx.floorIds.has(checked.floorId)) {
      warnings.push(`${prefix}Overgeslagen: “${checked.name}” hoort bij een onbekende verdieping.`);
      continue;
    }
    seen.add(checked.id);
    elements.push(checked);
  }
  const wallIds = new Set(elements.filter((e) => e.type === 'wall').map((e) => e.id));
  const kept = elements.filter((e) => {
    if (e.type === 'opening' && !wallIds.has(e.wallId)) {
      warnings.push(`${prefix}Overgeslagen: opening “${e.name}” verwijst naar een muur die niet bestaat.`);
      return false;
    }
    if (e.type === 'furniture' && !ctx.productIds.has(e.productId)) {
      warnings.push(`${prefix}Overgeslagen: “${e.name}” verwijst naar een product dat niet in het project staat.`);
      return false;
    }
    return true;
  });
  const unlink = (f: SurfaceFinish | undefined, what: string) => {
    if (f?.materialId && !ctx.materialIds.has(f.materialId)) {
      warnings.push(`${prefix}Materiaal van ${what} ontbreekt; standaardafwerking gebruikt.`);
      f.materialId = null;
    }
  };
  for (const e of kept) {
    if (e.type === 'wall') {
      unlink(e.faces.left, `“${e.name}” (linkerzijde)`);
      unlink(e.faces.right, `“${e.name}” (rechterzijde)`);
    } else if (e.type === 'area') {
      unlink(e.finish, `“${e.name}”`);
      unlink(e.ceiling, `plafond “${e.name}”`);
    } else if (e.type === 'block') unlink(e.finish, `“${e.name}”`);
    else if (e.type === 'opening' && e.treatment?.materialId && !ctx.materialIds.has(e.treatment.materialId)) {
      warnings.push(`${prefix}Stof van de raambekleding bij “${e.name}” ontbreekt.`);
      e.treatment.materialId = null;
    } else if (e.type === 'furniture') {
      for (const [slot, o] of Object.entries(e.slotOverrides)) {
        if (o?.materialId && !ctx.materialIds.has(o.materialId)) {
          warnings.push(`${prefix}Materiaal van onderdeel “${slot}” van “${e.name}” ontbreekt.`);
          o.materialId = null;
        }
      }
    }
  }
  return kept;
}

/** Alleen bekende velden met geldige waarden; onbekende velden vallen weg. */
function cleanOverrides(raw: Record<string, unknown>): Record<string, import('./types').SlotOverride> {
  const out: Record<string, import('./types').SlotOverride> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!v || typeof v !== 'object') continue;
    const o = v as Record<string, unknown>;
    const r: import('./types').SlotOverride = {};
    if (typeof o.color === 'string' && /^#[0-9a-f]{6}$/i.test(o.color)) r.color = o.color;
    if (typeof o.keepTexture === 'boolean') r.keepTexture = o.keepTexture;
    if (typeof o.roughness === 'number' && o.roughness >= 0 && o.roughness <= 1) r.roughness = o.roughness;
    if (typeof o.metalness === 'number' && o.metalness >= 0 && o.metalness <= 1) r.metalness = o.metalness;
    if (o.materialId === null || typeof o.materialId === 'string') r.materialId = o.materialId as string | null;
    out[k] = r;
  }
  return out;
}
