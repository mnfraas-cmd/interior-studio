import { DEFAULT_FLOOR_ASSUMPTIONS, DEFAULT_PAINT_ASSUMPTIONS, DEFAULT_TILE_ASSUMPTIONS, DEFAULT_WALLPAPER_ASSUMPTIONS, floorByArea, layoutCount, paintLiters, wallpaperRolls } from './calculators';
import { pointInPolygon, polygonArea } from './polygon';
import { allFaceSurfaces, effectiveFinishes, faceKey, type FaceSurface } from './surfaces';
import { computeWallGeometries } from './walls';
import type { Material } from '../model/materials';
import { defaultOrder, type BudgetCategory, type OrderInfo, type OrderStatus, type PriceStatus, TREATMENT_TYPES, type WindowTreatment } from '../model/planning';
import type { Product, ProductCategory } from '../model/product';
import type { AreaElement, DesignElement, FurnitureElement, Id, OpeningElement, Project, Vec2, WallElement } from '../model/types';
import { variantState } from '../model/variants';

/**
 * Projectplanning (fase 7): wat staat er werkelijk in een ontwerpvariant, wat kost het en wat
 * moet er besteld worden. Alles wordt berekend uit de ontwerpgegevens; niets wordt verzonnen.
 * Een onbekende prijs blijft null en wordt apart gemeld, nooit als € 0 meegeteld.
 */

export const NO_ROOM = { id: null as string | null, name: 'Buiten een ruimte' };

export interface RoomRef {
  id: string | null;
  name: string;
}

function areasOf(elements: DesignElement[]): AreaElement[] {
  return elements.filter((e): e is AreaElement => e.type === 'area');
}

export function roomAt(point: { x: number; z: number }, floorId: string, areas: AreaElement[]): RoomRef {
  const a = areas.find((x) => x.floorId === floorId && pointInPolygon(point, x.points));
  return a ? { id: a.id, name: a.name || 'Ruimte' } : NO_ROOM;
}

/** Wandvlakken die bij een ruimte horen: een punt net voor het vlak ligt binnen de contour. */
export function facesOfArea(faces: FaceSurface[], area: AreaElement): FaceSurface[] {
  return faces.filter((f) => {
    if (f.length < 0.05) return false;
    const dx = (f.right.x - f.left.x) / f.length;
    const dz = (f.right.z - f.left.z) / f.length;
    const mid = { x: (f.left.x + f.right.x) / 2 - dz * 0.05, z: (f.left.z + f.right.z) / 2 + dx * 0.05 };
    return pointInPolygon(mid, area.points);
  });
}

export function productBudgetCategory(c: ProductCategory | undefined): BudgetCategory {
  switch (c) {
    case 'lighting':
      return 'verlichting';
    case 'curtains':
      return 'raambekleding';
    case 'custom':
      return 'maatwerk';
    case 'decor':
    case 'rugs':
      return 'decoratie';
    default:
      return 'meubels';
  }
}

/** Handtekening van de uitvoering: zelfde product met dezelfde aanpassingen en maten = zelfde regel. */
export function executionSignature(f: FurnitureElement): string {
  const ov = Object.keys(f.slotOverrides)
    .sort()
    .map((k) => {
      const o = f.slotOverrides[k];
      return `${k}=${o.color ?? ''}|${o.materialId ?? ''}|${o.roughness ?? ''}|${o.metalness ?? ''}|${o.keepTexture ?? ''}`;
    })
    .join(';');
  const mm = (v: number) => Math.round(v * 1000);
  return `${mm(f.width)}x${mm(f.depth)}x${mm(f.height)}#${ov}`;
}

