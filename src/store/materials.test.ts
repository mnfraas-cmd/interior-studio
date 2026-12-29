import { createProject, createWall, createArea, createFloor } from '../model/factory';
import { defaultParams, slotsFor } from '../model/parametric';
import type { Material } from '../model/materials';
import { getFinish } from '../model/surfaceTarget';
import type { FurnitureElement, WallElement } from '../model/types';
import { validateProject } from '../model/validate';
import { newMaterial } from '../model/validateMaterial';
import { getAsset, loadProject, putAsset, saveProject } from '../persistence/db';
import { blobBytes, buildPackage, readProjectFile } from '../persistence/fileExport';
import { newProduct } from './libraryStore';
import { useMaterialStore } from './materialStore';
import { useProjectStore } from './projectStore';

void createFloor;

function behang(): Material {
  const m = newMaterial('wallpaper', 'Botanisch groen');
  m.wallpaper = { kind: 'pattern', rollWidth: 0.53, rollLength: 10.05, patternRepeat: 0.64, horizontalRepeat: null, match: 'offset', offset: 0.32, direction: 'vertical' };
  m.images = [{ assetId: 'asset_bron', role: 'swatch', name: 'staal.jpg', mimeType: 'image/jpeg', bytes: 3 }];
  m.texture = { assetId: 'asset_tex', sourceAssetId: 'asset_bron', width: 0.53, height: 0.64, edits: { quad: [[0, 0], [1, 0], [1, 1], [0, 1]], rotation: 0, flipX: false, flipY: false, brightness: 0, contrast: 0, saturation: 0, hue: 0 }, pixelWidth: 10, pixelHeight: 12 };
  m.pbr = { normal: { assetId: 'asset_normal', name: 'normal.png', mimeType: 'image/png', bytes: 2 } };
  return m;
}

function verf(): Material {
  const m = newMaterial('paint', 'Kalkwit');
  m.color = '#efece4';
  m.paint!.colorRefs = [{ system: 'RAL', code: '9010' }];
  return m;
}

function stof(): Material {
  const m = newMaterial('upholstery', 'Bouclé oker');
  m.color = '#c49a5a';
  return m;
}

function setup() {
  useProjectStore.getState().newProject();
  const project = useProjectStore.getState().project;
  const floorId = project.floors[0].id;
  const wall = createWall(floorId, { x: 0, z: 0 }, { x: 4, z: 0 });
  const area = createArea(floorId, [{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 4, z: 3 }, { x: 0, z: 3 }]);
  useProjectStore.getState().addElements([wall, area], 'test');
  return { floorId, wall, area };
}

