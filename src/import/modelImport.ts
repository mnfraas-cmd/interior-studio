import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MODEL_FORMATS, type ModelFormat, type ModelTransform } from '../model/product';

/**
 * Import van 3D-modellen: GLB, glTF (met losse .bin en texturen) en OBJ (met .mtl en texturen).
 *
 * Alle bestanden worden als losse blobs aangeleverd. Verwijzingen tussen bestanden
 * (bijvoorbeeld een .gltf die naar model.bin en hout.jpg verwijst) worden op
 * bestandsnaam opgelost. Ontbrekende bestanden worden gemeld, niet verzonnen.
 */

export interface InputFile {
  name: string;
  blob: Blob;
}

export interface TextureReport {
  material: string;
  /** Soort textuur, bijv. 'basiskleur', 'normal map'. */
  slot: string;
  loaded: boolean;
  /** Bestandsnaam zoals het model of .mtl-bestand die noemt (indien bekend). */
  file?: string;
}

export interface MaterialReport {
  name: string;
  /** Three.js-materiaaltype, bijv. MeshPhysicalMaterial. */
  type: string;
  color: string;
  hasTexture: boolean;
  /** Bijzondere eigenschappen: fluweel (sheen), glas (transmissie), lak (clearcoat) … */
  features: string[];
  textures: TextureReport[];
}

export interface ModelDiagnostics {
  meshes: number;
  triangles: number;
  vertexColors: boolean;
  /** Ingebedde of losse afbeeldingen in het bestand. */
  images: number;
  texturesLoaded: number;
  texturesFailed: number;
  extensionsUsed: string[];
  unsupported: string[];
  compression: string[];
}

export interface LoadedModel {
  object: THREE.Object3D;
  format: ModelFormat;
  mainName: string;
  materials: MaterialReport[];
  missingFiles: string[];
  /** Externe adressen waar het model naar verwees; nooit opgehaald. */
  externalFiles: string[];
  warnings: string[];
  diagnostics: ModelDiagnostics;
}

/** Vervangt geblokkeerde verwijzingen: een leeg data-adres, dus geen netwerkverzoek. */
export const BLOCKED_URL = 'data:application/octet-stream;base64,';

export const MODEL_EXTENSIONS = ['.glb', '.gltf', '.obj'];

const ext = (name: string) => name.toLowerCase().slice(name.lastIndexOf('.'));
const baseName = (url: string) => decodeURIComponent(url.split(/[\\/]/).pop() ?? url).split('?')[0].toLowerCase();

export function detectFormat(files: InputFile[]): { format: ModelFormat; main: InputFile } | null {
  for (const format of MODEL_FORMATS) {
    const main = files.find((f) => ext(f.name) === `.${format}`);
    if (main) return { format, main };
  }
  return null;
}

/**
 * Is dit een echt object-adres (door URL.createObjectURL gemaakt) van deze pagina?
 * Zo'n adres verwijst naar gegevens in het geheugen; het kan nooit een netwerkverzoek doen.
 * GLTFLoader maakt deze zelf voor afbeeldingen die in het bestand zijn ingebed.
 */
export function isLocalObjectUrl(url: string, origin = typeof location !== 'undefined' ? location.origin : ''): boolean {
  const m = url.match(/^blob:(.+)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i);
  if (!m) return false;
  return m[1] === origin || m[1] === 'nodedata:' || m[1] === 'nodedata' || (origin === 'null' && m[1] === 'null');
}

/**
 * Lost een verwijzing uit een modelbestand op. Volgorde:
 * 1. eigen bestanden en ingebedde data (data:) ongewijzigd;
 * 2. een meegeleverd bestand met dezelfde naam (ook als de loader er 'blob:…/hout.png' van maakte);
 * 3. een object-adres dat de loader zelf maakte (ingebedde textuur in een GLB);
 * 4. alles anders wordt geblokkeerd en gemeld: extern adres of ontbrekend bestand.
 */