function hashKey(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

export const productLineKey = (f: FurnitureElement) => `p:${f.productId}:${hashKey(executionSignature(f))}`;

export interface ProductLine {
  key: string;
  productId: Id;
  product: Product | undefined;
  name: string;
  brand: string;
  sku: string;
  category: ProductCategory | undefined;
  budgetCategory: BudgetCategory;
  /** Aantal geplaatst in het ontwerp. */
  placed: number;
  /** Te gebruiken aantal (eventueel aangepast op de boodschappenlijst). */
  quantity: number;
  rooms: RoomRef[];
  /** Aantal per ruimte (voor kosten per ruimte). */
  perRoom: { room: RoomRef; count: number }[];
  dims: { width: number; depth: number; height: number };
  execution: string;
  unitPrice: number | null;
  total: number | null;
  url: string;
  shop: string;
  photoAssetId: string | null;
  elementIds: Id[];
  order: OrderInfo;
}

function executionLabel(f: FurnitureElement, product: Product | undefined, materials: Material[]): string {
  const parts: string[] = [];
  if (product?.color) parts.push(product.color);
  if (product?.material) parts.push(product.material);
  for (const [slot, o] of Object.entries(f.slotOverrides)) {
    const m = o.materialId ? materials.find((x) => x.id === o.materialId) : undefined;
    const label = m ? m.name : o.color ? `kleur ${o.color.toUpperCase()}` : '';
    if (label) parts.push(`${slot}: ${label}`);
  }
  return parts.join(' · ');
}

export function placedProducts(project: Project, variantId: Id): ProductLine[] {
  const st = variantState(project, variantId);
  const areas = areasOf(st.elements);
  const lines = new Map<string, ProductLine>();
  for (const e of st.elements) {
    if (e.type !== 'furniture') continue;
    const product = project.products.find((p) => p.id === e.productId);
    const key = productLineKey(e);
    const room = roomAt(e.position, e.floorId, areas);
    let line = lines.get(key);
    if (!line) {
      const order = project.orders[key] ?? defaultOrder();
      line = {
        key,
        productId: e.productId,
        product,
        name: product?.name ?? e.name,
        brand: product?.brand ?? '',
        sku: product?.sku ?? '',
        category: product?.category,
        budgetCategory: productBudgetCategory(product?.category),
        placed: 0,
        quantity: 0,
        rooms: [],
        perRoom: [],
        dims: { width: e.width, depth: e.depth, height: e.height },
        execution: executionLabel(e, product, project.materials),
        unitPrice: product?.price ?? null,
        total: null,
        url: product?.url ?? '',
        shop: product?.shop ?? '',
        photoAssetId: product?.photos[0]?.assetId ?? null,
        elementIds: [],
        order,
      };
      lines.set(key, line);
    }
    line.placed += 1;
    line.elementIds.push(e.id);
    const pr = line.perRoom.find((r) => r.room.id === room.id);
    if (pr) pr.count += 1;
    else line.perRoom.push({ room, count: 1 });
    if (!line.rooms.some((r) => r.id === room.id)) line.rooms.push(room);
  }
  for (const l of lines.values()) {
    l.quantity = l.order.quantity ?? l.placed;
    l.total = l.unitPrice === null ? null : l.unitPrice * l.quantity;
  }
  return [...lines.values()].sort((a, b) => a.budgetCategory.localeCompare(b.budgetCategory) || a.name.localeCompare(b.name));
}

// ── Materialen ─────────────────────────────────────────────────────────

export interface MaterialUsage {
  room: RoomRef;
  what: string;
  /** Netto oppervlak in m² (0 als niet van toepassing, bijv. een meubelonderdeel). */
  area: number;
}

export interface MaterialLine {
  key: string;
  material: Material;
  budgetCategory: BudgetCategory;
  usages: MaterialUsage[];
  /** Berekende hoeveelheid, of null als er gegevens ontbreken of het materiaal deel is van een product. */
  amount: number | null;
  unit: string;
  detail: string[];
  /** Kosten per ruimte (berekend met de calculators). */
  perRoom: { room: RoomRef; cost: number | null }[];
  cost: number | null;
  /** Ontbrekende gegevens voor de berekening. */
  missing: string[];
  /** Hoort bij een product of maatwerk: kosten zitten in die prijs, hier niet meetellen. */
  includedInProduct: boolean;
  order: OrderInfo;
}

export interface PlanningAssumptions {
  extraWastePct: number;
}

function materialCategory(m: Material, what: 'floor' | 'wall' | 'ceiling'): BudgetCategory {
  if (what === 'floor') return 'vloeren';
  if (m.category === 'wallpaper' || m.category === 'mural') return 'behang';
  return 'wandafwerking';
}

export function materialUsage(project: Project, variantId: Id, a: PlanningAssumptions = { extraWastePct: 0 }): MaterialLine[] {
  const st = variantState(project, variantId);
  const lines = new Map<string, MaterialLine>();
  const mat = (id: string | null | undefined) => (id ? project.materials.find((m) => m.id === id) : undefined);
  const line = (m: Material, cat: BudgetCategory, included: boolean): MaterialLine => {
    const key = `m:${m.id}`;
    let l = lines.get(key);
    if (!l) {
      l = { key, material: m, budgetCategory: cat, usages: [], amount: null, unit: '', detail: [], perRoom: [], cost: null, missing: [], includedInProduct: included, order: project.orders[key] ?? defaultOrder() };
      lines.set(key, l);
    } else if (!included) l.includedInProduct = false;
    return l;
  };
  const extra = 1 + a.extraWastePct / 100;
  const addCost = (l: MaterialLine, room: RoomRef, cost: number | null, amount: number | null, unit: string, detail: string, missing: string[]) => {
    l.perRoom.push({ room, cost: cost === null ? null : cost * extra });
    l.missing.push(...missing.filter((x) => !l.missing.includes(x)));
    if (detail) l.detail.push(`${room.name}: ${detail}`);
    if (amount !== null) {
      l.amount = (l.amount ?? 0) + amount * extra;
      l.unit = unit;
    }
  };

  for (const floor of project.floors) {
    const onFloor = st.elements.filter((e) => e.floorId === floor.id);
    const walls = onFloor.filter((e): e is WallElement => e.type === 'wall');
    const openings = onFloor.filter((e): e is OpeningElement => e.type === 'opening');
    const faces = allFaceSurfaces(computeWallGeometries(walls, openings).values());
    const finishes = effectiveFinishes(faces);
    const areas = areasOf(onFloor);
    const assigned = new Set<string>();
    for (const area of areas) {
      const room: RoomRef = { id: area.id, name: area.name || 'Ruimte' };
      const fs = facesOfArea(faces, area);
      const byMaterial = new Map<string, FaceSurface[]>();
      for (const f of fs) {
        const id = finishes.get(faceKey(f.wallId, f.side))?.materialId;
        assigned.add(faceKey(f.wallId, f.side));
        if (id) byMaterial.set(id, [...(byMaterial.get(id) ?? []), f]);
      }
      for (const [id, list] of byMaterial) {
        const m = mat(id);
        if (!m) continue;
        const l = line(m, materialCategory(m, 'wall'), false);
        const net = list.reduce((s, f) => s + f.netArea, 0);
        l.usages.push({ room, what: list.length === 1 ? `Wand (${list[0].name})` : `${list.length} wanden`, area: net });
        if (m.category === 'mural') {
          addCost(l, room, m.price !== null && m.priceUnit === 'piece' ? m.price * list.length : null, list.length, 'stuk', `${list.length} wand(en)`, m.price === null ? ['prijs'] : []);
        } else if (m.wallpaper) {
          const r = wallpaperRolls(m, list.map((f) => ({ name: f.name, width: f.length, height: f.height, stripStart: finishes.get(faceKey(f.wallId, f.side))?.stripStart ?? 0, openings: f.openings })), DEFAULT_WALLPAPER_ASSUMPTIONS);
          addCost(l, room, r.cost, r.missing.length ? null : r.rolls, 'rol', r.missing.length ? '' : `${r.strips.length} banen, ${r.rolls} ${r.rolls === 1 ? 'rol' : 'rollen'}`, [...r.missing, ...(m.price === null ? ['prijs'] : [])]);
        } else if (m.category === 'paint') {
          const r = paintLiters(m, net, { ...DEFAULT_PAINT_ASSUMPTIONS, coats: m.paint?.coats || 2 });
          addCost(l, room, r.cost, r.liters, 'liter', r.liters === null ? '' : `${net.toFixed(1).replace('.', ',')} m², ${r.liters.toFixed(1).replace('.', ',')} l`, [...r.missing, ...(m.price === null ? ['prijs'] : [])]);
        } else if (m.layout && m.layout.width > 0 && m.layout.length > 0) {
          const units = Math.ceil((net / ((m.layout.width + m.layout.joint) * (m.layout.length + m.layout.joint))) * (1 + DEFAULT_TILE_ASSUMPTIONS.wastePercent / 100));
          const cost = m.price === null ? null : m.priceUnit === 'piece' ? units * m.price : m.priceUnit === 'm2' ? units * m.layout.width * m.layout.length * m.price : null;
          addCost(l, room, cost, units, 'tegels', `${units} tegels`, m.price === null ? ['prijs'] : []);
        } else {
          addCost(l, room, m.price !== null && m.priceUnit === 'm2' ? net * m.price : null, net, 'm²', `${net.toFixed(1).replace('.', ',')} m²`, m.price === null ? ['prijs'] : m.priceUnit !== 'm2' ? ['prijs per m²'] : []);
        }
      }
      const fm = mat(area.finish?.materialId);
      if (fm) {
        const l = line(fm, 'vloeren', false);
        const net = polygonArea(area.points);
        l.usages.push({ room, what: 'Vloer', area: net });
        if (fm.layout && fm.layout.width > 0 && fm.layout.length > 0) {
          const q = floorUnits(fm, area.points, { x: area.finish.offsetU, z: area.finish.offsetV }, area.finish.rotation);
          const cost = fm.price === null ? null : fm.priceUnit === 'm2' ? q.m2 * fm.price : fm.priceUnit === 'piece' ? q.units * fm.price : fm.priceUnit === 'package' && fm.packageSize ? Math.ceil(q.m2 / fm.packageSize - 1e-9) * fm.price : null;
          addCost(l, room, cost, q.m2, 'm²', q.note, fm.price === null ? ['prijs'] : cost === null ? ['prijs per m², stuk of pak (met pakinhoud)'] : []);
        } else {
          const r = floorByArea(fm, net, DEFAULT_FLOOR_ASSUMPTIONS);
          addCost(l, room, r.cost, r.areaWithWaste, 'm²', `${r.areaWithWaste.toFixed(1).replace('.', ',')} m² incl. verlies`, [...(fm.layout ? ['tegel- of plankmaat'] : []), ...(fm.price === null ? ['prijs'] : [])]);
        }
      }
      const cm = mat(area.ceiling?.materialId);
      if (cm) {
        const l = line(cm, 'wandafwerking', false);
        const net = polygonArea(area.points);
        l.usages.push({ room, what: 'Plafond', area: net });
        if (cm.category === 'paint') {
          const r = paintLiters(cm, net, DEFAULT_PAINT_ASSUMPTIONS);
          addCost(l, room, r.cost, r.liters, 'liter', r.liters === null ? '' : `${r.liters.toFixed(1).replace('.', ',')} l`, [...r.missing, ...(cm.price === null ? ['prijs'] : [])]);
        } else addCost(l, room, cm.price !== null && cm.priceUnit === 'm2' ? net * cm.price : null, net, 'm²', '', cm.price === null ? ['prijs'] : []);
      }
    }
    // Wandvlakken zonder ruimte (buitenkant) met materiaal.
    for (const f of faces) {
      const k = faceKey(f.wallId, f.side);
      const id = finishes.get(k)?.materialId;
      if (!id || assigned.has(k)) continue;
      const m = mat(id);
      if (!m) continue;
      const l = line(m, materialCategory(m, 'wall'), false);
      l.usages.push({ room: NO_ROOM, what: `Wand (${f.name})`, area: f.netArea });
      l.missing.push(...(l.missing.includes('niet berekend buiten een ruimte') ? [] : ['niet berekend buiten een ruimte']));
    }
  }

  // Materialen op meubels, maatwerk en raambekleding: deel van het product (alleen voor het palet).
  const areas = areasOf(st.elements);
  for (const e of st.elements) {
    if (e.type === 'furniture') {
      const room = roomAt(e.position, e.floorId, areas);
      const product = project.products.find((p) => p.id === e.productId);
      const ids = new Set<string>();
      for (const o of Object.values(e.slotOverrides)) if (o.materialId) ids.add(o.materialId);
      if (product?.model?.kind === 'custom') {
        for (const id of Object.values(product.model.design.roleMaterials ?? {})) if (id) ids.add(id as string);
        for (const o of Object.values(product.model.design.partOverrides ?? {})) if (o.materialId) ids.add(o.materialId);
      }
      for (const id of ids) {
        const m = mat(id);
        if (m) line(m, product?.category === 'custom' ? 'maatwerk' : 'meubels', true).usages.push({ room, what: product?.name ?? e.name, area: 0 });
      }
    } else if (e.type === 'block' && e.finish?.materialId) {
      const m = mat(e.finish.materialId);
      if (m) line(m, 'maatwerk', true).usages.push({ room: roomAt(e.position, e.floorId, areas), what: e.name, area: 0 });
    } else if (e.type === 'opening' && e.treatment?.materialId) {
      const m = mat(e.treatment.materialId);
      if (m) line(m, 'raambekleding', true).usages.push({ room: openingRoom(e, st.elements, areas), what: `${e.treatment.name} (${e.name})`, area: 0 });
    }
  }

  for (const l of lines.values()) {
    if (l.includedInProduct) continue;
    const costs = l.perRoom.map((r) => r.cost);
    l.cost = costs.length && costs.every((c) => c !== null) ? costs.reduce((s, c) => s + (c ?? 0), 0) : null;
    if (l.material.packageSize && l.amount !== null && (l.unit === 'm²' || l.unit === 'liter')) {
      const packs = Math.ceil(l.amount / l.material.packageSize - 1e-9);
      l.detail.push(`Totaal ${packs} ${packs === 1 ? 'verpakking' : 'verpakkingen'} van ${String(l.material.packageSize).replace('.', ',')} ${l.unit}`);
      // Je koopt hele verpakkingen: de kosten volgen de verpakkingen (verdeeld over de ruimtes naar verbruik).
      const perUnit = (l.unit === 'm²' && l.material.priceUnit === 'm2') || (l.unit === 'liter' && l.material.priceUnit === 'liter');
      if (perUnit && l.cost !== null && l.material.price !== null && l.amount > 0) {
        const bought = packs * l.material.packageSize * l.material.price;
        const f = bought / l.cost;
        for (const r of l.perRoom) if (r.cost !== null) r.cost *= f;
        l.cost = bought;
      }
    }
    if (l.order.quantity !== null) l.detail.push(`Aantal aangepast op de boodschappenlijst: ${l.order.quantity}`);
  }
  return [...lines.values()].sort((x, y) => x.budgetCategory.localeCompare(y.budgetCategory) || x.material.name.localeCompare(y.material.name));
}

/** Ruimte aan de binnenkant van een opening (de kant waar een ruimte ligt). */
export function openingRoom(o: OpeningElement, elements: DesignElement[], areas: AreaElement[]): RoomRef {
  const w = elements.find((e): e is WallElement => e.type === 'wall' && e.id === o.wallId);
  if (!w) return NO_ROOM;
  const len = Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z) || 1;
  const d = { x: (w.b.x - w.a.x) / len, z: (w.b.z - w.a.z) / len };
  const c = { x: w.a.x + d.x * o.offset, z: w.a.z + d.z * o.offset };
  for (const s of [1, -1]) {
    const p = { x: c.x - d.z * (w.thickness / 2 + 0.1) * s, z: c.z + d.x * (w.thickness / 2 + 0.1) * s };
    const r = roomAt(p, o.floorId, areas);
    if (r.id) return r;
  }
  return NO_ROOM;
}

