import { computeBudget, groupBySupplier, materialUsage, moodboardOnlyProducts, placedProducts, shoppingCsv, shoppingList, treatments , floorUnits } from './planning';
import { createProject } from '../model/factory';
import { newMaterial } from '../model/validateMaterial';
import { defaultOrder, defaultTreatment } from '../model/planning';
import { duplicateVariant } from '../model/variants';
import { emptyFinish, type DesignElement, type Project } from '../model/types';
import type { Product } from '../model/product';

function product(id: string, name: string, price: number | null, extra: Partial<Product> = {}): Product {
  return { id, name, category: 'seating', brand: 'Merk', sku: 'A-1', shop: 'Winkel A', url: 'https://example.com/' + id, price, currency: 'EUR', width: 2, depth: 0.9, height: 0.8, color: '', material: '', notes: '', photos: [], model: null, modelSource: 'none', slots: [], favorite: false, provenance: { method: 'manual', readFields: [], readAt: null }, createdAt: '', updatedAt: '', ...extra };
}

function setup(): Project {
  const p = createProject('Planning');
  const f = p.floors[0].id;
  const wall = (id: string, a: [number, number], b: [number, number]): DesignElement => ({ id, name: id, floorId: f, type: 'wall', a: { x: a[0], z: a[1] }, b: { x: b[0], z: b[1] }, thickness: 0.2, height: 2.6, faces: { left: emptyFinish(), right: emptyFinish() } });
  const pvc = newMaterial('vinyl', 'PVC Eik');
  pvc.id = 'pvc';
  pvc.layout = { ...pvc.layout!, width: 0.18, length: 1.22, pattern: 'straight' };
  pvc.price = 30;
  pvc.priceUnit = 'm2';
  pvc.packageSize = 2.2;
  const verf = newMaterial('paint', 'Kalkverf');
  verf.id = 'verf';
  verf.paint = { structure: 'kalkverf', colorRefs: [], coverage: 10, coats: 2 };
  verf.price = 20;
  verf.priceUnit = 'liter';
  const stof = newMaterial('curtain', 'Linnen');
  stof.id = 'linnen';
  stof.price = 25;
  stof.priceUnit = 'm';
  p.materials = [pvc, verf, stof];
  p.products = [product('bank', 'Bank Batavier', 899), product('stoel', 'Stoel', 129, { category: 'chairs' }), product('lamp', 'Hanglamp', null, { category: 'lighting', shop: 'Winkel B' }), product('vaas', 'Vaas', 39, { category: 'decor' })];
  const furn = (id: string, productId: string, x: number, extra: Partial<DesignElement> = {}): DesignElement => ({ id, name: id, floorId: f, type: 'furniture', productId, position: { x, z: 2 }, elevation: 0, rotation: 0, width: 0.5, depth: 0.5, height: 0.8, sizeLocked: true, slotOverrides: {}, ...extra }) as DesignElement;
  // Ruimte van 5 × 4 m binnen muren (hartlijn op 0 en 5/4, dikte 0,2).
  p.elements = [
    wall('w1', [0, 0], [5, 0]), wall('w2', [5, 0], [5, 4]), wall('w3', [5, 4], [0, 4]), wall('w4', [0, 4], [0, 0]),
    { id: 'o1', name: 'Raam', floorId: f, type: 'opening', wallId: 'w3', kind: 'window', offset: 2.5, width: 1.5, height: 1.4, sill: 0.8, hingeAtEnd: false, opensToRight: false, treatment: { ...defaultTreatment('gordijnen'), materialId: 'linnen' } },
    { id: 'a1', name: 'Woonkamer', floorId: f, type: 'area', points: [{ x: 0.1, z: 0.1 }, { x: 4.9, z: 0.1 }, { x: 4.9, z: 3.9 }, { x: 0.1, z: 3.9 }], finish: { ...emptyFinish(), materialId: 'pvc' }, ceiling: emptyFinish() },
    { ...furn('f1', 'bank', 2), width: 2, depth: 0.9 } as DesignElement,
    furn('s1', 'stoel', 1), furn('s2', 'stoel', 1.6), furn('s3', 'stoel', 3.2),
    furn('s4', 'stoel', 3.8, { slotOverrides: { zitting: { color: '#335544' } } } as Partial<DesignElement>),
    furn('l1', 'lamp', 2.5),
  ];
  // Wanden van de woonkamer in kalkverf (binnenzijde = links bij deze looprichting met de klok mee? beide zijden).
  for (const e of p.elements) if (e.type === 'wall') e.faces = { left: { ...emptyFinish(), materialId: 'verf' }, right: { ...emptyFinish(), materialId: 'verf' } };
  return p;
}