export function resolveModelUrl(
  url: string,
  files: Map<string, string>,
  own: Set<string>,
  origin?: string,
): { url: string; status: 'own' | 'data' | 'file' | 'embedded' | 'external' | 'missing'; name?: string } {
  if (own.has(url)) return { url, status: 'own' };
  if (url.startsWith('data:')) return { url, status: 'data' };
  const hit = files.get(baseName(url));
  if (hit) return { url: hit, status: 'file' };
  if (isLocalObjectUrl(url, origin)) return { url, status: 'embedded' };
  if (/^(https?|ftp|file|wss?):/i.test(url) || url.startsWith('//')) return { url: BLOCKED_URL, status: 'external', name: url };
  return { url: BLOCKED_URL, status: 'missing', name: baseName(url) };
}

let draco: DRACOLoader | null = null;
function dracoLoader(): DRACOLoader {
  if (!draco) {
    draco = new DRACOLoader();
    draco.setDecoderPath(new URL('./draco/', document.baseURI).href);
  }
  return draco;
}

let ktx2: KTX2Loader | null = null;
/** KTX2/Basis-texturen (KHR_texture_basisu); de transcoder staat lokaal in /basis. */
function ktx2Loader(): KTX2Loader | null {
  if (ktx2) return ktx2;
  try {
    const canvas = document.createElement('canvas');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
    ktx2 = new KTX2Loader().setTranscoderPath(new URL('./basis/', document.baseURI).href).detectSupport(renderer);
    renderer.dispose();
  } catch {
    ktx2 = null;
  }
  return ktx2;
}

/** Leest de JSON van een glTF of GLB, zonder iets te laden (voor de diagnose). */
export async function peekGltfJson(main: InputFile): Promise<Record<string, unknown> | null> {
  try {
    const buf = new Uint8Array(await blobToArrayBuffer(main.blob));
    if (ext(main.name) === '.gltf') return JSON.parse(new TextDecoder().decode(buf));
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    if (view.getUint32(0, true) !== 0x46546c67) return null; // 'glTF'
    const len = view.getUint32(12, true);
    return JSON.parse(new TextDecoder().decode(buf.subarray(20, 20 + len)));
  } catch {
    return null;
  }
}

function blobToArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as ArrayBuffer);
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(blob);
  });
}

/**
 * Extensies die de meegeleverde GLTFLoader (Three.js r170) echt verwerkt. Gecontroleerd tegen de
 * EXTENSIONS-tabel van de loader (zie modelImport.test.ts). Niet in deze lijst, dus als niet
 * ondersteund gemeld: KHR_materials_pbrSpecularGlossiness (verwijderd uit Three.js) en
 * KHR_materials_variants (geen ingebouwde ondersteuning).
 */
export const SUPPORTED_GLTF_EXTENSIONS = new Set([
  'KHR_materials_sheen', 'KHR_materials_transmission', 'KHR_materials_volume', 'KHR_materials_ior', 'KHR_materials_specular', 'KHR_materials_clearcoat',
  'KHR_materials_iridescence', 'KHR_materials_emissive_strength', 'KHR_materials_anisotropy', 'KHR_materials_dispersion', 'KHR_materials_unlit',
  'KHR_texture_transform', 'KHR_texture_basisu', 'KHR_mesh_quantization', 'KHR_draco_mesh_compression', 'KHR_lights_punctual', 'EXT_meshopt_compression',
  'EXT_texture_webp', 'EXT_texture_avif', 'EXT_mesh_gpu_instancing', 'EXT_materials_bump',
]);

/**
 * Geeft elk afzonderlijk materiaal van een model een unieke naam, die als materiaalslot dient.
 * Het eerste materiaal met een naam houdt die naam (zo blijven aanpassingen in bestaande projecten
 * werken); een volgend, ander materiaal met dezelfde naam wordt "Naam (2)". Naamloze materialen
 * worden "Materiaal 1", "Materiaal 2", … Deterministisch: dezelfde volgorde bij elke keer laden.
 */
export function assignSlotNames(object: THREE.Object3D): void {
  const named = new Map<THREE.Material, string>();
  const used = new Map<string, number>();
  object.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!m || named.has(m)) continue;
      let name = m.name || `Materiaal ${named.size + 1}`;
      const n = used.get(name) ?? 0;
      used.set(name, n + 1);
      if (n > 0) {
        let k = n + 1;
        while (used.has(`${name} (${k})`)) k += 1;
        name = `${name} (${k})`;
        used.set(name, 1);
      }
      if (!m.userData.originalName) m.userData.originalName = m.name;
      m.name = name;
      named.set(m, name);
    }
  });
}