// ── Raambekleding ──────────────────────────────────────────────────────

export interface TreatmentLine {
  key: string;
  treatment: WindowTreatment;
  material: Material | undefined;
  openingIds: Id[];
  rooms: RoomRef[];
  perRoom: { room: RoomRef; count: number }[];
  /** Breedte × hoogte van één stuk (m). */
  width: number;
  height: number;
  placed: number;
  quantity: number;
  unitPrice: number | null;
  total: number | null;
  priceStatus: PriceStatus;
  priceNote: string;
  order: OrderInfo;
}

export function treatmentSize(t: WindowTreatment, o: OpeningElement, floorHeight: number): { width: number; height: number } {
  const width = t.mount === 'in-dag' ? o.width : o.width + 2 * t.overlap;
  const top = t.mount === 'plafond' ? floorHeight : t.mount === 'boven-kozijn' ? Math.min(floorHeight, o.sill + o.height + 0.15) : o.sill + o.height;
  const bottom = t.mount === 'in-dag' ? o.sill : TREATMENT_TYPES.find((x) => x.id === t.type)?.fabric ? 0.01 : Math.max(0, o.sill - 0.05);
  return { width, height: Math.max(0.2, top - bottom) };
}

export function treatments(project: Project, variantId: Id): TreatmentLine[] {
  const st = variantState(project, variantId);
  const areas = areasOf(st.elements);
  const map = new Map<string, TreatmentLine>();
  for (const e of st.elements) {
    if (e.type !== 'opening' || !e.treatment) continue;
    const t = e.treatment;
    const floor = project.floors.find((f) => f.id === e.floorId);
    const size = treatmentSize(t, e, floor?.height ?? 2.6);
    const sig = JSON.stringify({ ...t, open: 0, w: Math.round(size.width * 100), h: Math.round(size.height * 100) });
    const key = `t:${hashKey(sig)}`;
    const room = openingRoom(e, st.elements, areas);
    let l = map.get(key);
    if (!l) {
      const material = t.materialId ? project.materials.find((m) => m.id === t.materialId) : undefined;
      let unitPrice = t.price;
      let priceStatus: PriceStatus = t.priceStatus;
      let priceNote = t.price !== null ? (t.priceStatus === 'definitief' ? 'Opgegeven prijs' : 'Opgegeven schatting') : '';
      if (unitPrice === null && material?.price != null) {
        const fabric = TREATMENT_TYPES.find((x) => x.id === t.type)?.fabric;
        const stof = size.width * (fabric ? t.fullness : 1);
        if (material.priceUnit === 'm2') unitPrice = stof * size.height * material.price;
        else if (material.priceUnit === 'm') unitPrice = stof * material.price;
        if (unitPrice !== null) {
          priceStatus = 'schatting';
          priceNote = `Schatting: ${stof.toFixed(2).replace('.', ',')} m stof × ${material.priceUnit === 'm2' ? `${size.height.toFixed(2).replace('.', ',')} m × ` : ''}€ ${material.price.toFixed(2).replace('.', ',')}, zonder confectie`;
        }
      }
      l = { key, treatment: t, material, openingIds: [], rooms: [], perRoom: [], width: size.width, height: size.height, placed: 0, quantity: 0, unitPrice, total: null, priceStatus, priceNote, order: project.orders[key] ?? defaultOrder() };
      map.set(key, l);
    }
    l.placed += 1;
    l.openingIds.push(e.id);
    const pr = l.perRoom.find((r) => r.room.id === room.id);
    if (pr) pr.count += 1;
    else l.perRoom.push({ room, count: 1 });
    if (!l.rooms.some((r) => r.id === room.id)) l.rooms.push(room);
  }
  for (const l of map.values()) {
    l.quantity = l.order.quantity ?? l.placed;
    l.total = l.unitPrice === null ? null : l.unitPrice * l.quantity;
  }
  return [...map.values()];
}

