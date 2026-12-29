import { useEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { kelvinToRgb } from '../core/lightColor';
import { useProjectStore } from '../store/projectStore';
import { useRenderStore, type RenderJob } from '../store/renderStore';
import { useVisualStore } from '../store/visualStore';
import { createAoComposer } from './PostEffects';
import { applySavedCamera } from './NavigationModes';
import { fovToFocal } from '../model/lighting';
import { pathTrace, pathTraceSupport } from './pathTrace';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';

/**
 * Renderen naar een afbeelding (fase 6C).
 *
 * Progressieve accumulatie: de scène wordt N keer gerenderd met steeds een iets andere
 * subpixelpositie (anti-aliasing), een iets andere zonrichting binnen de zonneschijf (zachte
 * schaduwranden) en, met scherptediepte, een andere positie op de lensopening. Het gemiddelde
 * geeft een rustig, scherp beeld. Daarna: belichting, witbalans, contrast, toonweergave,
 * verscherping en optionele gloed. Dit blijft rasterweergave (geen padtracering): indirect licht
 * en reflecties zijn benaderingen.
 */

const ACCUM_FRAG = /* glsl */ `
uniform sampler2D tSample;
uniform float uWeight;
varying vec2 vUv;
void main() { gl_FragColor = vec4(texture2D(tSample, vUv).rgb * uWeight, uWeight); }`;

const POST_FRAG = /* glsl */ `
uniform sampler2D tAccum;
uniform vec2 uTexel;
uniform float uExposure;
uniform vec3 uWb;
uniform float uContrast;
uniform int uTone;
uniform float uSharp;
uniform float uBloom;
varying vec2 vUv;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 neutral(vec3 color) {
  const float startCompression = 0.8 - 0.04;
  const float desaturation = 0.15;
  float x = min(color.r, min(color.g, color.b));
  float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  color -= offset;
  float peak = max(color.r, max(color.g, color.b));
  if (peak < startCompression) return color;
  float d = 1.0 - startCompression;
  float newPeak = 1.0 - d * d / (peak + d - startCompression);
  color *= newPeak / peak;
  float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
  return mix(color, vec3(newPeak), g);
}
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
vec3 at(vec2 o) { return texture2D(tAccum, vUv + o * uTexel).rgb; }
void main() {
  vec3 c = at(vec2(0.0));
  // Verscherpen (unsharp mask) op de lineaire waarden.
  vec3 blur = (at(vec2(1.0, 0.0)) + at(vec2(-1.0, 0.0)) + at(vec2(0.0, 1.0)) + at(vec2(0.0, -1.0))) * 0.25;
  c = max(c + uSharp * (c - blur), 0.0);
  // Gloed rond felle lichtbronnen: grove mipniveaus, alleen wat boven 1 uitkomt.
  if (uBloom > 0.0) {
    vec3 b = vec3(0.0);
    for (int i = 3; i <= 6; i++) b += max(textureLod(tAccum, vUv, float(i)).rgb - 1.0, 0.0);
    c += b * uBloom * 0.25;
  }
  c *= uExposure * uWb;
  if (uTone == 0) c = aces(c * 0.6);
  else if (uTone == 1) c = neutral(c);
  else c = clamp(c, 0.0, 1.0);
  // Contrast rond middengrijs (in perceptuele ruimte).
  vec3 s = srgb(clamp(c, 0.0, 1.0));
  s = clamp((s - 0.5) * (1.0 + uContrast) + 0.5, 0.0, 1.0);
  gl_FragColor = vec4(s, 1.0);
}`;

const VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

function halton(i: number, b: number): number {
  let f = 1;
  let r = 0;
  while (i > 0) {
    f /= b;
    r += f * (i % b);
    i = Math.floor(i / b);
  }
  return r;
}

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

export function RenderEngine() {
  const job = useRenderStore((s) => s.job);
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);
  const running = useRef(false);
  useEffect(() => {
    engineCtx = { gl, scene, camera, invalidate };
  }, [gl, scene, camera, invalidate]);

  useEffect(() => {
    if (!job || running.current) return;
    running.current = true;
    void runRender(job, gl, scene, camera, invalidate).finally(() => {
      running.current = false;
      invalidate();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job]);
  return null;
}

type Ctx = { gl: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.Camera; invalidate: () => void };
let engineCtx: Ctx | null = null;
let queue: Promise<unknown> = Promise.resolve();

/**
 * Een beeld maken zonder het renderpaneel (vergelijkingsmodus, presentatie): zelfde
 * renderpijplijn, resultaat als canvas. Opdrachten worden na elkaar uitgevoerd.
 */
export function captureImage(job: RenderJob): Promise<HTMLCanvasElement | null> {
  const run = queue.then(async () => {
    if (!engineCtx) return null;
    let out: HTMLCanvasElement | null = null;
    await runRender(job, engineCtx.gl, engineCtx.scene, engineCtx.camera, engineCtx.invalidate, (c) => (out = c));
    return out;
  });
  queue = run.catch(() => null);
  return run;
}

async function runRender(job: RenderJob, gl: THREE.WebGLRenderer, scene: THREE.Scene, viewCamera: THREE.Camera, invalidate: () => void, capture?: (canvas: HTMLCanvasElement) => void) {
  const store = useRenderStore.getState();
  const visual = useVisualStore.getState();
  const previousQuality = visual.quality;
  const t0 = performance.now();
  const ctxGl = gl.getContext();
  const max = Math.min(gl.capabilities.maxTextureSize, ctxGl.getParameter(ctxGl.MAX_RENDERBUFFER_SIZE) as number);
  const W = Math.min(job.width, max);
  const H = Math.min(job.height, max);
  const targets: THREE.WebGLRenderTarget[] = [];
  let composer: ReturnType<typeof createAoComposer> | null = null;
  let sun: THREE.DirectionalLight | null = null;
  let sunBase: THREE.Vector3 | null = null;
  const previousToneMapping = gl.toneMapping;
  const previousAutoClear = gl.autoClear;
  let restoreDepthBg: (() => void) | null = null;
  try {
    // Realistische verlichting aanzetten en even laten opbouwen (texturen, schaduwkaarten).
    useVisualStore.getState().setQuality(job.quality === 'design' ? 'design' : job.quality === 'realistic' ? 'realistic' : 'render');
    for (let i = 0; i < 4; i += 1) {
      invalidate();
      await nextFrame();
    }
    // Camera voor het beeld.
    const cam = new THREE.PerspectiveCamera(45, W / H, 0.03, 500);
    const saved = job.cameraId ? useProjectStore.getState().project.cameras.find((c) => c.id === job.cameraId) : null;
    if (job.pose) applySavedCamera(cam, { id: 'pose', name: '', floorId: '', position: job.pose.position, yaw: job.pose.yaw, pitch: job.pose.pitch, focalLength: fovToFocal(job.pose.fov), aspect: 'viewport', verticalCorrection: !!job.pose.verticalCorrection }, W / H, W / H, W, H);
    else if (saved) applySavedCamera(cam, saved, W / H, W / H, W, H);
    else if (viewCamera instanceof THREE.PerspectiveCamera) {
      cam.fov = viewCamera.fov;
      cam.position.copy(viewCamera.position);
      cam.quaternion.copy(viewCamera.quaternion);
      cam.updateProjectionMatrix();
    } else throw new Error('Renderen kan alleen vanuit de 3D-weergave of een opgeslagen camera.');
    cam.updateMatrixWorld();
    const baseOffset = cam.view ? { ...cam.view } : null;
    const basePos = cam.position.clone();
    const baseQuat = cam.quaternion.clone();
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(baseQuat);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(baseQuat);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(baseQuat);

    scene.traverse((o) => {
      if ((o as THREE.DirectionalLight).isDirectionalLight && (o as THREE.DirectionalLight).castShadow && !sun) sun = o as THREE.DirectionalLight;
    });
    if (sun) sunBase = (sun as THREE.DirectionalLight).position.clone();

    const opts = { type: THREE.HalfFloatType, depthBuffer: true, samples: 0 } as const;
    const sampleTarget = new THREE.WebGLRenderTarget(W, H, { ...opts });
    const accum = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    const out = new THREE.WebGLRenderTarget(W, H, { type: THREE.UnsignedByteType, depthBuffer: false });
    targets.push(sampleTarget, accum, out);
    if (job.ao) {
      composer = createAoComposer(gl, scene, cam, W, H, sampleTarget);
      composer.composer.renderToScreen = false;
    }

    const accumMat = new THREE.ShaderMaterial({ uniforms: { tSample: { value: null }, uWeight: { value: 1 } }, vertexShader: VERT, fragmentShader: ACCUM_FRAG, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthTest: false, depthWrite: false, transparent: true });
    const accumQuad = new FullScreenQuad(accumMat);
    gl.setRenderTarget(accum);
    gl.setClearColor(0x000000, 0);
    gl.clear(true, false, false);

    gl.toneMapping = THREE.NoToneMapping;
    gl.autoClear = true;
    let depthMat: THREE.ShaderMaterial | null = null;
    
    if (job.pass === 'depth') {
      // Lineaire diepte tot 12 m: dichtbij wit, ver zwart. Geen schaduw- of lichtberekening.
      depthMat = new THREE.ShaderMaterial({
        vertexShader: 'varying float vZ; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vZ = -mv.z; gl_Position = projectionMatrix * mv; }',
        fragmentShader: 'varying float vZ; void main(){ float d = 1.0 - clamp(vZ / 12.0, 0.0, 1.0); gl_FragColor = vec4(vec3(d * d), 1.0); }',
        side: THREE.DoubleSide,
      });
      scene.overrideMaterial = depthMat;
      const bg = scene.background;
      scene.background = new THREE.Color(0x000000);
      restoreDepthBg = () => (scene.background = bg);
    }
    const N = job.pass === 'depth' ? 1 : Math.max(1, job.samples);
    let traceNotes: string[] | undefined;
    let traceSamples = N;
    if (job.engine === 'pathtrace') {
      const support = pathTraceSupport(gl);
      if (!support.ok) throw new Error(`path tracing is niet mogelijk: ${support.reason}`);
      let hdri: THREE.Texture | null = null;
      if (job.hdri) {
        hdri = await new RGBELoader().loadAsync(job.hdri.url);
        hdri.mapping = THREE.EquirectangularReflectionMapping;
      }
      cam.clearViewOffset();
      if (baseOffset) cam.setViewOffset(W, H, 0, baseOffset.offsetY, W, H);
      cam.updateProjectionMatrix();
      const traced = await pathTrace(
        gl,
        scene,
        cam,
        { width: W, height: H, samples: N, bounces: job.bounces ?? 5, textureSize: W * H > 2_500_000 ? 2048 : 1024, dof: job.dof, denoise: job.denoise ?? true, hdri, environmentIntensity: job.environmentIntensity ?? 1 },
        (d, t, msg) => {
          if (!capture) useRenderStore.getState().setProgress(d, t, msg);
        },
        () => !capture && useRenderStore.getState().cancelRequested,
      );
      hdri?.dispose();
      if (!traced) {
        useRenderStore.getState().cancelled();
        return;
      }
      targets.push(traced.target);
      traceNotes = traced.notes;
      traceSamples = traced.samples;
      accumMat.uniforms.tSample.value = traced.target.texture;
      accumMat.uniforms.uWeight.value = 1;
      gl.autoClear = false;
      gl.setRenderTarget(accum);
      accumQuad.render(gl);
      gl.autoClear = true;
    }
    const focus = forward.clone().multiplyScalar(job.dof.focusDistance).add(basePos);
    const aperture = job.dof.enabled ? (0.035 / Math.max(1, job.dof.fStop)) * 0.5 : 0; // straal in meters (35 mm-lens)
    for (let i = 0; i < (job.engine === 'pathtrace' ? 0 : N); i += 1) {
      if (!capture && useRenderStore.getState().cancelRequested) {
        useRenderStore.getState().cancelled();
        return;
      }
      // Subpixel-jitter (Halton 2,3) binnen één pixel.
      const jx = halton(i + 1, 2) - 0.5;
      const jy = halton(i + 1, 3) - 0.5;
      cam.setViewOffset(W, H, jx, (baseOffset?.offsetY ?? 0) + jy, W, H);
      // Scherptediepte: positie op de lensopening, gericht op het scherpstelvlak.
      if (aperture > 0) {
        const a = halton(i + 1, 5) * Math.PI * 2;
        const r = Math.sqrt(halton(i + 1, 7)) * aperture;
        cam.position.copy(basePos).addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r);
        cam.up.copy(up);
        cam.lookAt(focus);
      }
      cam.updateMatrixWorld();
      // Zachte schaduwranden: zonrichting binnen ±1° variëren.
      if (sun && sunBase && job.softShadows) {
        const s = sun as THREE.DirectionalLight;
        const d = sunBase.clone().sub(s.target.position);
        const len = d.length();
        const jitter = new THREE.Vector3(halton(i + 1, 11) - 0.5, halton(i + 1, 13) - 0.5, halton(i + 1, 17) - 0.5).multiplyScalar(len * 0.035);
        s.position.copy(s.target.position).add(d.add(jitter).setLength(len));
        s.updateMatrixWorld();
        s.shadow.needsUpdate = true;
      }
      if (composer) composer.composer.render();
      else {
        gl.setRenderTarget(sampleTarget);
        gl.render(scene, cam);
      }
      const src = composer ? composer.composer.readBuffer.texture : sampleTarget.texture;
      accumMat.uniforms.tSample.value = src;
      accumMat.uniforms.uWeight.value = 1 / N;
      gl.autoClear = false;
      gl.setRenderTarget(accum);
      accumQuad.render(gl);
      gl.autoClear = true;
      if (!capture) useRenderStore.getState().setProgress(i + 1, N);
      // Geef de interface lucht; zonder blokkeren kan de gebruiker annuleren.
      await nextFrame();
    }

    // Nabewerking naar 8-bit sRGB.
    const p = job.post;
    const wb = kelvinToRgb(p.whiteBalance);
    const postMat = new THREE.ShaderMaterial({
      uniforms: {
        tAccum: { value: accum.texture },
        uTexel: { value: new THREE.Vector2(1 / W, 1 / H) },
        uExposure: { value: p.exposure },
        uWb: { value: new THREE.Vector3(1 / wb[0], 1 / wb[1], 1 / wb[2]).multiplyScalar(Math.min(wb[0], wb[1], wb[2])) },
        uContrast: { value: p.contrast },
        uTone: { value: p.toneMapping === 'aces' ? 0 : p.toneMapping === 'neutral' ? 1 : 2 },
        uSharp: { value: p.sharpness },
        uBloom: { value: p.bloom },
      },
      vertexShader: VERT,
      fragmentShader: POST_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    const postQuad = new FullScreenQuad(postMat);
    gl.setRenderTarget(out);
    postQuad.render(gl);
    const pixels = new Uint8Array(W * H * 4);
    gl.readRenderTargetPixels(out, 0, 0, W, H, pixels);
    postQuad.dispose();
    postMat.dispose();
    accumQuad.dispose();
    accumMat.dispose();

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(W, H);
    // WebGL leest van onder naar boven.
    for (let y = 0; y < H; y += 1) img.data.set(pixels.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
    ctx.putImageData(img, 0, 0);
    if (capture) {
      capture(canvas);
      return;
    }
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Afbeelding maken mislukt.'))), job.format === 'png' ? 'image/png' : 'image/jpeg', 0.92));
    useRenderStore.getState().finish({ url: URL.createObjectURL(blob), blob, width: W, height: H, format: job.format, seconds: (performance.now() - t0) / 1000, samples: traceSamples, engine: job.engine ?? 'raster', notes: traceNotes });
  } catch (e) {
    if (capture) return;
    store.fail(e instanceof Error ? `Renderen mislukt: ${e.message}` : 'Renderen mislukt.');
  } finally {
    if (job.pass === 'depth' && scene.overrideMaterial) {
      scene.overrideMaterial.dispose();
      scene.overrideMaterial = null;
      restoreDepthBg?.();
    }
    if (sun && sunBase) {
      (sun as THREE.DirectionalLight).position.copy(sunBase);
      (sun as THREE.DirectionalLight).shadow.needsUpdate = true;
    }
    if (composer) {
      composer.gtao.dispose();
      composer.composer.dispose();
    }
    for (const t of targets) t.dispose();
    gl.setRenderTarget(null);
    gl.toneMapping = previousToneMapping;
    gl.autoClear = previousAutoClear;
    useVisualStore.getState().setQuality(previousQuality === 'render' ? 'realistic' : previousQuality);
    invalidate();
  }
}
