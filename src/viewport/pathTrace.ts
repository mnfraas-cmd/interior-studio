import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { DenoiseMaterial, GradientEquirectTexture, PhysicalCamera, WebGLPathTracer } from 'three-gpu-pathtracer';
import { GenerateMeshBVHWorker } from 'three-mesh-bvh/src/workers/GenerateMeshBVHWorker.js';
import { FRAGMENT_PARS, type SurfaceUniforms } from './surfaceShader';

/**
 * Fysiek nauwkeurige render met path tracing in de browser (fase 8.3A), op basis van
 * three-gpu-pathtracer (MIT). Indirect licht (GI), zachte schaduwen van hemel en lampen,
 * reflecties, glas (transmissie/breking), fluweel (sheen) en scherptediepte worden fysiek
 * berekend in plaats van benaderd.
 *
 * Wat de path tracer niet kan: onze eigen patroonshader (planken, tegels, behangbanen) draaien.
 * Daarom worden die oppervlakken vooraf met dezelfde shadercode naar een textuur "gebakken"
 * in UV-ruimte, zodat legpatroon, voegen, variatie en behangaansluiting exact gelijk blijven.
 * Reliëfkaarten van gebakken patroonoppervlakken worden niet meegenomen (wel kleur, glans en
 * eigenschappen); dat staat in de rendernotities.
 *
 * Alles loopt in kleine stukjes per frame (tegels), zodat de Mac bruikbaar blijft en de
 * gebruiker kan annuleren.
 */

export interface PathTraceOptions {
  width: number;
  height: number;
  samples: number;
  bounces: number;
  /** Maximale textuurmaat in de path tracer (alle texturen worden naar deze maat geschaald). */
  textureSize: number;
  dof: { enabled: boolean; focusDistance: number; fStop: number };
  denoise: boolean;
  /** Hemel: eigen HDRI (equirectangular, lineair) of een eenvoudige hemelgradiënt. */
  hdri: THREE.Texture | null;
  environmentIntensity: number;
}

export interface PathTraceResult {
  target: THREE.WebGLRenderTarget;
  notes: string[];
  samples: number;
  dispose: () => void;
}

const BAKE_VERT = /* glsl */ `
uniform vec4 uBakeRect;
varying vec2 vPhysUv;
varying vec3 vBoxPos;
varying vec3 vBoxNormal;
void main() {
  vPhysUv = uv;
  vBoxPos = position;
  vBoxNormal = normal;
  vec2 t = (uv - uBakeRect.xy) / uBakeRect.zw;
  gl_Position = vec4(t * 2.0 - 1.0, 0.0, 1.0);
}`;

const BAKE_FRAG = /* glsl */ `
${FRAGMENT_PARS}
uniform vec3 uDiffuse;
uniform sampler2D map;
uniform int uHasMap;
void main() {
  isPattern();
  vec3 base = uDiffuse;
  if (uColorCount > 0) base = uColors[min(patVariant, uColorCount - 1)];
  vec4 c = vec4(base, 1.0);
  if (uHasMap == 1) c *= mix(vec4(1.0), isSampleBase(map), patMask);
  c.rgb *= patShade;
  c.rgb = mix(c.rgb, uJointColor, patJoint);
  gl_FragColor = vec4(c.rgb, 1.0);
  #include <colorspace_fragment>
}`;

// Lege pixels (buiten de UV-eilanden) vullen met buren, tegen donkere naden bij filtering.
const DILATE_FRAG = /* glsl */ `
uniform sampler2D tMap;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(tMap, vUv);
  if (c.a > 0.5) { gl_FragColor = c; return; }
  vec4 s = vec4(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec4 n = texture2D(tMap, vUv + vec2(float(x), float(y)) * uTexel);
    if (n.a > 0.5) s += vec4(n.rgb, 1.0);
  }
  gl_FragColor = s.a > 0.0 ? vec4(s.rgb / s.a, 1.0) : vec4(0.0);
}`;
const QUAD_VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/** UV-bereik van de driehoeken die materiaalindex `index` gebruiken. */
function uvRange(geo: THREE.BufferGeometry, index: number | null): THREE.Box2 | null {
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute | undefined;
  if (!uv) return null;
  const box = new THREE.Box2();
  const idx = geo.getIndex();
  const visit = (start: number, count: number) => {
    for (let i = start; i < start + count; i += 1) {
      const v = idx ? idx.getX(i) : i;
      box.expandByPoint(new THREE.Vector2(uv.getX(v), uv.getY(v)));
    }
  };
  const total = idx ? idx.count : uv.count;
  if (index === null || !geo.groups.length) visit(0, total);
  else for (const g of geo.groups) if ((g.materialIndex ?? 0) === index) visit(g.start, Math.min(g.count, total - g.start));
  return box.isEmpty() ? null : box;
}