// ── Budget ─────────────────────────────────────────────────────────────

export interface BudgetLine {
  key: string;
  source: 'product' | 'material' | 'treatment' | 'manual';
  category: BudgetCategory;
  description: string;
  /** Verdeling over ruimtes (bedragen); null-bedrag = onbekend. */
  rooms: { room: RoomRef; amount: number | null }[];
  amount: number | null;
  priceStatus: PriceStatus;
  status: OrderStatus;
  paid: boolean;
}

export interface BudgetSummary {
  lines: BudgetLine[];
  /** Verwachte kosten van bekende bedragen (zonder optioneel en in bezit), vóór onvoorzien. */
  expected: number;
  contingency: number;
  expectedWithContingency: number;
  definitive: number;
  estimate: number;
  optional: number;
  owned: number;
  spent: number;
  toSpend: number;
  budget: number | null;
  remaining: number | null;
  missingPrice: BudgetLine[];
  byCategory: { category: BudgetCategory; amount: number; missing: number }[];
  byRoom: { room: RoomRef; amount: number; missing: number }[];
}

const COUNTED: OrderStatus[] = ['bestellen', 'besteld', 'geleverd', 'tebepalen'];

export function computeBudget(project: Project, variantId: Id): BudgetSummary {
  const lines: BudgetLine[] = [];
  for (const p of placedProducts(project, variantId)) {
    const unit = p.unitPrice;
    lines.push({
      key: p.key,
      source: 'product',
      category: p.budgetCategory,
      description: `${p.quantity} × ${p.name}`,
      rooms: p.perRoom.map((r) => ({ room: r.room, amount: unit === null ? null : (unit * (r.count * p.quantity)) / p.placed })),
      amount: p.total,
      priceStatus: p.order.priceStatus,
      status: p.order.status,
      paid: p.order.status === 'besteld' || p.order.status === 'geleverd',
    });
  }
  for (const m of materialUsage(project, variantId, { extraWastePct: project.budget.extraWastePct })) {
    if (m.includedInProduct) continue;
    lines.push({
      key: m.key,
      source: 'material',
      category: m.budgetCategory,
      description: `${m.material.name}${m.amount !== null ? ` · ${m.material.packageSize && (m.unit === 'm²' || m.unit === 'liter') ? `${Math.ceil(m.amount / m.material.packageSize - 1e-9)} verp. van ${String(m.material.packageSize).replace('.', ',')} ${m.unit}` : `${m.amount.toFixed(1).replace('.', ',')} ${m.unit}`}` : ''}`,
      rooms: m.perRoom.map((r) => ({ room: r.room, amount: r.cost })),
      // Eén berekening voor budget én boodschappenlijst (ook bij een handmatig aangepast aantal).
      amount: materialPurchase(m).total,
      priceStatus: 'schatting',
      status: m.order.status,
      paid: m.order.status === 'besteld' || m.order.status === 'geleverd',
    });
  }
  for (const t of treatments(project, variantId)) {
    lines.push({
      key: t.key,
      source: 'treatment',
      category: 'raambekleding',
      description: `${t.quantity} × ${t.treatment.name}`,
      rooms: t.perRoom.map((r) => ({ room: r.room, amount: t.unitPrice === null ? null : (t.unitPrice * r.count * t.quantity) / t.placed })),
      amount: t.total,
      priceStatus: t.priceStatus,
      status: t.order.status,
      paid: t.order.status === 'besteld' || t.order.status === 'geleverd',
    });
  }
  const st = variantState(project, variantId);
  const areas = areasOf(st.elements);
  for (const item of project.budget.items) {
    if (item.variantId && item.variantId !== variantId) continue;
    const area = areas.find((a) => a.id === item.roomId);
    const room: RoomRef = area ? { id: area.id, name: area.name || 'Ruimte' } : { id: null, name: 'Hele woning' };
    lines.push({ key: `b:${item.id}`, source: 'manual', category: item.category, description: item.description || 'Handmatige post', rooms: [{ room, amount: item.amount }], amount: item.amount, priceStatus: item.priceStatus, status: item.paid ? 'geleverd' : 'bestellen', paid: item.paid });
  }

  let expected = 0;
  let definitive = 0;
  let estimate = 0;
  let optional = 0;
  let owned = 0;
  let spent = 0;
  const missingPrice: BudgetLine[] = [];
  const cat = new Map<BudgetCategory, { amount: number; missing: number }>();
  const room = new Map<string, { room: RoomRef; amount: number; missing: number }>();
  for (const l of lines) {
    if (l.status === 'inbezit') {
      owned += l.amount ?? 0;
      continue;
    }
    if (l.status === 'optioneel') {
      optional += l.amount ?? 0;
      continue;
    }
    if (!COUNTED.includes(l.status)) continue;
    const c = cat.get(l.category) ?? { amount: 0, missing: 0 };
    if (l.amount === null) {
      missingPrice.push(l);
      c.missing += 1;
    } else {
      expected += l.amount;
      if (l.priceStatus === 'definitief') definitive += l.amount;
      else estimate += l.amount;
      if (l.paid) spent += l.amount;
      c.amount += l.amount;
    }
    cat.set(l.category, c);
    for (const r of l.rooms) {
      const k = r.room.id ?? r.room.name;
      const e = room.get(k) ?? { room: r.room, amount: 0, missing: 0 };
      if (r.amount === null) e.missing += 1;
      else e.amount += r.amount;
      room.set(k, e);
    }
  }
  const contingency = Math.max(0, expected) * (project.budget.contingencyPct / 100);
  const expectedWithContingency = expected + contingency;
  const budget = project.budget.total;
  return {
    lines,
    expected,
    contingency,
    expectedWithContingency,
    definitive,
    estimate,
    optional,
    owned,
    spent,
    toSpend: expectedWithContingency - spent,
    budget,
    remaining: budget === null ? null : budget - expectedWithContingency,
    missingPrice,
    byCategory: [...cat.entries()].map(([category, v]) => ({ category, ...v })).sort((a, b) => b.amount - a.amount),
    byRoom: [...room.values()].sort((a, b) => b.amount - a.amount),
  };
}

