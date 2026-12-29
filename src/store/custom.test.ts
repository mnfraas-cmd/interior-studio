import { newDesign, designParts } from '../model/custom';
import { productFromDesign } from '../model/customProduct';
import type { FurnitureElement } from '../model/types';
import { newMaterial } from '../model/validateMaterial';
import { buildPackage, readProjectFile } from '../persistence/fileExport';
import { loadProject, saveProject } from '../persistence/db';
import { newProduct } from './libraryStore';
import { useProjectStore } from './projectStore';

describe('maatwerk in een project', () => {
  beforeEach(() => useProjectStore.getState().newProject());

  function setup() {
    const eiken = newMaterial('veneer', 'Eikenfineer');
    const d = newDesign('dresser');
    d.roleMaterials.front = eiken.id;
    const product = productFromDesign(d, newProduct('custom'), 'Dressoir');
    const floorId = useProjectStore.getState().project.floors[0].id;
    const a = useProjectStore.getState().placeProduct(product, floorId, { x: 0, z: 0 }, 0, { materials: [eiken] })!;
    const b = useProjectStore.getState().placeProduct(product, floorId, { x: 3, z: 0 }, 0, { materials: [eiken] })!;
    return { eiken, product, a, b, floorId };
  }

  it('plaatst een ontwerp met de materialen die het gebruikt', () => {
    const { eiken, product } = setup();
    const p = useProjectStore.getState().project;
    expect(p.materials.map((m) => m.id)).toEqual([eiken.id]);
    expect(p.products[0].model?.kind).toBe('custom');
    expect((p.elements[0] as FurnitureElement).width).toBeCloseTo(product.width!, 9);
  });

  it('materiaal op één onderdeel van één exemplaar verandert het andere exemplaar niet', () => {
    const { a, b, product } = setup();
    const top = product.slots.find((s) => s.name === 'Bovenblad')!;
    useProjectStore.getState().applyMaterial({ kind: 'slot', furnitureId: a, slot: top.id }, newMaterial('stone', 'Marmer'));
    const els = useProjectStore.getState().project.elements as FurnitureElement[];
    expect(els.find((e) => e.id === a)!.slotOverrides[top.id]?.materialId).toBeTruthy();
    expect(els.find((e) => e.id === b)!.slotOverrides[top.id]).toBeUndefined();
  });

  it('ontwerp bijwerken: alle exemplaren krijgen de nieuwe maten', () => {
    const { product, a, b } = setup();
    const m = product.model!;
    const d = structuredClone(m.kind === 'custom' ? m.design : newDesign('dresser'));
    if (d.config?.kind === 'cabinet') d.config.modules.push({ ...d.config.modules[0], id: 'extra' });
    const updated = { ...productFromDesign(d, product, 'Dressoir'), updatedAt: new Date(Date.now() + 1000).toISOString() };
    useProjectStore.getState().syncProduct(updated);
    const els = useProjectStore.getState().project.elements as FurnitureElement[];
    expect(els.find((e) => e.id === a)!.width).toBeCloseTo(updated.width!, 9);
    expect(els.find((e) => e.id === b)!.width).toBeCloseTo(updated.width!, 9);
  });

  it('opslaan, exporteren en importeren met ontwerp, onderdelen en materialen', async () => {
    const { product } = setup();
    const project = useProjectStore.getState().project;
    await saveProject(project);
    const loaded = await loadProject(project.id);
    expect(loaded!.warnings).toEqual([]);
    expect(loaded!.project.products[0].model).toEqual(product.model);
    const { data } = await buildPackage(project, async () => null);
    const imported = await readProjectFile(data);
    expect(imported.project.products[0].model).toEqual(product.model);
    const d = imported.project.products[0].model!;
    expect(d.kind === 'custom' && designParts(d.design).length).toBe(product.slots.length);
  });
});
