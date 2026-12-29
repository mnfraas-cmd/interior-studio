import { createProject } from './factory';
import { copyToVariants, duplicateVariant, emptyVariant, mergeArchitecture, removeVariant, setOwnArchitecture, switchVariant, variantState } from './variants';
import { emptyFinish, type DesignElement, type Project } from './types';
import { validateProject } from './validate';

function house(): Project {
  const p = createProject('Test');
  const f = p.floors[0].id;
  const wall = (id: string, a: [number, number], b: [number, number]): DesignElement => ({ id, name: id, floorId: f, type: 'wall', a: { x: a[0], z: a[1] }, b: { x: b[0], z: b[1] }, thickness: 0.2, height: 2.6, faces: { left: emptyFinish(), right: emptyFinish() } });
  p.elements = [
    wall('w1', [0, 0], [5, 0]),
    wall('w2', [5, 0], [5, 4]),
    { id: 'o1', name: 'Raam', floorId: f, type: 'opening', wallId: 'w1', kind: 'window', offset: 2, width: 1.2, height: 1.4, sill: 0.8, hingeAtEnd: false, opensToRight: false, treatment: null },
    { id: 'a1', name: 'Woonkamer', floorId: f, type: 'area', points: [{ x: 0, z: 0 }, { x: 5, z: 0 }, { x: 5, z: 4 }, { x: 0, z: 4 }], finish: emptyFinish(), ceiling: emptyFinish() },
    { id: 'f1', name: 'Bank', floorId: f, type: 'furniture', productId: 'p1', position: { x: 2, z: 2 }, elevation: 0, rotation: 0, width: 2, depth: 0.9, height: 0.8, sizeLocked: true, slotOverrides: {} },
  ];
  p.products = [{ id: 'p1' } as never];
  return p;
}

const area = (p: Project | { elements: DesignElement[] }) => p.elements.find((e) => e.id === 'a1') as Extract<DesignElement, { type: 'area' }>;
const bank = (els: DesignElement[]) => els.find((e) => e.type === 'furniture') as Extract<DesignElement, { type: 'furniture' }> | undefined;

describe('ontwerpvarianten', () => {
  it('dupliceren en wisselen: wijzigingen blijven in hun eigen variant', () => {
    const p = house();
    const a = p.activeVariantId;
    const b = duplicateVariant(p, a, 'Japandi').id;
    const c = duplicateVariant(p, a, 'Hotel Chique').id;
    // In A: vloer PVC 1, bank verschuiven.
    area(p).finish.materialId = 'pvc-1';
    bank(p.elements)!.position.x = 1;
    switchVariant(p, b);
    expect(area(p).finish.materialId).toBeNull();
    expect(bank(p.elements)!.position.x).toBe(2);
    area(p).finish.materialId = 'pvc-2';
    p.elements = p.elements.filter((e) => e.type !== 'furniture');
    switchVariant(p, c);
    expect(area(p).finish.materialId).toBeNull();
    expect(bank(p.elements)).toBeDefined();
    switchVariant(p, a);
    expect(area(p).finish.materialId).toBe('pvc-1');
    expect(bank(p.elements)!.position.x).toBe(1);
    expect(area(variantState(p, b)).finish.materialId).toBe('pvc-2');
    expect(bank(variantState(p, b).elements)).toBeUndefined();
  });

  it('gedeelde plattegrond: vorm gaat mee, afwerking niet; nieuwe muur krijgt standaardafwerking', () => {
    const p = house();
    const a = p.activeVariantId;
    const b = duplicateVariant(p, a, 'B').id;
    const w1 = p.elements.find((e) => e.id === 'w1') as Extract<DesignElement, { type: 'wall' }>;
    w1.faces.left.materialId = 'behang-a';
    w1.b = { x: 6, z: 0 };
    p.elements.push({ ...structuredClone(w1), id: 'w3', faces: { left: { ...emptyFinish(), materialId: 'verf-a' }, right: emptyFinish() } });
    const seen = variantState(p, b).elements;
    const w1b = seen.find((e) => e.id === 'w1') as typeof w1;
    expect(w1b.b.x).toBe(6);
    expect(w1b.faces.left.materialId).toBeNull();
    expect((seen.find((e) => e.id === 'w3') as typeof w1).faces.left.materialId).toBeNull();
  });

  it('eigen plattegrond: bouwkundige wijzigingen blijven lokaal', () => {
    const p = house();
    const a = p.activeVariantId;
    const b = duplicateVariant(p, a, 'B').id;
    switchVariant(p, b);
    setOwnArchitecture(p, b, true);
    const w2 = p.elements.find((e) => e.id === 'w2') as Extract<DesignElement, { type: 'wall' }>;
    w2.a = { x: 5, z: 1 };
    switchVariant(p, a);
    expect((p.elements.find((e) => e.id === 'w2') as typeof w2).a.z).toBe(0);
    expect((variantState(p, b).elements.find((e) => e.id === 'w2') as typeof w2).a.z).toBe(1);
  });

  it('lege variant: zelfde plattegrond zonder inrichting en afwerking', () => {
    const p = house();
    area(p).finish.materialId = 'x';
    const e = emptyVariant(p, 'Leeg');
    expect(e.design!.elements.some((x) => x.type === 'furniture')).toBe(false);
    expect(area(e.design!).finish.materialId).toBeNull();
  });

  it('meubel en vloer naar andere varianten kopiëren (nieuwe ids)', () => {
    const p = house();
    const b = duplicateVariant(p, p.activeVariantId, 'B').id;
    area(p).finish.materialId = 'pvc-1';
    const r = copyToVariants(p, { elementIds: ['f1'], finishOf: { kind: 'floor', areaId: 'a1' } }, [b]);
    expect(r.copied).toBe(2);
    const st = variantState(p, b);
    expect(st.elements.filter((e) => e.type === 'furniture')).toHaveLength(2);
    expect(new Set(st.elements.map((e) => e.id)).size).toBe(st.elements.length);
    expect(area(st).finish.materialId).toBe('pvc-1');
  });

  it('verwijderen van de actieve variant wisselt eerst', () => {
    const p = house();
    const a = p.activeVariantId;
    const b = duplicateVariant(p, a, 'B').id;
    expect(removeVariant(p, a)).toBe(true);
    expect(p.activeVariantId).toBe(b);
    expect(p.variants).toHaveLength(1);
    expect(removeVariant(p, b)).toBe(false);
  });

  it('opslaan en openen: varianten blijven behouden; oud project krijgt één variant', () => {
    const p = house();
    const b = duplicateVariant(p, p.activeVariantId, 'B').id;
    area(p).finish.materialId = null;
    const json = JSON.parse(JSON.stringify(p));
    json.variants.find((v: { id: string }) => v.id === b).design.elements.find((e: { id: string }) => e.id === 'a1').finish.materialId = 'onbekend';
    const { project, warnings } = validateProject(json);
    expect(project.variants).toHaveLength(2);
    expect(warnings.some((w) => w.includes('variant “B”'))).toBe(true);
    const old = JSON.parse(JSON.stringify(house()));
    delete old.variants;
    delete old.activeVariantId;
    const v = validateProject(old).project;
    expect(v.variants).toHaveLength(1);
    expect(v.activeVariantId).toBe(v.variants[0].id);
    expect(v.variants[0].design).toBeNull();
  });

  it('mergeArchitecture laat inrichting van het doel staan', () => {
    const p = house();
    const merged = mergeArchitecture(p.elements.filter((e) => e.type !== 'furniture'), p.elements);
    expect(merged.filter((e) => e.type === 'furniture')).toHaveLength(1);
  });
});
