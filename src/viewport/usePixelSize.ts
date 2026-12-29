import { useThree } from '@react-three/fiber';
import * as THREE from 'three';

/** Hoeveel meter één schermpixel ongeveer is, rond het doelpunt van de camera. */
export function getMetersPerPixel(camera: THREE.Camera, viewportHeight: number, target?: THREE.Vector3): number {
  if (camera instanceof THREE.OrthographicCamera) return 1 / camera.zoom;
  if (camera instanceof THREE.PerspectiveCamera) {
    const dist = target ? camera.position.distanceTo(target) : camera.position.length();
    return (2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / Math.max(viewportHeight, 1);
  }
  return 0.01;
}

export function useMetersPerPixel() {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const controls = useThree((s) => s.controls) as unknown as { target?: THREE.Vector3 } | null;
  return () => getMetersPerPixel(camera, size.height, controls?.target);
}
