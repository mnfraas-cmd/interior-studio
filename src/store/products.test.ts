import { SCHEMA_VERSION } from '../model/types';
import { createProject } from '../model/factory';
import { defaultParams, slotsFor } from '../model/parametric';
import type { FurnitureElement } from '../model/types';
import type { Product } from '../model/product';
import { validateProject } from '../model/validate';
import { getAsset, loadProject, putAsset, saveProject } from '../persistence/db';
import { blobBytes, buildPackage, readProjectFile } from '../persistence/fileExport';
import { newProduct, useLibraryStore } from './libraryStore';
import { useProjectStore } from './projectStore';

function bank(): Product {
  const p = newProduct('seating');
  return {
    ...p,
    name: 'Bank Oslo',
    brand: 'Nordform',
    price: 1299,
    width: 2.14,
    depth: 0.92,
    height: 0.78,
    model: { kind: 'parametric', shape: 'sofa', params: defaultParams('sofa') },
    modelSource: 'simplified',
    slots: slotsFor('sofa'),
    photos: [{ assetId: 'asset_foto', view: 'front', name: 'voor.jpg', mimeType: 'image/jpeg', bytes: 4 }],
  };
}

function stoelMetModel(): Product {
  const p = newProduct('chairs');
  return {
    ...p,
    name: 'Stoel',
    width: 0.48,
    depth: 0.55,
    height: 0.82,
    modelSource: 'original',
    model: {
      kind: 'file',
      format: 'glb',
      mainFile: { assetId: 'asset_glb', name: 'stoel.glb', mimeType: 'model/gltf-binary', bytes: 6 },
      files: [{ assetId: 'asset_glb', name: 'stoel.glb', mimeType: 'model/gltf-binary', bytes: 6 }],
      transform: { rotation: [0, 0, 0], scale: [0.01, 0.01, 0.01], alignToFloor: true },
      materialNames: ['Eiken'],
    },
  };
}