// ── Boodschappenlijst ──────────────────────────────────────────────────

export interface ShoppingItem {
  key: string;
  kind: 'product' | 'material' | 'treatment';
  name: string;
  detail: string;
  supplier: string;
  url: string;
  /** Berekend of geplaatst aantal. */
  computed: number | null;
  unit: string;
  quantity: number | null;
  unitPrice: number | null;
  total: number | null;
  rooms: string[];
  photoAssetId: string | null;
  order: OrderInfo;
}

export function shoppingList(project: Project, variantId: Id): ShoppingItem[] {
  const items: ShoppingItem[] = [];
  for (const p of placedProducts(project, variantId)) {
    items.push({ key: p.key, kind: 'product', name: p.name, detail: [p.brand, p.sku && `art. ${p.sku}`, p.execution].filter(Boolean).join(' · '), supplier: p.shop || p.brand || '', url: p.url, computed: p.placed, unit: 'st.', quantity: p.quantity, unitPrice: p.unitPrice, total: p.total, rooms: p.rooms.map((r) => r.name), photoAssetId: p.photoAssetId, order: p.order });
  }
  for (const m of materialUsage(project, variantId, { extraWastePct: project.budget.extraWastePct })) {
    if (m.includedInProduct) continue;
    const mat = m.material;
    const { computed, unit, quantity, unitPrice, total, priceFits } = materialPurchase(m);
    items.push({
      key: m.key,
      kind: 'material',
      name: mat.name,
      detail: [mat.brand, mat.sku && `art. ${mat.sku}`, m.usages.map((u) => `${u.room.name}: ${u.what}`).join(', ')].filter(Boolean).join(' · '),
      supplier: mat.shop || mat.brand || '',
      url: mat.url,
      computed,
      unit,
      quantity,
      unitPrice: priceFits ? unitPrice : null,
      total,
      rooms: [...new Set(m.usages.map((u) => u.room.name))],
      photoAssetId: mat.texture?.assetId ?? mat.layout?.variants[0]?.assetId ?? mat.images[0]?.assetId ?? null,
      order: m.order,
    });
  }
  for (const t of treatments(project, variantId)) {
    items.push({
      key: t.key,
      kind: 'treatment',
      name: t.treatment.name,
      detail: [`${(t.width * 100).toFixed(0)} × ${(t.height * 100).toFixed(0)} cm`, t.material?.name, t.priceNote].filter(Boolean).join(' · '),
      supplier: t.treatment.shop || t.material?.shop || '',
      url: t.treatment.url || t.material?.url || '',
      computed: t.placed,
      unit: 'st.',
      quantity: t.quantity,
      unitPrice: t.unitPrice,
      total: t.total,
      rooms: t.rooms.map((r) => r.name),
      photoAssetId: t.material?.texture?.assetId ?? null,
      order: t.order,
    });
  }
  return items;
}

