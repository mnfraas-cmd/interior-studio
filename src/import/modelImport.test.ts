import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';
import { detectFormat, guessUnit, listMaterials, MODEL_UNIT_FACTOR, prepareModel, preparedSize, rawSize, uniformScaleFor } from './modelImport';

// Kast van 120 × 200 × 45 cm als OBJ in centimeters, met Z omhoog (zoals veel CAD-pakketten).
const OBJ = `
mtllib kast.mtl
o Kast
v 0 0 0
v 120 0 0
v 120 45 0
v 0 45 0
v 0 0 200
v 120 0 200
v 120 45 200
v 0 45 200
usemtl Eiken
f 1 2 3 4
f 5 6 7 8
f 1 2 6 5
usemtl Greep
f 2 3 7 6
f 3 4 8 7
f 4 1 5 8
`;
const MTL = `newmtl Eiken\nKd 0.62 0.45 0.30\nnewmtl Greep\nKd 0.1 0.1 0.1\n`;

function loadObj() {
  const materials = new MTLLoader().parse(MTL, '');
  materials.preload();
  return new OBJLoader().setMaterials(materials).parse(OBJ);
}

describe('3D-modellen importeren', () => {
  it('herkent het hoofdbestand tussen bijbehorende bestanden', () => {
    const blob = new Blob(['']);
    expect(detectFormat([{ name: 'hout.jpg', blob }, { name: 'kast.mtl', blob }, { name: 'Kast.OBJ', blob }])?.format).toBe('obj');
    expect(detectFormat([{ name: 'model.bin', blob }, { name: 'stoel.gltf', blob }])?.format).toBe('gltf');
    expect(detectFormat([{ name: 'foto.png', blob }])).toBeNull();
  });

  it('leest materialen uit het .mtl-bestand', () => {
    const names = listMaterials(loadObj()).map((m) => m.name);
    expect(names).toEqual(['Eiken', 'Greep']);
  });

  it('stelt de eenheid voor op basis van de grootte', () => {
    const obj = loadObj();
    const s = rawSize(obj);
    expect(guessUnit('obj', s).unit).toBe('cm');
    expect(guessUnit('glb', new THREE.Vector3(2.2, 0.8, 0.9)).unit).toBe('m');
  });

  it('corrigeert oriëntatie, schaal en zet de onderkant op de vloer', () => {
    const obj = loadObj();
    const k = MODEL_UNIT_FACTOR.cm;
    // Z-omhoog naar Y-omhoog: −90° om de X-as.
    const transform = { rotation: [-Math.PI / 2, 0, 0] as [number, number, number], scale: [k, k, k] as [number, number, number], alignToFloor: true };
    const size = preparedSize(obj, transform);
    expect(size.width).toBeCloseTo(1.2, 6);
    expect(size.height).toBeCloseTo(2.0, 6);
    expect(size.depth).toBeCloseTo(0.45, 6);
    const g = prepareModel(obj, transform);
    g.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(g);
    expect(box.min.y).toBeCloseTo(0, 6);
    expect((box.min.x + box.max.x) / 2).toBeCloseTo(0, 6);
    expect((box.min.z + box.max.z) / 2).toBeCloseTo(0, 6);
  });

  it('schaalt proportioneel naar één productmaat (geen vervorming)', () => {
    const obj = loadObj();
    const rotation: [number, number, number] = [-Math.PI / 2, 0, 0];
    // Stel: product is 210 cm hoog i.p.v. 200 cm in het model.
    const k = uniformScaleFor(obj, rotation, 'height', 2.1);
    const size = preparedSize(obj, { rotation, scale: [k, k, k], alignToFloor: true });
    expect(size.height).toBeCloseTo(2.1, 6);
    expect(size.width / size.height).toBeCloseTo(120 / 200, 6);
    expect(size.depth / size.height).toBeCloseTo(45 / 200, 6);
  });
});

// ---------- Fase 7: materiaalslots, texturen en extensies ----------
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { assignSlotNames, parseMtlMaps, SUPPORTED_GLTF_EXTENSIONS, textureLoaded } from './modelImport';

describe('fase 7: unieke materiaalslots', () => {
  it('geeft verschillende materialen met dezelfde naam elk een eigen slot', () => {
    const root = new THREE.Group();
    const a = new THREE.MeshStandardMaterial({ name: 'Wood' });
    const b = new THREE.MeshStandardMaterial({ name: 'Wood' });
    const c = new THREE.MeshStandardMaterial();
    const g = new THREE.BoxGeometry();
    root.add(new THREE.Mesh(g, a), new THREE.Mesh(g, b), new THREE.Mesh(g, a), new THREE.Mesh(g, c));
    assignSlotNames(root);
    expect(a.name).toBe('Wood');
    expect(b.name).toBe('Wood (2)');
    expect(c.name).toBe('Materiaal 3');
    // Opnieuw laden geeft dezelfde namen (deterministisch).
    const again = new THREE.Group();
    const a2 = new THREE.MeshStandardMaterial({ name: 'Wood' });
    const b2 = new THREE.MeshStandardMaterial({ name: 'Wood' });
    again.add(new THREE.Mesh(g, a2), new THREE.Mesh(g, b2));
    assignSlotNames(again);
    expect([a2.name, b2.name]).toEqual(['Wood', 'Wood (2)']);
    expect(listMaterials(root).map((m) => m.name)).toEqual(['Wood', 'Wood (2)', 'Materiaal 3']);
  });

  it('meldt een textuur zonder afbeelding nooit als geladen', () => {
    expect(textureLoaded(null)).toBe(false);
    expect(textureLoaded(new THREE.Texture())).toBe(false);
    expect(textureLoaded(new THREE.Texture({ width: 0, height: 0 } as unknown as HTMLImageElement))).toBe(false);
    expect(textureLoaded(new THREE.Texture({ width: 512, height: 512 } as unknown as HTMLImageElement))).toBe(true);
    expect(textureLoaded(new THREE.DataTexture(new Uint8Array(4), 1, 1))).toBe(true);
  });

  it('leest normal, bump en andere maps uit een .mtl-bestand', () => {
    const maps = parseMtlMaps('newmtl Eiken\nmap_Kd eiken.jpg\nmap_Bump -bm 0.4 eiken_bump.png\nnorm eiken_n.png\nnewmtl Greep\nKd 0 0 0\n');
    expect(maps.get('Eiken')).toEqual({ map: 'eiken.jpg', bump: 'eiken_bump.png', normal: 'eiken_n.png' });
    expect(maps.get('Greep')).toEqual({});
  });

  it('noemt alleen extensies als ondersteund die de GLTFLoader echt kent', () => {
    const src = readFileSync(resolve(__dirname, '../../node_modules/three/examples/jsm/loaders/GLTFLoader.js'), 'utf8');
    const block = src.slice(src.indexOf('const EXTENSIONS = {'), src.indexOf('};', src.indexOf('const EXTENSIONS = {')));
    const known = new Set([...block.matchAll(/'([A-Z]+_[A-Za-z_]+)'/g)].map((m) => m[1]));
    for (const e of SUPPORTED_GLTF_EXTENSIONS) expect(known.has(e), e).toBe(true);
    expect(SUPPORTED_GLTF_EXTENSIONS.has('KHR_materials_pbrSpecularGlossiness')).toBe(false);
    expect(SUPPORTED_GLTF_EXTENSIONS.has('KHR_materials_variants')).toBe(false);
  });
});