/** Is een textuur echt geladen (afbeelding met afmetingen), en niet alleen aangemaakt? */
export function textureLoaded(t: THREE.Texture | null | undefined): boolean {
  const img = t?.image as { width?: number; height?: number; naturalWidth?: number; data?: unknown; mipmaps?: unknown[] } | undefined;
  if (!img) return !!(t as THREE.CompressedTexture | undefined)?.mipmaps?.length;
  const w = img.naturalWidth ?? img.width ?? 0;
  return w > 0 || !!img.data;
}

const FEATURE_LABELS: Record<string, string> = {
  KHR_materials_sheen: 'fluweel (sheen)', KHR_materials_transmission: 'glas (transmissie)', KHR_materials_volume: 'volume', KHR_materials_ior: 'brekingsindex',
  KHR_materials_clearcoat: 'lak (clearcoat)', KHR_materials_specular: 'glans (specular)', KHR_materials_emissive_strength: 'lichtgevend', KHR_materials_iridescence: 'parelmoer',
  KHR_materials_anisotropy: 'geborsteld (anisotropie)', KHR_texture_transform: 'textuurtransformatie',
};

const TEXTURE_SLOTS: [string, string, (m: THREE.MeshPhysicalMaterial) => THREE.Texture | null][] = [
  ['baseColorTexture', 'basiskleur', (m) => m.map],
  ['normalTexture', 'normal map', (m) => m.normalMap],
  ['metallicRoughnessTexture', 'ruwheid/metaal', (m) => m.roughnessMap ?? m.metalnessMap],
  ['occlusionTexture', 'ambient occlusion', (m) => m.aoMap],
  ['emissiveTexture', 'lichtgevend', (m) => m.emissiveMap],
];
const EXT_TEXTURES: [string, string, string, (m: THREE.MeshPhysicalMaterial) => THREE.Texture | null][] = [
  ['KHR_materials_sheen', 'sheenColorTexture', 'fluweelkleur', (m) => m.sheenColorMap],
  ['KHR_materials_sheen', 'sheenRoughnessTexture', 'fluweelruwheid', (m) => m.sheenRoughnessMap],
  ['KHR_materials_transmission', 'transmissionTexture', 'transmissie', (m) => m.transmissionMap],
  ['KHR_materials_clearcoat', 'clearcoatTexture', 'lak', (m) => m.clearcoatMap],
  ['KHR_materials_clearcoat', 'clearcoatNormalTexture', 'lak-normal', (m) => m.clearcoatNormalMap],
  ['KHR_materials_clearcoat', 'clearcoatRoughnessTexture', 'lak-ruwheid', (m) => m.clearcoatRoughnessMap],
  ['KHR_materials_volume', 'thicknessTexture', 'dikte (volume)', (m) => m.thicknessMap],
  ['KHR_materials_specular', 'specularTexture', 'glans', (m) => m.specularIntensityMap],
  ['KHR_materials_specular', 'specularColorTexture', 'glanskleur', (m) => m.specularColorMap],
  ['KHR_materials_iridescence', 'iridescenceTexture', 'parelmoer', (m) => m.iridescenceMap],
  ['KHR_materials_anisotropy', 'anisotropyTexture', 'anisotropie', (m) => m.anisotropyMap ?? null],
  ['EXT_materials_bump', 'bumpTexture', 'reliëf (bump map)', (m) => m.bumpMap],
];