/** Producten die op een moodboard staan maar niet in het ontwerp van deze variant. */
export function moodboardOnlyProducts(project: Project, variantId: Id): Product[] {
  const placed = new Set(variantState(project, variantId).elements.filter((e): e is FurnitureElement => e.type === 'furniture').map((e) => e.productId));
  const ids = new Set<string>();
  for (const b of project.moodboards) {
    if (b.variantId && b.variantId !== variantId) continue;
    for (const i of b.items) if (i.source?.kind === 'product' && i.source.id && !placed.has(i.source.id)) ids.add(i.source.id);
  }
  return [...ids].map((id) => project.products.find((p) => p.id === id)).filter((p): p is Product => !!p);
}

export function groupBySupplier<T extends { supplier: string }>(items: T[]): { supplier: string; items: T[] }[] {
  const map = new Map<string, T[]>();
  for (const i of items) {
    const k = i.supplier || 'Leverancier onbekend';
    map.set(k, [...(map.get(k) ?? []), i]);
  }
  return [...map.entries()].map(([supplier, list]) => ({ supplier, items: list })).sort((a, b) => (a.supplier === 'Leverancier onbekend' ? 1 : b.supplier === 'Leverancier onbekend' ? -1 : a.supplier.localeCompare(b.supplier)));
}