describe('productoverzicht', () => {
  it('voegt dezelfde uitvoering samen en houdt een andere uitvoering apart', () => {
    const p = setup();
    const lines = placedProducts(p, p.activeVariantId);
    const stoelen = lines.filter((l) => l.productId === 'stoel');
    expect(stoelen).toHaveLength(2);
    expect(stoelen.map((s) => s.placed).sort()).toEqual([1, 3]);
    const drie = stoelen.find((s) => s.placed === 3)!;
    expect(drie.total).toBe(387);
    expect(drie.rooms.map((r) => r.name)).toEqual(['Woonkamer']);
    expect(stoelen.find((s) => s.placed === 1)!.execution).toContain('zitting: kleur #335544');
    expect(lines.find((l) => l.productId === 'lamp')!.total).toBeNull();
  });
});

describe('materialen en calculators', () => {
  it('PVC per plank, verf per liter, stof bij de raambekleding', () => {
    const p = setup();
    const m = materialUsage(p, p.activeVariantId);
    const pvc = m.find((l) => l.material.id === 'pvc')!;
    expect(pvc.usages[0].area).toBeCloseTo(4.8 * 3.8, 6);
    expect(pvc.amount!).toBeGreaterThan(4.8 * 3.8);
    expect(pvc.amount!).toBeLessThan(4.8 * 3.8 * 1.1);
    // Je koopt hele verpakkingen van 2,2 m²: de kosten volgen de verpakkingen.
    expect(pvc.cost).toBeCloseTo(Math.ceil(pvc.amount! / 2.2) * 2.2 * 30, 6);
    expect(pvc.detail.some((d) => d.includes('verpakkingen van 2,2'))).toBe(true);
    const verf = m.find((l) => l.material.id === 'verf')!;
    expect(verf.unit).toBe('liter');
    expect(verf.cost).toBeCloseTo(verf.amount! * 20, 6);
    expect(m.find((l) => l.material.id === 'linnen')!.includedInProduct).toBe(true);
  });
  it('raambekleding: stofprijs als schatting uit stofbreedte × plooifactor', () => {
    const p = setup();
    const t = treatments(p, p.activeVariantId)[0];
    expect(t.width).toBeCloseTo(1.9, 6);
    expect(t.unitPrice).toBeCloseTo(1.9 * 2 * 25, 6);
    expect(t.priceStatus).toBe('schatting');
    expect(t.rooms[0].name).toBe('Woonkamer');
  });
});

describe('budget', () => {
  it('ontbrekende prijs telt niet als gratis; in bezit en optioneel tellen niet mee; onvoorzien en budget', () => {
    const p = setup();
    p.budget.total = 5000;
    p.budget.contingencyPct = 10;
    const bankKey = placedProducts(p, p.activeVariantId).find((l) => l.productId === 'bank')!.key;
    p.orders[bankKey] = { ...defaultOrder(), status: 'besteld' };
    p.budget.items.push({ id: 'm1', variantId: null, roomId: null, category: 'montage', description: 'Montage', amount: 250, priceStatus: 'schatting', paid: false });
    p.budget.items.push({ id: 'm2', variantId: null, roomId: 'a1', category: 'meubels', description: 'Korting', amount: -100, priceStatus: 'definitief', paid: false });
    const b = computeBudget(p, p.activeVariantId);
    expect(b.missingPrice.map((l) => l.description)).toEqual(['1 × Hanglamp']);
    const sum = b.lines.filter((l) => l.amount !== null && l.status !== 'inbezit' && l.status !== 'optioneel').reduce((s, l) => s + l.amount!, 0);
    expect(b.expected).toBeCloseTo(sum, 6);
    expect(b.contingency).toBeCloseTo(b.expected * 0.1, 6);
    expect(b.spent).toBe(899);
    expect(b.remaining).toBeCloseTo(5000 - b.expectedWithContingency, 6);
    expect(b.byCategory.find((c) => c.category === 'verlichting')!.missing).toBe(1);
    const before = b.expected;
    const stoelKey = placedProducts(p, p.activeVariantId).find((l) => l.placed === 3)!.key;
    p.orders[stoelKey] = { ...defaultOrder(), status: 'inbezit' };
    const b2 = computeBudget(p, p.activeVariantId);
    expect(b2.expected).toBeCloseTo(before - 387, 6);
    expect(b2.owned).toBe(387);
  });
  it('kosten per variant zijn onafhankelijk', () => {
    const p = setup();
    const v2 = duplicateVariant(p, p.activeVariantId, 'Zonder bank');
    v2.design!.elements = v2.design!.elements.filter((e) => !(e.type === 'furniture' && e.productId === 'bank'));
    const a = computeBudget(p, p.activeVariantId).expected;
    const b = computeBudget(p, v2.id).expected;
    expect(a - b).toBeCloseTo(899, 6);
  });
});

