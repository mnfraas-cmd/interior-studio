import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { useUiStore } from '../store/uiStore';
import { PERF_SETTINGS, useVisualStore } from '../store/visualStore';

/**
 * Ambient occlusion (GTAO) in de realistische weergave: donkere hoeken en contactschaduw
 * onder en achter meubels, zodat niets lijkt te zweven. Uit bij de prestatiestand "Zuinig".
 */
export function PostEffects() {
  const quality = useVisualStore((s) => s.quality);
  const ao = PERF_SETTINGS[useVisualStore((s) => s.perf)].ao;
  const is2d = useUiStore((s) => s.viewMode === '2d');
  if (quality !== 'realistic' || !ao || is2d) return null;
  return <AoComposer />;
}

/** Maakt een composer met AO voor deze renderer/scène/camera (ook gebruikt door de renderfunctie). */
export function createAoComposer(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, width: number, height: number, target?: THREE.WebGLRenderTarget) {
  const composer = new EffectComposer(gl, target);
  composer.setPixelRatio(1);
  composer.setSize(width, height);
  composer.addPass(new RenderPass(scene, camera));
  const gtao = new GTAOPass(scene, camera, width, height);
  gtao.output = GTAOPass.OUTPUT.Default;
  gtao.blendIntensity = 0.9;
  gtao.updateGtaoMaterial({ radius: 0.35, distanceExponent: 1.5, thickness: 1.2, scale: 1, samples: 16 });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
  composer.addPass(gtao);
  return { composer, gtao };
}

function AoComposer() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const invalidate = useThree((s) => s.invalidate);
  const { composer } = useMemo(() => {
    const c = createAoComposer(gl, scene, camera, Math.round(size.width * dpr), Math.round(size.height * dpr));
    c.composer.addPass(new OutputPass());
    return c;
  }, [gl, scene, camera, size.width, size.height, dpr]);
  useEffect(() => {
    invalidate();
    return () => {
      composer.passes.forEach((p) => (p as unknown as { dispose?: () => void }).dispose?.());
      composer.dispose();
      invalidate();
    };
  }, [composer, invalidate]);
  useFrame(() => {
    composer.render();
  }, 1);
  return null;
}