export async function loadModelFiles(files: InputFile[]): Promise<LoadedModel> {
  const detected = detectFormat(files);
  if (!detected) throw new Error('Geen GLB-, glTF- of OBJ-bestand gevonden.');
  const { format, main } = detected;

  const urls = new Map<string, string>();
  for (const f of files) urls.set(f.name.toLowerCase(), URL.createObjectURL(f.blob));
  const own = new Set(urls.values());
  const missing = new Set<string>();
  const external = new Set<string>();
  const failed = new Set<string>();
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    const r = resolveModelUrl(url, urls, own);
    if (r.status === 'external') external.add(r.name!);
    if (r.status === 'missing') missing.add(r.name!);
    return r.url;
  });
  manager.onError = (url) => failed.add(url);

  const warnings: string[] = [];
  const json = format === 'glb' || format === 'gltf' ? await peekGltfJson(main) : null;
  const extensionsUsed = Array.isArray(json?.extensionsUsed) ? (json!.extensionsUsed as string[]) : [];
  try {
    let object: THREE.Object3D;
    let parser: { json: Record<string, unknown>; associations: Map<unknown, { materials?: number }> } | null = null;
    let mtlMaps: Map<string, Record<string, string>> | undefined;
    if (format !== 'obj' && format !== 'glb' && format !== 'gltf') {
      object = await loadOtherFormat(format, main, urls.get(main.name.toLowerCase())!, manager, warnings);
      await new Promise<void>((resolve) => {
        let done = false;
        const finish = () => !done && ((done = true), resolve());
        manager.onLoad = finish;
        setTimeout(finish, 3000);
      });
    } else if (format === 'obj') {
      const loader = new OBJLoader(manager);
      const mtl = files.find((f) => ext(f.name) === '.mtl');
      if (mtl) {
        mtlMaps = parseMtlMaps(await mtl.blob.text());
        const materials = await new MTLLoader(manager).loadAsync(urls.get(mtl.name.toLowerCase())!);
        materials.preload();
        loader.setMaterials(materials);
      } else warnings.push('Geen .mtl-bestand meegegeven: het model krijgt standaardmaterialen (grijs).');
      object = await loader.loadAsync(urls.get(main.name.toLowerCase())!);
      // Texturen van een OBJ laden na het model: wachten tot ze binnen zijn (of mislukt).
      await new Promise<void>((resolve) => {
        let done = false;
        const finish = () => !done && ((done = true), resolve());
        manager.onLoad = finish;
        setTimeout(finish, 4000);
      });
    } else {
      const loader = new GLTFLoader(manager);
      loader.setDRACOLoader(dracoLoader());
      loader.setMeshoptDecoder(MeshoptDecoder);
      if (extensionsUsed.includes('KHR_texture_basisu')) {
        const k = ktx2Loader();
        if (k) loader.setKTX2Loader(k);
        else warnings.push('Dit model gebruikt KTX2-texturen; die kunnen in deze browser niet worden omgezet.');
      }
      const gltf = await loader.loadAsync(urls.get(main.name.toLowerCase())!);
      object = gltf.scene;
      parser = gltf.parser as unknown as typeof parser;
    }
    assignSlotNames(object);
    const { materials, loadedCount, failedCount } = reportMaterials(object, parser, mtlMaps);
    const diagnostics = diagnose(object, json, extensionsUsed, loadedCount, failedCount);
    if (external.size) warnings.push(`Het model verwijst naar ${external.size} extern(e) bestand(en); die zijn bewust niet opgehaald: ${[...external].slice(0, 3).join(', ')}${external.size > 3 ? ', …' : ''}`);
    if (missing.size) warnings.push(`Ontbrekende bestanden: ${[...missing].join(', ')}. Voeg ze toe aan de selectie.`);
    if (failedCount) warnings.push(`${failedCount} textuur/texturen konden niet worden geladen. Die onderdelen tonen de oorspronkelijke basiskleur.`);
    if (diagnostics.unsupported.length) warnings.push(`Niet ondersteunde eigenschappen: ${diagnostics.unsupported.join(', ')}.`);
    return { object, format, mainName: main.name, materials, missingFiles: [...missing], externalFiles: [...external], warnings, diagnostics };
  } catch (error) {
    const extra = missing.size ? ` Ontbrekende bestanden: ${[...missing].join(', ')}.` : '';
    throw new Error(`Het model kon niet worden geladen.${extra} ${error instanceof Error ? error.message : ''}`.trim());
  } finally {
    // Tijdelijke adressen vrijgeven; de texturen zijn dan al gedecodeerd (GLTFLoader wacht daarop).
    setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), format === 'glb' || format === 'gltf' ? 0 : 5000);
  }
}