describe('producten in een project', () => {
  beforeEach(() => useProjectStore.getState().newProject());

  it('plaatst een product op ware grootte en kopieert het naar het project', () => {
    const s = useProjectStore.getState();
    const product = bank();
    const id = s.placeProduct(product, s.project.floors[0].id, { x: 1.23456, z: 2 }, Math.PI / 2)!;
    const { project } = useProjectStore.getState();
    const f = project.elements.find((e) => e.id === id) as FurnitureElement;
    expect(f).toMatchObject({ type: 'furniture', width: 2.14, depth: 0.92, height: 0.78, sizeLocked: true, rotation: Math.PI / 2, position: { x: 1.2346, z: 2 } });
    expect(project.products).toHaveLength(1);
    expect(project.assets.map((a) => a.id)).toEqual(['asset_foto']);
    useProjectStore.getState().undo();
    expect(useProjectStore.getState().project.elements).toHaveLength(0);
  });

  it('weigert plaatsen zonder volledige maten', () => {
    const s = useProjectStore.getState();
    expect(s.placeProduct({ ...bank(), height: null }, s.project.floors[0].id, { x: 0, z: 0 })).toBeNull();
  });

  it('werkt exemplaren bij als het product in de bibliotheek verandert, behalve ontgrendelde', () => {
    const s = useProjectStore.getState();
    const p = bank();
    const a = s.placeProduct(p, s.project.floors[0].id, { x: 0, z: 0 })!;
    const b = useProjectStore.getState().placeProduct(p, s.project.floors[0].id, { x: 3, z: 0 })!;
    useProjectStore.getState().updateElement(b, { sizeLocked: false, width: 2.5 });
    useProjectStore.getState().syncProduct({ ...p, width: 2.24, updatedAt: new Date(Date.now() + 1000).toISOString() });
    const els = useProjectStore.getState().project.elements as FurnitureElement[];
    expect(els.find((e) => e.id === a)!.width).toBe(2.24);
    expect(els.find((e) => e.id === b)!.width).toBe(2.5);
  });

  it('slaat op en opent opnieuw met product en bestanden', async () => {
    const s = useProjectStore.getState();
    s.placeProduct(stoelMetModel(), s.project.floors[0].id, { x: 1, z: 1 });
    const project = useProjectStore.getState().project;
    await saveProject(project);
    const loaded = await loadProject(project.id);
    expect(loaded?.warnings).toEqual([]);
    expect(loaded?.project.products[0].model).toMatchObject({ kind: 'file', format: 'glb', transform: { scale: [0.01, 0.01, 0.01] } });
    expect(loaded?.project.elements[0]).toMatchObject({ type: 'furniture', width: 0.48 });
  });

  it('exporteert en importeert een pakket met productfoto’s en 3D-modellen', async () => {
    const s = useProjectStore.getState();
    s.placeProduct(bank(), s.project.floors[0].id, { x: 1, z: 1 });
    useProjectStore.getState().placeProduct(stoelMetModel(), s.project.floors[0].id, { x: 3, z: 1 });
    const project = useProjectStore.getState().project;
    const files: Record<string, Uint8Array> = { asset_foto: new Uint8Array([255, 216, 255, 224]), asset_glb: new Uint8Array([103, 108, 84, 70, 2, 0]) };
    const { data, missing } = await buildPackage(project, async (id) => (files[id] ? new Blob([files[id]]) : null));
    expect(missing).toEqual([]);
    const imported = await readProjectFile(data);
    expect(imported.warnings).toEqual([]);
    expect(imported.project.products.map((p) => p.name).sort()).toEqual(['Bank Oslo', 'Stoel']);
    expect(imported.assets.map((a) => a.id).sort()).toEqual(['asset_foto', 'asset_glb']);
    const glb = imported.assets.find((a) => a.id === 'asset_glb')!;
    expect(await blobBytes(glb.blob)).toEqual(files.asset_glb);
  });

  it('slaat meubels zonder bijbehorend product over bij het openen', () => {
    const p = createProject();
    const raw = { ...p, elements: [{ id: 'x', type: 'furniture', name: 'Wees', floorId: p.floors[0].id, productId: 'bestaat-niet', position: { x: 0, z: 0 }, elevation: 0, rotation: 0, width: 1, depth: 1, height: 1 }] };
    const r = validateProject(raw);
    expect(r.project.elements).toHaveLength(0);
    expect(r.warnings[0]).toMatch(/product/);
  });

  it('opent projecten uit fase 2 (schema 2) zonder producten', () => {
    const p = createProject();
    const { products: _p, materials: _m, ...fase2 } = { ...p, schemaVersion: 2 };
    void _p;
    void _m;
    const r = validateProject(fase2);
    expect(r.project.products).toEqual([]);
    expect(r.project.schemaVersion).toBe(SCHEMA_VERSION);
  });
});

describe('productbibliotheek', () => {
  it('bewaart, dupliceert, markeert favorieten en verwijdert; bestanden blijven zolang iets ze gebruikt', async () => {
    const lib = useLibraryStore.getState();
    await putAsset({ id: 'asset_foto', projectId: 'library', kind: 'photo', mimeType: 'image/jpeg', name: 'voor.jpg', blob: new Blob(['x']), createdAt: '' });
    const p = bank();
    await lib.save(p);
    const copy = (await useLibraryStore.getState().duplicate(p.id))!;
    await useLibraryStore.getState().toggleFavorite(copy.id);
    await useLibraryStore.getState().load();
    expect(useLibraryStore.getState().products).toHaveLength(2);
    expect(useLibraryStore.getState().products.find((x) => x.id === copy.id)!.favorite).toBe(true);

    await useLibraryStore.getState().remove(p.id);
    // De kopie gebruikt dezelfde foto: die blijft staan.
    expect(await getAsset('asset_foto')).toBeTruthy();
    await useLibraryStore.getState().remove(copy.id);
    expect(await getAsset('asset_foto')).toBeUndefined();
  });
});