/** CSV met puntkomma (Nederlandse Excel), bedragen met komma. */
export function shoppingCsv(items: ShoppingItem[], statusLabel: (s: OrderStatus) => string): string {
  const q = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const n = (v: number | null) => (v === null ? '' : v.toFixed(2).replace('.', ','));
  const rows = [['Leverancier', 'Product', 'Details', 'Ruimte', 'Aantal', 'Eenheid', 'Prijs per eenheid', 'Totaal', 'Status', 'Afgevinkt', 'Leverdatum', 'Link', 'Opmerkingen'].map(q).join(';')];
  for (const i of items) {
    rows.push([i.supplier || 'Leverancier onbekend', i.name, i.detail, i.rooms.join(', '), i.quantity === null ? '' : String(i.quantity).replace('.', ','), i.unit, n(i.unitPrice), n(i.total), statusLabel(i.order.status), i.order.checked ? 'ja' : 'nee', i.order.deliveryDate, i.url, i.order.notes].map((v) => q(String(v))).join(';'));
  }
  return '\ufeff' + rows.join('\r\n');
}


/**
 * Aantal planken of tegels voor een vloer, voor budget en boodschappenlijst.
 *
 * - Planken in een recht, halfsteens of wild verband: de reststukken aan het eind van een rij
 *   beginnen de volgende rij. Daarom: netto oppervlak + 7 % snijverlies, afgerond op hele planken.
 * - Visgraat, Hongaarse punt, diagonaal, mandverband en alle tegels: elk gesneden stuk kost een
 *   hele tegel of plank. Daarom: de werkelijke telling op de contour (geheel + gesneden), zonder er
 *   nog eens snijverlies bovenop te zetten (dat zou dubbel tellen).
 * De vloercalculator van fase 4 blijft ongewijzigd; die toont de ruimere telling inclusief marge.
 */