function reportMaterials(object: THREE.Object3D, parser: { json: Record<string, unknown>; associations: Map<unknown, { materials?: number }> } | null, mtlMaps?: Map<string, Record<string, string>>) {
  const seen = new Map<string, MaterialReport>();
  let loadedCount = 0;
  let failedCount = 0;
  const jsonMaterials = (parser?.json.materials as Record<string, unknown>[] | undefined) ?? [];
  object.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mats.forEach((m) => {
      const mat = m as THREE.MeshPhysicalMaterial;
      if (seen.has(mat.name)) return;
      const textures: TextureReport[] = [];
      const features: string[] = [];
      const idx = parser?.associations.get(mat)?.materials;
      const def = idx !== undefined ? jsonMaterials[idx] : undefined;
      if (def) {
        const pbr = (def.pbrMetallicRoughness ?? {}) as Record<string, unknown>;
        for (const [key, label, get] of TEXTURE_SLOTS) {
          const wanted = key === 'baseColorTexture' || key === 'metallicRoughnessTexture' ? pbr[key] : def[key];
          if (!wanted) continue;
          const ok = textureLoaded(get(mat));
          textures.push({ material: mat.name, slot: label, loaded: ok });
          const info = wanted as { extensions?: Record<string, unknown> };
          if (info.extensions?.KHR_texture_transform) features.push(FEATURE_LABELS.KHR_texture_transform);
        }
        const exts = (def.extensions ?? {}) as Record<string, Record<string, unknown>>;
        for (const [name, e] of Object.entries(exts)) {
          if (FEATURE_LABELS[name]) features.push(FEATURE_LABELS[name]);
          for (const [extName, key, label, get] of EXT_TEXTURES) if (extName === name && e[key]) textures.push({ material: mat.name, slot: label, loaded: textureLoaded(get(mat)) });
        }
      } else {
        // OBJ/MTL: alleen wat het materiaal zelf laat zien.
        // OBJ/MTL: wat het .mtl-bestand vraagt (mtlMaps) tegenover wat echt is geladen.
        const want = (mtlMaps?.get(mat.name) ?? {}) as Partial<Record<'map' | 'bump' | 'normal' | 'rough' | 'alpha', string>>;
        const check: ['map' | 'bump' | 'normal' | 'rough' | 'alpha', string, THREE.Texture | null | undefined][] = [
          ['map', 'basiskleur', mat.map],
          ['bump', 'reliëf (bump map)', mat.bumpMap],
          ['normal', 'normal map', mat.normalMap],
          ['rough', 'ruwheid', mat.roughnessMap],
          ['alpha', 'transparantie', mat.alphaMap],
        ];
        for (const [k, label, tex] of check) if (want[k] || tex) textures.push({ material: mat.name, slot: label, loaded: textureLoaded(tex), file: want[k] });
      }
      if (mat.vertexColors) features.push('vertexkleuren');
      if (mat.transparent || mat.opacity < 1) features.push('transparant');
      for (const t of textures) t.loaded ? loadedCount++ : failedCount++;
      seen.set(mat.name, {
        name: mat.name,
        type: mat.type,
        color: mat.color ? `#${mat.color.getHexString()}` : '#cccccc',
        hasTexture: !!mat.map,
        features: [...new Set(features)],
        textures,
      });
    });
  });
  return { materials: [...seen.values()], loadedCount, failedCount };
}

function diagnose(object: THREE.Object3D, json: Record<string, unknown> | null, extensionsUsed: string[], loaded: number, failed: number): ModelDiagnostics {
  let meshes = 0;
  let triangles = 0;
  let vertexColors = false;
  object.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    meshes += 1;
    const g = mesh.geometry;
    triangles += g.index ? g.index.count / 3 : (g.attributes.position?.count ?? 0) / 3;
    if (g.attributes.color) vertexColors = true;
  });
  const compression = [
    ...(extensionsUsed.includes('KHR_draco_mesh_compression') ? ['Draco'] : []),
    ...(extensionsUsed.includes('EXT_meshopt_compression') ? ['Meshopt'] : []),
    ...(extensionsUsed.includes('KHR_texture_basisu') ? ['KTX2/Basis'] : []),
    ...(extensionsUsed.includes('EXT_texture_webp') ? ['WebP'] : []),
  ];
  return {
    meshes,
    triangles: Math.round(triangles),
    vertexColors,
    images: Array.isArray(json?.images) ? (json!.images as unknown[]).length : 0,
    texturesLoaded: loaded,
    texturesFailed: failed,
    extensionsUsed,
    unsupported: extensionsUsed.filter((e) => !SUPPORTED_GLTF_EXTENSIONS.has(e)),
    compression,
  };
}

