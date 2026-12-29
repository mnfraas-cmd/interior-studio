import { SCHEMA_VERSION } from '../model/types';
import { createProject } from '../model/factory';
import { ProjectFormatError, validateProject } from '../model/validate';
import type { RoomElement } from '../model/types';
import { getAsset, deleteProject, listProjects, loadProject, putAsset, saveProject } from './db';
import { blobBytes, buildPackage, readProjectFile } from './fileExport';

describe('lokale opslag', () => {
  it('slaat een project op en leest het terug', async () => {
    const project = createProject('Woonkamer', { withTestRoom: true });
    (project.elements[0] as RoomElement).width = 5.35;
    await saveProject(project);
    expect((await listProjects()).map((p) => p.name)).toContain('Woonkamer');
    const loaded = await loadProject(project.id);
    expect(loaded?.project.elements[0]).toMatchObject({ width: 5.35 });
  });

  it('verwijdert een project samen met zijn bestanden', async () => {
    const project = createProject('Weg');
    await saveProject(project);
    await putAsset({ id: 'a1', projectId: project.id, kind: 'underlay', mimeType: 'image/png', name: 'x', blob: new Blob(['x']), createdAt: '' });
    await deleteProject(project.id);
    expect(await loadProject(project.id)).toBeNull();
    expect(await getAsset('a1')).toBeUndefined();
  });

  it('bewaart een kopie: latere wijzigingen in het geheugen veranderen de opslag niet', async () => {
    const project = createProject('Kopie');
    await saveProject(project);
    project.name = 'Veranderd';
    expect((await loadProject(project.id))?.project.name).toBe('Kopie');
  });
});

describe('validatie en compatibiliteit', () => {
  it('opent projecten uit fase 1 (schema 1)', () => {
    const fase1 = {
      schemaVersion: 1,
      id: 'project_oud',
      name: 'Oud project',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
      floors: [{ id: 'f1', name: 'Begane grond', elevation: 0, height: 2.8 }],
      elements: [
        { id: 'r1', type: 'room', name: 'Testkamer', floorId: 'f1', position: { x: 0, z: 0 }, width: 4, depth: 3.5, height: 2.6, wallThickness: 0.1, floorThickness: 0.05 },
        { id: 'b1', type: 'block', name: 'Blok 1', floorId: 'f1', position: { x: 1, z: 1 }, elevation: 0, width: 1, depth: 0.6, height: 0.8, rotation: 0, color: '#b9a58c' },
      ],
      settings: { displayUnit: 'cm', gridSize: 0.1 },
    };
    const { project, warnings } = validateProject(fase1);
    expect(warnings).toEqual([]);
    expect(project.schemaVersion).toBe(SCHEMA_VERSION);
    expect(project.elements).toHaveLength(2);
    expect(project.underlays).toEqual([]);
    expect(project.settings.autosave).toBe(true);
  });

  it('slaat ongeldige elementen over met een waarschuwing', () => {
    const project = createProject();
    const raw = {
      ...project,
      elements: [
        { id: 'w', type: 'wall', name: 'M', floorId: project.floors[0].id, a: { x: 0, z: 0 }, b: { x: 1, z: 0 }, thickness: -1, height: 2 },
        { id: 'o', type: 'opening', name: 'Deur', floorId: project.floors[0].id, wallId: 'bestaat-niet', kind: 'door', offset: 1, width: 1, height: 2, sill: 0 },
        { id: 'x', type: 'raket', floorId: project.floors[0].id },
        { id: 'a', type: 'area', name: 'R', floorId: 'onbekend', points: [{ x: 0, z: 0 }, { x: 1, z: 0 }, { x: 1, z: 1 }] },
      ],
    };
    const { project: result, warnings } = validateProject(raw);
    expect(result.elements).toHaveLength(0);
    expect(warnings).toHaveLength(4);
  });

  it('weigert projecten zonder verplichte onderdelen of van een nieuwere versie', () => {
    expect(() => validateProject(null)).toThrow(ProjectFormatError);
    expect(() => validateProject({ id: 'x', name: 'x', floors: [], elements: [] })).toThrow(ProjectFormatError);
    expect(() => validateProject({ schemaVersion: 99, id: 'x', name: 'x', floors: [{}], elements: [] })).toThrow(/nieuwere/);
  });
});

describe('projectpakket (.istudio)', () => {
  it('neemt onderleggers mee en leest alles terug', async () => {
    const project = createProject('Met onderlegger');
    const bytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]);
    project.assets.push({ id: 'asset_1', kind: 'underlay', name: 'plattegrond', mimeType: 'image/png', bytes: bytes.length });
    project.underlays.push({
      id: 'u1', floorId: project.floors[0].id, name: 'plattegrond', assetId: 'asset_1', sourceKind: 'image',
      pixelWidth: 1000, pixelHeight: 800, position: { x: 1, z: 2 }, rotation: 0.1, metersPerPixel: 0.01,
      opacity: 0.5, locked: true, visible: true, calibrated: true,
    });
    const { data, missing } = await buildPackage(project, async () => new Blob([bytes], { type: 'image/png' }));
    expect(missing).toEqual([]);
    const imported = await readProjectFile(data);
    expect(imported.warnings).toEqual([]);
    expect(imported.project.underlays[0]).toMatchObject({ metersPerPixel: 0.01, locked: true, calibrated: true });
    expect(await blobBytes(imported.assets[0].blob)).toEqual(bytes);
  });

  it('opent ook het oude .istudio.json-formaat', async () => {
    const project = createProject('Json');
    const imported = await readProjectFile(new Blob([JSON.stringify(project)]));
    expect(imported.project.name).toBe('Json');
  });

  it('meldt ontbrekende bestanden', async () => {
    const project = createProject();
    project.assets.push({ id: 'weg', kind: 'underlay', name: 'kwijt', mimeType: 'image/png', bytes: 1 });
    const { missing } = await buildPackage(project, async () => null);
    expect(missing).toEqual(['kwijt']);
  });
});