function physicalCopy(src: THREE.MeshStandardMaterial): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial();
  m.color.copy(src.color);
  m.roughness = src.roughness;
  m.metalness = src.metalness;
  m.opacity = src.opacity;
  m.transparent = src.transparent;
  m.side = src.side;
  m.emissive.copy(src.emissive);
  m.emissiveIntensity = src.emissiveIntensity;
  m.alphaMap = src.alphaMap;
  if ((src as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) {
    const p = src as THREE.MeshPhysicalMaterial;
    m.transmission = p.transmission;
    m.thickness = p.thickness;
    m.ior = p.ior;
    m.sheen = p.sheen;
    m.sheenRoughness = p.sheenRoughness;
    m.sheenColor.copy(p.sheenColor);
    m.clearcoat = p.clearcoat;
    m.clearcoatRoughness = p.clearcoatRoughness;
  }
  return m;
}

/**
 * Bakt de patroonshader van één materiaal naar een textuur (kleur, voegen, variatie) in de
 * UV-ruimte van het oppervlak. Geeft een standaardmateriaal terug dat de path tracer begrijpt.
 */
function bakeSurface(gl: THREE.WebGLRenderer, mesh: THREE.Mesh, src: THREE.MeshStandardMaterial, index: number | null, maxSize: number, targets: THREE.WebGLRenderTarget[]): THREE.MeshPhysicalMaterial | null {
  const u = src.userData.surfaceUniforms as SurfaceUniforms | undefined;
  if (!u) return null;
  const range = uvRange(mesh.geometry, index);
  const out = physicalCopy(src);
  // Box-projectie (maatwerkmeubels) laat zich niet eenduidig in UV-ruimte bakken: alleen kleur en textuur.
  if (!range || (u.uBox.value as number) === 1) {
    out.map = src.map;
    return out;
  }
  const span = new THREE.Vector2().subVectors(range.max, range.min);
  span.x = Math.max(span.x, 1e-3);
  span.y = Math.max(span.y, 1e-3);
  const pxPerM = 320;
  const w = THREE.MathUtils.clamp(Math.ceil(span.x * pxPerM), 16, maxSize);
  const h = THREE.MathUtils.clamp(Math.ceil(span.y * pxPerM), 16, maxSize);
  const a = new THREE.WebGLRenderTarget(w, h, { type: THREE.UnsignedByteType, depthBuffer: false, colorSpace: THREE.SRGBColorSpace });
  const b = new THREE.WebGLRenderTarget(w, h, { type: THREE.UnsignedByteType, depthBuffer: false, colorSpace: THREE.SRGBColorSpace });
  targets.push(a, b);
  const bakeMat = new THREE.ShaderMaterial({
    uniforms: { ...u, uBakeRect: { value: new THREE.Vector4(range.min.x, range.min.y, span.x, span.y) }, uDiffuse: { value: src.color.clone() }, map: { value: src.map }, uHasMap: { value: src.map ? 1 : 0 } },
    vertexShader: BAKE_VERT,
    fragmentShader: BAKE_FRAG,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
  });
  const hidden = new THREE.MeshBasicMaterial({ visible: false });
  const mats = Array.isArray(mesh.material) ? mesh.material.map((_, i) => (i === index ? bakeMat : hidden)) : bakeMat;
  const tmp = new THREE.Mesh(mesh.geometry, mats);
  tmp.frustumCulled = false;
  const sc = new THREE.Scene();
  sc.add(tmp);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  gl.setRenderTarget(a);
  gl.setClearColor(0x000000, 0);
  gl.clear(true, false, false);
  gl.render(sc, cam);
  // Twee keer uitbreiden (dilatatie) tegen naden.
  const dil = new THREE.ShaderMaterial({ uniforms: { tMap: { value: null }, uTexel: { value: new THREE.Vector2(1 / w, 1 / h) } }, vertexShader: QUAD_VERT, fragmentShader: DILATE_FRAG, depthTest: false, depthWrite: false });
  const quad = new FullScreenQuad(dil);
  let read = a;
  let write = b;
  for (let i = 0; i < 4; i += 1) {
    dil.uniforms.tMap.value = read.texture;
    gl.setRenderTarget(write);
    quad.render(gl);
    [read, write] = [write, read];
  }
  quad.dispose();
  dil.dispose();
  bakeMat.dispose();
  hidden.dispose();
  const tex = read.texture;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(1 / span.x, 1 / span.y);
  tex.offset.set(-range.min.x / span.x, -range.min.y / span.y);
  tex.matrixAutoUpdate = true;
  tex.updateMatrix();
  out.map = tex;
  out.color.set('#ffffff');
  return out;
}

