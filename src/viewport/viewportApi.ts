/**
 * Een kleine brug tussen de React-interface buiten het canvas en de camera
 * binnen het canvas. CameraRig registreert de functies zodra de camera bestaat.
 */
export interface ViewportApi {
  zoomBy: (factor: number) => void;
  fitToContent: () => void;
  /** Schermcoördinaten → punt op de vloer van de actieve verdieping (voor slepen en neerzetten). */
  screenToFloor: (clientX: number, clientY: number) => { x: number; z: number } | null;
  /** Welk oppervlak ligt onder de muis (voor materialen slepen en toepassen)? */
  pickSurface: (clientX: number, clientY: number) => import('../model/surfaceTarget').SurfaceTarget | null;
  /** Huidige camerastand (voor een nieuw camerastandpunt). */
  cameraPose: () => { position: [number, number, number]; yaw: number; pitch: number; fov: number };
  /** Rondlopen starten, op een punt of bij het huidige middelpunt. */
  startWalk: (at?: { x: number; z: number; yaw?: number }) => void;
  /** GPU-gegevens voor het prestatiepaneel. */
  gpu: () => { renderer: string; textures: number; geometries: number; programs: number; maxTexture: number; drawCalls: number; triangles: number };
}

let api: ViewportApi | null = null;

export function registerViewportApi(next: ViewportApi | null): void {
  api = next;
}

export function getViewportApi(): ViewportApi | null {
  return api;
}
