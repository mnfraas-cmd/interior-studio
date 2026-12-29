import { useEffect, useMemo, useRef } from 'react';
import { PerspectiveCamera } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { resolveCollision, wallBlockers } from '../core/walkCollision';
import { CAMERA_ASPECTS, focalToFov, type SavedCamera } from '../model/lighting';
import { useProjectStore } from '../store/projectStore';
import { useVisualStore } from '../store/visualStore';
import { useFloorScene } from './sceneData';

/** Kijkrichting uit draaiing en kanteling (graden). 0 = naar −z, draaiing met de klok mee (van boven). */
export function lookDirection(yaw: number, pitch: number): THREE.Vector3 {
  const y = (yaw * Math.PI) / 180;
  const p = (pitch * Math.PI) / 180;
  return new THREE.Vector3(Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p));
}

export function poseFromCamera(camera: THREE.Camera): { position: [number, number, number]; yaw: number; pitch: number } {
  const d = new THREE.Vector3();
  camera.getWorldDirection(d);
  const yaw = (Math.atan2(d.x, -d.z) * 180) / Math.PI;
  const pitch = (Math.asin(Math.max(-1, Math.min(1, d.y))) * 180) / Math.PI;
  return { position: [camera.position.x, camera.position.y, camera.position.z], yaw, pitch };
}

/**
 * Zet een perspectiefcamera precies zoals een opgeslagen camerastandpunt: positie, richting,
 * brandpuntsafstand en verticale correctie (camera horizontaal, beeld verschoven zoals een
 * shift-objectief). `frameAspect` = beeldverhouding van het uiteindelijke beeld.
 */
export function applySavedCamera(cam: THREE.PerspectiveCamera, c: SavedCamera, viewAspect: number, frameAspect: number, width: number, height: number) {
  const fovFrame = focalToFov(c.focalLength);
  // Past het kader in de hoogte (kader smaller dan beeld) of in de breedte (kader breder)?
  const frameH = frameAspect >= viewAspect ? viewAspect / frameAspect : 1;
  cam.fov = (2 * Math.atan(Math.tan((fovFrame * Math.PI) / 360) / frameH) * 180) / Math.PI;
  cam.aspect = viewAspect;
  cam.position.set(...c.position);
  const pitch = c.verticalCorrection ? 0 : c.pitch;
  const d = lookDirection(c.yaw, pitch);
  cam.up.set(0, 1, 0);
  cam.lookAt(cam.position.x + d.x, cam.position.y + d.y, cam.position.z + d.z);
  if (c.verticalCorrection && Math.abs(c.pitch) > 0.01) {
    // Verschuiving: het beeldmidden komt waar de camera eigenlijk naar keek.
    const shift = Math.tan((c.pitch * Math.PI) / 180) / Math.tan((cam.fov * Math.PI) / 360);
    cam.setViewOffset(width, height, 0, (-shift * height) / 2, width, height);
  } else {
    cam.clearViewOffset();
  }
  cam.updateProjectionMatrix();
}

export function aspectRatio(c: SavedCamera, fallback: number): number {
  return CAMERA_ASPECTS.find((a) => a.id === c.aspect)?.ratio ?? fallback;
}

/** Weergave door een opgeslagen camera (geen orbitbesturing). */
export function SavedCameraView({ cameraId }: { cameraId: string }) {
  const c = useProjectStore((s) => s.project.cameras.find((x) => x.id === cameraId));
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const ref = useRef<THREE.PerspectiveCamera>(null);
  useEffect(() => {
    if (!ref.current || !c) return;
    const va = size.width / Math.max(1, size.height);
    applySavedCamera(ref.current, c, va, aspectRatio(c, va), size.width, size.height);
    invalidate();
  }, [c, size.width, size.height, invalidate]);
  return <PerspectiveCamera ref={ref} makeDefault near={0.03} far={500} />;
}

/**
 * Rondlopen: kijken door te slepen met de muis, lopen met W A S D of de pijltjestoetsen,
 * Shift = sneller, Q/E = lager/hoger kijken. Muren houden je tegen; deuren en doorgangen niet.
 */
export function WalkView({ start }: { start: { x: number; z: number; yaw: number } }) {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const camRef = useRef<THREE.PerspectiveCamera>(null);
  const { walls, openings, floor } = useFloorScene();
  const blockers = useMemo(() => wallBlockers(walls, openings), [walls, openings]);
  const eye = useVisualStore((s) => s.eyeHeight);
  const speed = useVisualStore((s) => s.walkSpeed);
  const pose = useRef({ x: start.x, z: start.z, yaw: start.yaw, pitch: -4 });
  const keys = useRef(new Set<string>());
  const last = useRef(performance.now());

  useEffect(() => {
    const p = resolveCollision({ x: pose.current.x, z: pose.current.z }, blockers);
    pose.current.x = p.x;
    pose.current.z = p.z;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = gl.domElement;
    let drag: { x: number; y: number } | null = null;
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      drag = { x: e.clientX, y: e.clientY };
      el.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!drag) return;
      pose.current.yaw += (e.clientX - drag.x) * 0.25;
      pose.current.pitch = Math.max(-80, Math.min(80, pose.current.pitch - (e.clientY - drag.y) * 0.25));
      drag = { x: e.clientX, y: e.clientY };
      invalidate();
    };
    const up = () => (drag = null);
    const isTyping = () => {
      const a = document.activeElement;
      return a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement;
    };
    const kd = (e: KeyboardEvent) => {
      if (isTyping()) return;
      if (e.key === 'Escape') {
        useVisualStore.getState().setNavigation('orbit');
        return;
      }
      keys.current.add(e.key.toLowerCase());
      last.current = performance.now();
      invalidate();
    };
    const ku = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase());
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    window.addEventListener('blur', () => keys.current.clear());
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
    };
  }, [gl, invalidate]);

  useFrame(() => {
    const cam = camRef.current;
    if (!cam) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - last.current) / 1000);
    last.current = now;
    const k = keys.current;
    let fwd = 0;
    let side = 0;
    if (k.has('w') || k.has('arrowup')) fwd += 1;
    if (k.has('s') || k.has('arrowdown')) fwd -= 1;
    if (k.has('d') || k.has('arrowright')) side += 1;
    if (k.has('a') || k.has('arrowleft')) side -= 1;
    if (k.has('q')) pose.current.pitch = Math.max(-80, pose.current.pitch - 60 * dt);
    if (k.has('e')) pose.current.pitch = Math.min(80, pose.current.pitch + 60 * dt);
    if (fwd || side) {
      const v = speed * (k.has('shift') ? 2.5 : 1) * dt;
      const y = (pose.current.yaw * Math.PI) / 180;
      const nx = pose.current.x + (Math.sin(y) * fwd + Math.cos(y) * side) * v;
      const nz = pose.current.z + (-Math.cos(y) * fwd + Math.sin(y) * side) * v;
      const r = resolveCollision({ x: nx, z: nz }, blockers);
      pose.current.x = r.x;
      pose.current.z = r.z;
    }
    cam.position.set(pose.current.x, floor.elevation + eye, pose.current.z);
    const d = lookDirection(pose.current.yaw, pose.current.pitch);
    cam.lookAt(cam.position.x + d.x, cam.position.y + d.y, cam.position.z + d.z);
    if (fwd || side || k.has('q') || k.has('e')) invalidate();
  });

  return <PerspectiveCamera ref={camRef} makeDefault fov={focalToFov(24)} near={0.03} far={500} />;
}