describe('boodschappenlijst', () => {
  it('per leverancier, met CSV en verpakkingen; moodboard-producten apart', () => {
    const p = setup();
    p.moodboards.push({ id: 'mb', name: 'MB', variantId: null, roomId: null, width: 100, height: 100, background: '#ffffff', palette: [], createdAt: '', updatedAt: '', items: [{ id: 'i', kind: 'image', x: 0, y: 0, w: 10, h: 10, rotation: 0, opacity: 1, locked: false, groupId: null, assetId: 'x', source: { kind: 'product', id: 'vaas', label: 'Vaas' } }] });
    const items = shoppingList(p, p.activeVariantId);
    const pvc = items.find((i) => i.key === 'm:pvc')!;
    expect(pvc.unit).toBe('verp.');
    expect(Number.isInteger(pvc.computed)).toBe(true);
    const groups = groupBySupplier(items);
    expect(groups.map((g) => g.supplier)).toContain('Winkel A');
    expect(moodboardOnlyProducts(p, p.activeVariantId).map((x) => x.id)).toEqual(['vaas']);
    const csv = shoppingCsv(items, (s) => s);
    expect(csv.split('\r\n')[0]).toContain("\"Leverancier\";");
    expect(csv).toContain('"Bank Batavier"');
    expect(csv).toContain('"899,00"');
  });
});

describe('floorUnits (fase 7, budget en boodschappenlijst)', () => {
  const room = [{ x: 0, z: 0 }, { x: 5.85, z: 0 }, { x: 5.85, z: 4.4 }, { x: 0, z: 4.4 }];
  it('planken in wild verband: oppervlak + 7 % snijverlies, reststukken hergebruikt', async () => {
    const { newMaterial } = await import('../model/validateMaterial');
    const m = newMaterial('vinyl', 'PVC');
    m.layout = { ...m.layout!, width: 0.18, length: 1.22, pattern: 'random' };
    const q = floorUnits(m, room, { x: 0, z: 0 }, 0);
    expect(q.units).toBe(Math.ceil((25.74 * 1.07) / (0.18 * 1.22)));
    expect(q.m2).toBeGreaterThanOrEqual(25.74 * 1.07);
    expect(q.m2).toBeLessThan(25.74 * 1.1);
  });
  it('visgraat en tegels: werkelijke telling zonder dubbel snijverlies', async () => {
    const { newMaterial } = await import('../model/validateMaterial');
    const t = newMaterial('tile', 'Tegel');
    t.layout = { ...t.layout!, width: 0.6, length: 0.6, joint: 0.003, pattern: 'straight' };
    const q = floorUnits(t, room, { x: 0, z: 0 }, 0);
    // 10 kolommen (5,85 / 0,6) × 8 rijen (4,4 / 0,6): elke aangesneden tegel telt als hele tegel.
    expect(q.units).toBe(10 * 8);
    expect(q.note).toContain('gesneden');
  });
});

describe('fase 8.9: één prijsberekening voor budget en boodschappenlijst', () => {
  it('10 verpakkingen van 2,2 m² à € 30 per m² kosten € 660, ook na handmatig aanpassen', async () => {
    const { materialPurchase } = await import('./planning');
    const { newMaterial } = await import('../model/validateMaterial');
    const mat = { ...newMaterial('vinyl', 'PVC'), price: 30, priceUnit: 'm2' as const, packageSize: 2.2 };
    const line = { material: mat, amount: 19.4, unit: 'm²', cost: 19.4 * 30, order: { status: 'bestellen', quantity: 10, checked: false, deliveryDate: '', notes: '', alternatives: [], priceStatus: 'schatting' } } as unknown as Parameters<typeof materialPurchase>[0];
    const r = materialPurchase(line);
    expect(r.unit).toBe('verp.');
    expect(r.computed).toBe(9);
    expect(r.quantity).toBe(10);
    expect(r.total).toBe(660);
  });
  it('budget en boodschappenlijst tonen hetzelfde bedrag', () => {
    const p = setup();
    const key = materialUsage(p, p.activeVariantId).find((l) => l.material.packageSize)!.key;
    p.orders[key] = { ...(p.orders[key] ?? { status: 'bestellen', checked: false, deliveryDate: '', notes: '', alternatives: [], priceStatus: 'schatting' }), quantity: 10 } as never;
    const shop = shoppingList(p, p.activeVariantId).find((i) => i.key === key)!;
    const budget = computeBudget(p, p.activeVariantId).lines.find((l) => l.key === key)!;
    expect(budget.amount).toBeCloseTo(shop.total!, 6);
    expect(shop.quantity).toBe(10);
  });
});