export function listMaterials(object: THREE.Object3D): { name: string; color: string; hasTexture: boolean }[] {
  assignSlotNames(object);
  const seen = new Map<string, { name: string; color: string; hasTexture: boolean }>();
  object.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mats.forEach((m, i) => {
      const mat = m as THREE.MeshStandardMaterial;
      const name = mat.name || `Materiaal ${seen.size + i + 1}`;
      if (!mat.name) mat.name = name;
      if (!seen.has(name)) seen.set(name, { name, color: mat.color ? `#${mat.color.getHexString()}` : '#cccccc', hasTexture: !!mat.map });
    });
  });
  return [...seen.values()];
}

/** Ruwe afmetingen van het model (in modeleenheden), na een eventuele oriëntatie. */
export function rawSize(object: THREE.Object3D, rotation: [number, number, number] = [0, 0, 0]): THREE.Vector3 {
  const probe = new THREE.Group();
  const inner = object.clone(true);
  inner.rotation.set(...rotation);
  probe.add(inner);
  probe.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(probe).getSize(new THREE.Vector3());
}

export type ModelUnit = 'm' | 'cm' | 'mm' | 'inch';
export const MODEL_UNIT_FACTOR: Record<ModelUnit, number> = { m: 1, cm: 0.01, mm: 0.001, inch: 0.0254 };

/**
 * Voorstel voor de eenheid van het model. glTF is volgens de specificatie in meters;
 * bij OBJ is de eenheid niet vastgelegd en raden we op basis van de grootte.
 */
export function guessUnit(format: ModelFormat, size: THREE.Vector3): { unit: ModelUnit; reason: string } {
  const max = Math.max(size.x, size.y, size.z);
  if (format === 'usdz' || format === '3mf') {
    // USD(Z) en 3MF leggen de eenheid zelf vast; three.js leest ze in meters (USD) of millimeters (3MF).
    if (format === '3mf') return { unit: 'mm', reason: '3MF-bestanden zijn standaard in millimeters.' };
  }
  if (format === 'glb' || format === 'gltf' || format === 'usdz') {
    if (max > 50) return { unit: 'cm', reason: `glTF is in meters, maar het model is ${max.toFixed(0)} eenheden groot; waarschijnlijk centimeters.` };
    return { unit: 'm', reason: 'glTF-modellen zijn volgens de standaard in meters.' };
  }
  if (max > 400) return { unit: 'mm', reason: `Het model is ${max.toFixed(0)} eenheden groot; waarschijnlijk millimeters.` };
  if (max > 10) return { unit: 'cm', reason: `Het model is ${max.toFixed(0)} eenheden groot; waarschijnlijk centimeters.` };
  return { unit: 'm', reason: `Het model is ${max.toFixed(2)} eenheden groot; waarschijnlijk meters.` };
}

/**
 * Zet een modelsjabloon op ware grootte volgens de opgeslagen transformatie.
 * Geeft een groep terug waarvan de onderkant op y = 0 ligt en het midden op x = z = 0.
 */
export function prepareModel(template: THREE.Object3D, transform: ModelTransform): THREE.Group {
  const outer = new THREE.Group();
  const scaled = new THREE.Group();
  const inner = template.clone(true);
  inner.rotation.set(...transform.rotation);
  scaled.add(inner);
  scaled.scale.set(...transform.scale);
  outer.add(scaled);
  if (transform.alignToFloor) {
    outer.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(outer);
    const center = box.getCenter(new THREE.Vector3());
    scaled.position.set(-center.x, -box.min.y, -center.z);
  }
  return outer;
}