/** Kan deze browser path tracen? (WebGL2 met float-rendertargets.) */
export function pathTraceSupport(gl: THREE.WebGLRenderer): { ok: boolean; reason?: string } {
  const ctx = gl.getContext();
  if (!(ctx instanceof WebGL2RenderingContext)) return { ok: false, reason: 'Deze browser ondersteunt geen WebGL 2.' };
  if (!ctx.getExtension('EXT_color_buffer_float')) return { ok: false, reason: 'Deze grafische kaart kan niet naar float-texturen renderen.' };
  return { ok: true };
}

export async function pathTrace(
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  viewCam: THREE.PerspectiveCamera,
  o: PathTraceOptions,
  onProgress: (done: number, total: number, message?: string) => void,
  cancelled: () => boolean,
): Promise<PathTraceResult | null> {
  const notes: string[] = [];
  const restore: (() => void)[] = [];
  const targets: THREE.WebGLRenderTarget[] = [];
  const created: THREE.Material[] = [];
  let tracer: WebGLPathTracer | null = null;
  const result = new THREE.WebGLRenderTarget(o.width, o.height, { type: THREE.HalfFloatType, depthBuffer: false });
  try {
    onProgress(0, o.samples, 'Patronen bakken…');
    await nextFrame();
    let baked = 0;
    let boxed = 0;
    const meshes: THREE.Mesh[] = [];
    scene.traverseVisible((obj) => {
      if ((obj as THREE.Mesh).isMesh) meshes.push(obj as THREE.Mesh);
    });
    for (const mesh of meshes) {
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const isStd = (m: THREE.Material) => (m as THREE.MeshStandardMaterial).isMeshStandardMaterial;
      // Hulpmiddelen (labels, markeringen, rasters) zijn geen standaardmaterialen: niet meerenderen.
      if (!list.some(isStd)) {
        mesh.visible = false;
        restore.push(() => (mesh.visible = true));
        continue;
      }
      if (!list.some((m) => m.userData.surfaceUniforms)) continue;
      const original = mesh.material;
      const next = list.map((m, i) => {
        if (!m.userData.surfaceUniforms) return m;
        const r = bakeSurface(gl, mesh, m as THREE.MeshStandardMaterial, Array.isArray(original) ? i : null, Math.min(o.textureSize * 2, 4096), targets);
        if (!r) return m;
        created.push(r);
        if (r.map && r.map !== (m as THREE.MeshStandardMaterial).map) baked += 1;
        else boxed += 1;
        return r;
      });
      mesh.material = Array.isArray(original) ? next : next[0];
      restore.push(() => (mesh.material = original));
    }
    if (baked) notes.push(`${baked} oppervlak(ken) met patroon naar textuur gebakken (kleur, voegen en variatie exact; reliëf van patronen niet).`);
    if (boxed) notes.push(`${boxed} maatwerkoppervlak(ken) met box-projectie: textuur benaderd.`);

    // Hemel: eigen HDRI of een neutrale hemelgradiënt.
    const prevEnv = scene.environment;
    const prevBg = scene.background;
    const prevEnvI = scene.environmentIntensity;
    let sky: GradientEquirectTexture | null = null;
    if (o.hdri) {
      scene.environment = o.hdri;
      scene.background = o.hdri;
      notes.push('Verlichting van buiten: eigen HDRI.');
    } else {
      sky = new GradientEquirectTexture(256);
      sky.topColor.set('#bcd4f0');
      sky.bottomColor.set('#8a8378');
      sky.exponent = 1.5;
      sky.update();
      scene.environment = sky;
      scene.background = sky;
    }
    scene.environmentIntensity = o.environmentIntensity;
    restore.push(() => {
      scene.environment = prevEnv;
      scene.background = prevBg;
      scene.environmentIntensity = prevEnvI;
      sky?.dispose();
    });

    // Camera: met scherptediepte een fysieke camera.
    let cam: THREE.PerspectiveCamera = viewCam;
    if (o.dof.enabled) {
      const pc = new PhysicalCamera(viewCam.fov, o.width / o.height, viewCam.near, viewCam.far);
      pc.position.copy(viewCam.position);
      pc.quaternion.copy(viewCam.quaternion);
      pc.focusDistance = o.dof.focusDistance;
      pc.fStop = o.dof.fStop;
      pc.apertureBlades = 6;
      if (viewCam.view?.enabled) pc.setViewOffset(viewCam.view.fullWidth, viewCam.view.fullHeight, viewCam.view.offsetX, viewCam.view.offsetY, viewCam.view.width, viewCam.view.height);
      pc.updateProjectionMatrix();
      cam = pc;
    } else {
      cam = viewCam.clone();
      cam.aspect = o.width / o.height;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();

    onProgress(0, o.samples, 'Scène voorbereiden (BVH)…');
    await nextFrame();
    tracer = new WebGLPathTracer(gl);
    tracer.renderToCanvas = false;
    tracer.synchronizeRenderSize = false;
    tracer.rasterizeScene = false;
    tracer.renderDelay = 0;
    tracer.minSamples = 0;
    tracer.fadeDuration = 0;
    tracer.bounces = o.bounces;
    tracer.transmissiveBounces = Math.max(4, o.bounces);
    tracer.filterGlossyFactor = 0.5;
    tracer.textureSize.set(o.textureSize, o.textureSize);
    tracer.tiles.set(2, 2);
    (tracer as unknown as { _pathTracer: { setSize: (w: number, h: number) => void } })._pathTracer.setSize(o.width, o.height);
    // BVH in een webworker: de interface blijft reageren tijdens het voorbereiden.
    let worker: { dispose: () => void } | null = null;
    try {
      const w = new GenerateMeshBVHWorker();
      worker = w;
      tracer.setBVHWorker(w as never);
      await tracer.setSceneAsync(scene, cam);
    } catch {
      tracer.setScene(scene, cam);
    } finally {
      worker?.dispose();
    }
    if (cancelled()) {
      result.dispose();
      return null;
    }

    // Per frame één tegel; vier tegels = één sample over het hele beeld.
    let last = -1;
    while (tracer.samples < o.samples) {
      if (cancelled()) {
        result.dispose();
        return null;
      }
      tracer.renderSample();
      const s = Math.floor(tracer.samples);
      if (s !== last) {
        onProgress(s, o.samples, `Path tracing: sample ${s} van ${o.samples}`);
        last = s;
      }
      await nextFrame();
    }

    // Ruisonderdrukking (randbewarend) of rechtstreeks kopiëren.
    const src = tracer.target.texture;
    if (o.denoise) {
      const dm = new DenoiseMaterial({ map: src, blending: THREE.NoBlending });
      dm.uniforms.sigma.value = 5;
      dm.uniforms.threshold.value = 0.12;
      dm.uniforms.kSigma.value = 1;
      const quad = new FullScreenQuad(dm);
      const tm = gl.toneMapping;
      gl.toneMapping = THREE.NoToneMapping;
      gl.setRenderTarget(result);
      quad.render(gl);
      gl.toneMapping = tm;
      quad.dispose();
      dm.dispose();
      notes.push('Ruisonderdrukking toegepast (randbewarende filter).');
    } else {
      const copy = new THREE.ShaderMaterial({ uniforms: { tMap: { value: src } }, vertexShader: QUAD_VERT, fragmentShader: 'uniform sampler2D tMap; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(tMap, vUv).rgb, 1.0); }', depthTest: false, depthWrite: false });
      const quad = new FullScreenQuad(copy);
      gl.setRenderTarget(result);
      quad.render(gl);
      quad.dispose();
      copy.dispose();
    }
    const samples = Math.floor(tracer.samples);
    return {
      target: result,
      notes,
      samples,
      dispose: () => result.dispose(),
    };
  } finally {
    // WebGLPathTracer.dispose() verwijst in versie 0.0.23 naar een niet-bestaand veld; daarom zelf opruimen.
    if (tracer) {
      const t = tracer as unknown as { _quad?: FullScreenQuad; _pathTracer?: { dispose: () => void }; _lowResPathTracer?: { dispose: () => void } };
      try {
        t._quad?.dispose();
        (t._quad?.material as THREE.Material | undefined)?.dispose();
        t._pathTracer?.dispose();
        t._lowResPathTracer?.dispose();
      } catch {
        /* opruimen is best effort */
      }
    }
    for (const r of restore.reverse()) r();
    for (const m of created) m.dispose();
    for (const t of targets) t.dispose();
    gl.setRenderTarget(null);
  }
}