describe('materialen in een project', () => {
  it('verschillende materialen op beide zijden van één muur, in één undo-stap per wijziging', () => {
    const { wall } = setup();
    const s = useProjectStore.getState();
    s.applyMaterial({ kind: 'wall', wallId: wall.id, side: 'left' }, behang());
    useProjectStore.getState().applyMaterial({ kind: 'wall', wallId: wall.id, side: 'right' }, verf());
    const p = useProjectStore.getState().project;
    const w = p.elements.find((e) => e.id === wall.id) as WallElement;
    expect(p.materials.find((m) => m.id === w.faces.left.materialId)!.name).toBe('Botanisch groen');
    expect(p.materials.find((m) => m.id === w.faces.right.materialId)!.name).toBe('Kalkwit');
    // Alle bestanden van het materiaal staan in het project (voor exporteren).
    expect(p.assets.map((a) => a.id).sort()).toEqual(['asset_bron', 'asset_normal', 'asset_tex']);
    useProjectStore.getState().undo();
    const after = useProjectStore.getState().project.elements.find((e) => e.id === wall.id) as WallElement;
    expect(after.faces.right.materialId).toBeNull();
    expect(after.faces.left.materialId).not.toBeNull();
  });

  it('patroon verschuiven en aanzet wijzigen zijn ongedaan te maken', () => {
    const { wall } = setup();
    const target = { kind: 'wall' as const, wallId: wall.id, side: 'left' as const };
    useProjectStore.getState().applyMaterial(target, behang());
    useProjectStore.getState().updateFinish(target, { stripStart: 0.12, offsetV: 0.2 });
    expect(getFinish(useProjectStore.getState().project, target)).toMatchObject({ stripStart: 0.12, offsetV: 0.2 });
    useProjectStore.getState().undo();
    expect(getFinish(useProjectStore.getState().project, target)!.stripStart).toBe(0);
    useProjectStore.getState().redo();
    expect(getFinish(useProjectStore.getState().project, target)!.stripStart).toBe(0.12);
  });

  it('materiaal op een meubelonderdeel verandert andere exemplaren van hetzelfde product niet', () => {
    const { floorId } = setup();
    const product = { ...newProduct('seating'), name: 'Bank', width: 2, depth: 0.9, height: 0.8, model: { kind: 'parametric' as const, shape: 'sofa' as const, params: defaultParams('sofa') }, modelSource: 'simplified' as const, slots: slotsFor('sofa') };
    const a = useProjectStore.getState().placeProduct(product, floorId, { x: 1, z: 1 })!;
    const b = useProjectStore.getState().placeProduct(product, floorId, { x: 3, z: 1 })!;
    const slot = product.slots[0].id;
    useProjectStore.getState().applyMaterial({ kind: 'slot', furnitureId: a, slot }, stof());
    const p = useProjectStore.getState().project;
    const fa = p.elements.find((e) => e.id === a) as FurnitureElement;
    const fb = p.elements.find((e) => e.id === b) as FurnitureElement;
    expect(fa.slotOverrides[slot]?.materialId).toBeTruthy();
    expect(fb.slotOverrides[slot]?.materialId ?? null).toBeNull();
    // Het product zelf blijft ongewijzigd.
    expect(p.products[0].slots).toEqual(product.slots);
  });

  it('vloer en plafond hebben elk een eigen materiaal', () => {
    const { area } = setup();
    useProjectStore.getState().applyMaterial({ kind: 'floor', areaId: area.id }, newMaterial('wood', 'Eiken'));
    useProjectStore.getState().applyMaterial({ kind: 'ceiling', areaId: area.id }, verf());
    const p = useProjectStore.getState().project;
    expect(getFinish(p, { kind: 'floor', areaId: area.id })!.materialId).not.toBe(getFinish(p, { kind: 'ceiling', areaId: area.id })!.materialId);
  });

  it('slaat op, exporteert en importeert opnieuw inclusief alle materiaalbestanden', async () => {
    const { wall } = setup();
    useProjectStore.getState().applyMaterial({ kind: 'wall', wallId: wall.id, side: 'left' }, behang());
    useProjectStore.getState().updateFinish({ kind: 'wall', wallId: wall.id, side: 'left' }, { stripStart: 0.1, continuous: true });
    const project = useProjectStore.getState().project;

    await saveProject(project);
    const loaded = await loadProject(project.id);
    expect(loaded!.warnings).toEqual([]);
    expect(loaded!.project.materials[0]).toEqual(project.materials[0]);

    const files: Record<string, Uint8Array> = { asset_bron: new Uint8Array([1, 2, 3]), asset_tex: new Uint8Array([4, 5]), asset_normal: new Uint8Array([6, 7]) };
    const { data, missing } = await buildPackage(project, async (id) => (files[id] ? new Blob([files[id]], { type: 'image/png' }) : null));
    expect(missing).toEqual([]);
    const imported = await readProjectFile(data);
    expect(imported.warnings).toEqual([]);
    expect(imported.project.materials[0].wallpaper).toEqual(project.materials[0].wallpaper);
    expect(imported.project.materials[0].texture).toEqual(project.materials[0].texture);
    const w = imported.project.elements.find((e) => e.id === wall.id) as WallElement;
    expect(w.faces.left).toMatchObject({ stripStart: 0.1, continuous: true });
    expect(imported.assets.map((a) => a.id).sort()).toEqual(['asset_bron', 'asset_normal', 'asset_tex']);
    expect(await blobBytes(imported.assets.find((a) => a.id === 'asset_tex')!.blob)).toEqual(files.asset_tex);
  });

  it('opent projecten uit fase 3 (schema 3) en vult nieuwe afwerkingsvelden aan', () => {
    const p = createProject();
    const wall = createWall(p.floors[0].id, { x: 0, z: 0 }, { x: 2, z: 0 });
    const old = { ...p, schemaVersion: 3, elements: [{ ...wall, faces: { left: { materialId: null, offsetU: 0, offsetV: 0, rotation: 0 }, right: { materialId: null, offsetU: 0, offsetV: 0, rotation: 0 } } }] };
    const r = validateProject(old);
    expect(r.warnings).toEqual([]);
    expect((r.project.elements[0] as WallElement).faces.left).toMatchObject({ stripStart: 0, continuous: false, muralScale: 1 });
  });

  it('maakt verwijzingen naar ontbrekende materialen los, met een melding', () => {
    const p = createProject();
    const wall = createWall(p.floors[0].id, { x: 0, z: 0 }, { x: 2, z: 0 });
    wall.faces.left.materialId = 'mat_weg';
    const r = validateProject({ ...p, elements: [wall] });
    expect((r.project.elements[0] as WallElement).faces.left.materialId).toBeNull();
    expect(r.warnings[0]).toMatch(/Materiaal/);
  });
});

describe('materialenbibliotheek', () => {
  it('bewaart, dupliceert, filtert en verwijdert; bestanden blijven zolang iets ze gebruikt', async () => {
    await putAsset({ id: 'asset_libtex', projectId: 'library', kind: 'texture', mimeType: 'image/png', name: 'tex.png', blob: new Blob(['x']), createdAt: '' });
    const lib = useMaterialStore.getState();
    const m = behang();
    m.images = [];
    m.pbr = {};
    m.texture = { ...m.texture!, assetId: 'asset_libtex', sourceAssetId: 'asset_libtex' };
    await lib.save(m);
    await useMaterialStore.getState().save(verf());
    const copy = (await useMaterialStore.getState().duplicate(m.id))!;
    await useMaterialStore.getState().toggleFavorite(copy.id);
    await useMaterialStore.getState().load();
    const all = useMaterialStore.getState().materials;
    expect(all).toHaveLength(3);
    expect(all.find((x) => x.id === copy.id)!.favorite).toBe(true);
    const { filterMaterials } = await import('./materialStore');
    expect(filterMaterials(all, '9010', 'all', false).map((x) => x.name)).toEqual(['Kalkwit']);
    expect(filterMaterials(all, '', 'wallpaper', true)).toHaveLength(1);

    useProjectStore.getState().newProject();
    await useMaterialStore.getState().remove(m.id);
    expect(await getAsset('asset_libtex')).toBeTruthy(); // de kopie gebruikt dezelfde textuur
    await useMaterialStore.getState().remove(copy.id);
    expect(await getAsset('asset_libtex')).toBeUndefined();
  });
});
