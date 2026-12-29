import fs from 'node:fs';
import path from 'node:path';
import { BLOCKED_URL, isLocalObjectUrl, peekGltfJson, resolveModelUrl, SUPPORTED_GLTF_EXTENSIONS } from './modelImport';

/** Fase 6A: ingebedde texturen (door GLTFLoader gemaakte blob-adressen) mogen, externe verzoeken niet. */

const ORIGIN = 'http://localhost:4321';
const files = new Map([['eiken.png', 'blob:http://localhost:4321/11111111-2222-3333-4444-555555555555'], ['kast.bin', 'blob:http://localhost:4321/66666666-7777-8888-9999-000000000000']]);
const own = new Set(files.values());

describe('verwijzingen in 3D-modellen', () => {
  it('laat de eigen bestanden en ingebedde data door', () => {
    expect(resolveModelUrl([...own][0], files, own, ORIGIN).status).toBe('own');
    expect(resolveModelUrl('data:image/png;base64,AAAA', files, own, ORIGIN).status).toBe('data');
  });

  it('laat object-adressen door die GLTFLoader zelf maakt voor ingebedde texturen (de witte-bank-fout)', () => {
    const embedded = 'blob:http://localhost:4321/0f8fad5b-d9cb-469f-a165-70867728950e';
    expect(isLocalObjectUrl(embedded, ORIGIN)).toBe(true);
    const r = resolveModelUrl(embedded, files, own, ORIGIN);
    expect(r).toEqual({ url: embedded, status: 'embedded' });
  });

  it('lost relatieve verwijzingen op bestandsnaam op, ook als de loader er blob:…/naam van maakte', () => {
    expect(resolveModelUrl('blob:http://localhost:4321/eiken.png', files, own, ORIGIN)).toEqual({ url: files.get('eiken.png'), status: 'file' });
    expect(resolveModelUrl('textures/Eiken.PNG', files, own, ORIGIN).status).toBe('file');
  });

  it('blokkeert externe adressen en object-adressen van een andere site', () => {
    for (const u of ['https://example.com/tracker.png', 'http://192.168.1.1/x.bin', '//cdn.example.com/a.png', 'file:///etc/passwd']) {
      expect(resolveModelUrl(u, files, own, ORIGIN)).toMatchObject({ url: BLOCKED_URL, status: 'external' });
    }
    expect(isLocalObjectUrl('blob:https://evil.example/0f8fad5b-d9cb-469f-a165-70867728950e', ORIGIN)).toBe(false);
    expect(resolveModelUrl('blob:https://evil.example/0f8fad5b-d9cb-469f-a165-70867728950e', files, own, ORIGIN).url).toBe(BLOCKED_URL);
  });

  it('meldt ontbrekende bestanden', () => {
    expect(resolveModelUrl('velvet_normal.jpg', files, own, ORIGIN)).toEqual({ url: BLOCKED_URL, status: 'missing', name: 'velvet_normal.jpg' });
  });

  it('leest de inhoud van een GLB voor de diagnose (extensies, afbeeldingen)', async () => {
    const dir = path.resolve(__dirname, '../test/fixtures/models');
    const glb = fs.readFileSync(path.join(dir, 'velvet-bank-draco.glb'));
    const json = await peekGltfJson({ name: 'velvet-bank-draco.glb', blob: new Blob([new Uint8Array(glb)]) });
    expect(json!.extensionsUsed).toEqual(expect.arrayContaining(['KHR_draco_mesh_compression', 'KHR_materials_sheen']));
    expect((json!.images as unknown[]).length).toBe(2);
    for (const e of json!.extensionsUsed as string[]) expect(SUPPORTED_GLTF_EXTENSIONS.has(e)).toBe(true);
  });
});