/** Afmetingen na transformatie, in meters. */
export function preparedSize(template: THREE.Object3D, transform: ModelTransform): { width: number; depth: number; height: number } {
  const g = prepareModel(template, transform);
  g.updateMatrixWorld(true);
  const s = new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3());
  return { width: s.x, depth: s.z, height: s.y };
}

/** Uniforme schaal zodat één maat exact de doelmaat wordt (proportioneel, zonder vervorming). */
export function uniformScaleFor(template: THREE.Object3D, rotation: [number, number, number], axis: 'width' | 'depth' | 'height', target: number): number {
  const s = rawSize(template, rotation);
  const v = axis === 'width' ? s.x : axis === 'depth' ? s.z : s.y;
  return v > 0 ? target / v : 1;
}

/** Welke texturen een .mtl-bestand per materiaal vraagt (map_Kd, bump/map_Bump, norm, map_Pr, map_d). */
export function parseMtlMaps(text: string): Map<string, Record<string, string>> {
  const out = new Map<string, Record<string, string>>();
  let cur: Record<string, string> | null = null;
  const keys: Record<string, string> = { map_kd: 'map', bump: 'bump', map_bump: 'bump', norm: 'normal', map_kn: 'normal', map_pr: 'rough', map_d: 'alpha' };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [k, ...rest] = line.split(/\s+/);
    if (k.toLowerCase() === 'newmtl') {
      cur = {};
      out.set(rest.join(' '), cur);
      continue;
    }
    const key = keys[k.toLowerCase()];
    if (cur && key) {
      // Opties zoals "-bm 0.5" overslaan; de bestandsnaam is het laatste deel.
      const file = rest.filter((x, i) => !x.startsWith('-') && !(i > 0 && rest[i - 1].startsWith('-'))).pop();
      if (file) cur[key] = file;
    }
  }
  return out;
}


/** Fase 8: overige formaten met de officiële three.js-loaders. Materialen blijven behouden waar het formaat ze heeft. */
async function loadOtherFormat(format: ModelFormat, main: InputFile, url: string, manager: THREE.LoadingManager, warnings: string[]): Promise<THREE.Object3D> {
  const solid = (geometry: THREE.BufferGeometry, name: string) => {
    if (!geometry.attributes.normal) geometry.computeVertexNormals();
    const hasColor = !!geometry.attributes.color;
    const mat = new THREE.MeshStandardMaterial({ name, color: hasColor ? 0xffffff : 0xcccccc, vertexColors: hasColor, roughness: 0.7 });
    const g = new THREE.Group();
    g.add(new THREE.Mesh(geometry, mat));
    return g;
  };
  switch (format) {
    case 'fbx': {
      const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
      return new FBXLoader(manager).loadAsync(url);
    }
    case 'dae': {
      const { ColladaLoader } = await import('three/examples/jsm/loaders/ColladaLoader.js');
      const r = await new ColladaLoader(manager).loadAsync(url);
      if (!r?.scene) throw new Error('Het Collada-bestand bevat geen scène.');
      return r.scene;
    }
    case 'usdz': {
      const { USDZLoader } = await import('three/examples/jsm/loaders/USDZLoader.js');
      const group = new USDZLoader(manager).parse(await main.blob.arrayBuffer());
      warnings.push('USDZ wordt gelezen met de three.js-loader; complexe USD-materialen kunnen vereenvoudigd worden weergegeven.');
      return group;
    }
    case '3mf': {
      const { ThreeMFLoader } = await import('three/examples/jsm/loaders/3MFLoader.js');
      return new ThreeMFLoader(manager).parse(await main.blob.arrayBuffer());
    }
    case 'stl': {
      const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js');
      warnings.push('STL bevat alleen vorm, geen materialen of kleuren. Geef het onderdeel daarna een materiaal.');
      return solid(new STLLoader(manager).parse(await main.blob.arrayBuffer()), 'Materiaal 1');
    }
    case 'ply': {
      const { PLYLoader } = await import('three/examples/jsm/loaders/PLYLoader.js');
      return solid(new PLYLoader(manager).parse(await main.blob.arrayBuffer()), 'Materiaal 1');
    }
    default:
      throw new Error(`Het formaat ${format} wordt niet ondersteund.`);
  }
}