export function floorUnits(m: Material, polygon: Vec2[], offset: Vec2, rotation: number): { units: number; m2: number; note: string } {
  const spec = m.layout!;
  const unitArea = spec.width * spec.length;
  const area = polygonArea(polygon);
  const reuse = spec.unit === 'plank' && (spec.pattern === 'straight' || spec.pattern === 'half' || spec.pattern === 'random');
  if (reuse) {
    const w = DEFAULT_FLOOR_ASSUMPTIONS.wastePercent;
    const units = Math.ceil((area * (1 + w / 100)) / unitArea - 1e-9);
    return { units, m2: units * unitArea, note: `${units} planken (${(area).toFixed(1).replace('.', ',')} m² + ${w} % snijverlies; reststukken hergebruikt)` };
  }
  const r = layoutCount(m, polygon, { wastePercent: 0 }, offset, rotation);
  const units = r.fullUnits + r.cutUnits;
  const kind = spec.unit === 'plank' ? 'planken' : 'tegels';
  return { units, m2: units * unitArea, note: `${units} ${kind}: ${r.fullUnits} heel en ${r.cutUnits} gesneden (elk gesneden stuk als hele ${spec.unit === 'plank' ? 'plank' : 'tegel'} geteld)` };
}

/** "1 post", "3 posten". */
export const posten = (n: number) => `${n} ${n === 1 ? 'post' : 'posten'}`;


/**
 * Hoeveelheid en prijs van een materiaal zoals je het koopt. Gedeeld door de boodschappenlijst en
 * het budget, zodat beide altijd hetzelfde bedrag tonen.
 *
 * - Met pakinhoud en een prijs per m² of liter: per verpakking, prijs = inhoud × prijs.
 *   Voorbeeld: 10 verpakkingen van 2,2 m² à € 30/m² = € 660.
 * - Een handmatig aangepast aantal (op de boodschappenlijst) is in dezelfde eenheid als het
 *   berekende aantal en gaat voor.
 * - Past de prijseenheid niet bij de besteleenheid, dan het berekende bedrag (of geen prijs).
 */
export function materialPurchase(m: MaterialLine): { computed: number | null; unit: string; quantity: number | null; unitPrice: number | null; total: number | null; priceFits: boolean } {
  const mat = m.material;
  let computed: number | null = m.amount;
  let unit = m.unit;
  if (computed !== null && mat.packageSize && (unit === 'm²' || unit === 'liter')) {
    computed = Math.ceil(computed / mat.packageSize - 1e-9);
    unit = mat.priceUnit === 'package' ? 'pak' : 'verp.';
  } else if (computed !== null && unit !== 'rol' && unit !== 'stuk' && unit !== 'tegels') computed = Math.round(computed * 10) / 10;
  const quantity = m.order.quantity ?? computed;
  const perPack = unit === 'verp.' && mat.price !== null && mat.packageSize ? mat.price * mat.packageSize : null;
  const unitPrice = perPack ?? mat.price;
  const priceFits = perPack !== null || (unit === 'rol' && mat.priceUnit === 'roll') || (unit === 'pak' && mat.priceUnit === 'package') || (unit === 'm²' && mat.priceUnit === 'm2') || (unit === 'liter' && mat.priceUnit === 'liter') || ((unit === 'stuk' || unit === 'tegels') && mat.priceUnit === 'piece');
  const total = priceFits && unitPrice !== null && quantity !== null ? Math.round(unitPrice * quantity * 100) / 100 : m.order.quantity !== null ? null : m.cost;
  return { computed, unit, quantity, unitPrice: priceFits ? unitPrice : null, total, priceFits };
}
