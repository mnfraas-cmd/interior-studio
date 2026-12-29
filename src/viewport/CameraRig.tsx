import { useCallback, useEffect, useRef } from 'react';
import { MapControls, OrbitControls, OrthographicCamera, PerspectiveCamera } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { elementBounds, unionBounds } from '../core/geometry';
import { useProjectStore } from '../store/projectStore';
import { useActiveFloor } from '../store/selectors';
import { useUiStore } from '../store/uiStore';
import { registerViewportApi } from './viewportApi';
import { pickSurfaceFromHits } from './pickSurface';
import { SavedCameraView, WalkView, poseFromCamera } from './NavigationModes';
import { useVisualStore } from '../store/visualStore';

/** Pixels per meter bij 100% zoom in de 2D-weergave. */
const BASE_ORTHO_ZOOM = 80;
/** Camera-afstand bij 100% zoom in de 3D-weergave, in meters. */
const BASE_PERSPECTIVE_DISTANCE = 10;

interface ControlsLike {
  object: THREE.Camera;
  target: THREE.Vector3;
  update: () => void;
  addEventListener: (type: 'change', fn: () => void) => void;
  removeEventListener: (type: 'change', fn: () => void) => void;
}

export function CameraRig() {
  const viewMode = useUiStore((s) => s.viewMode);
  const dragging = useUiStore((s) => s.dragging);
  const tool = useUiStore((s) => s.tool);
  const floor = useActiveFloor();
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as ControlsLike | null;
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const fittedFor = useRef<string | null>(null);
  const navigation = useVisualStore((s) => s.navigation);
  const activeCameraId = useVisualStore((s) => s.activeCameraId);
  const walkStart = useRef({ x: 0, z: 0, yaw: 0 });

  const reportZoom = useCallback(() => {
    let percent: number;
    if (camera instanceof THREE.OrthographicCamera) {
      percent = (camera.zoom / BASE_ORTHO_ZOOM) * 100;
    } else if (controls) {
      percent = (BASE_PERSPECTIVE_DISTANCE / camera.position.distanceTo(controls.target)) * 100;
    } else {
      return;
    }
    const rounded = Math.round(percent);
    if (useUiStore.getState().zoomPercent !== rounded) useUiStore.getState().setZoomPercent(rounded);
  }, [camera, controls]);

  const zoomBy = useCallback(
    (factor: number) => {
      if (camera instanceof THREE.OrthographicCamera) {
        camera.zoom = THREE.MathUtils.clamp(camera.zoom * factor, 4, 4000);
        camera.updateProjectionMatrix();
      } else if (controls) {
        const offset = camera.position.clone().sub(controls.target);
        const length = THREE.MathUtils.clamp(offset.length() / factor, 0.5, 400);
        camera.position.copy(controls.target).add(offset.setLength(length));
      }
      controls?.update();
      reportZoom();
      invalidate();
    },
    [camera, controls, invalidate, reportZoom],
  );

  const fitToContent = useCallback(() => {
    const { elements, underlays } = useProjectStore.getState().project;
    const underlayBounds = underlays
      .filter((u) => u.floorId === floor.id && u.visible)
      .map((u) => {
        const w = (u.pixelWidth * u.metersPerPixel) / 2;
        const d = (u.pixelHeight * u.metersPerPixel) / 2;
        return { minX: u.position.x - w, maxX: u.position.x + w, minZ: u.position.z - d, maxZ: u.position.z + d };
      });
    const bounds =
      unionBounds([...elements.filter((e) => e.floorId === floor.id).map(elementBounds), ...underlayBounds]) ?? {
        minX: -2,
        maxX: 2,
        minZ: -2,
        maxZ: 2,
      };
    const center = new THREE.Vector3(
      (bounds.minX + bounds.maxX) / 2,
      floor.elevation,
      (bounds.minZ + bounds.maxZ) / 2,
    );
    const spanX = Math.max(bounds.maxX - bounds.minX, 1);
    const spanZ = Math.max(bounds.maxZ - bounds.minZ, 1);
    const margin = 1.25;

    if (camera instanceof THREE.OrthographicCamera) {
      camera.position.set(center.x, floor.elevation + 50, center.z + 0.0001);
      camera.zoom = Math.min(size.width / (spanX * margin), size.height / (spanZ * margin));
      camera.updateProjectionMatrix();
    } else if (camera instanceof THREE.PerspectiveCamera) {
      const radius = Math.hypot(spanX, spanZ) / 2;
      const fov = THREE.MathUtils.degToRad(camera.fov);
      const distance = (radius * 1.6) / Math.sin(fov / 2);
      // Ongeveer 55° van boven, zodat je over de wanden heen de inrichting ziet.
      const direction = new THREE.Vector3(0.55, 1.45, 0.8).normalize();
      camera.position.copy(center).add(direction.multiplyScalar(distance));
    }
    if (controls) {
      controls.target.copy(center);
      controls.update();
    }
    reportZoom();
    invalidate();
  }, [camera, controls, floor.id, floor.elevation, size.width, size.height, invalidate, reportZoom]);

  const gl = useThree((s) => s.gl);
  const screenToFloor = useCallback(
    (clientX: number, clientY: number) => {
      const rect = gl.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, camera);
      const hit = new THREE.Vector3();
      return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -floor.elevation), hit) ? { x: hit.x, z: hit.z } : null;
    },
    [gl, camera, floor.elevation],
  );

  const scene = useThree((s) => s.scene);
  const pickSurface = useCallback(
    (clientX: number, clientY: number) => {
      const rect = gl.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, camera);
      return pickSurfaceFromHits(ray.intersectObjects(scene.children, true));
    },
    [gl, camera, scene],
  );

  useEffect(() => {
    const startWalk = (at?: { x: number; z: number; yaw?: number }) => {
      if (at) walkStart.current = { x: at.x, z: at.z, yaw: at.yaw ?? 0 };
      else if (controls && camera instanceof THREE.PerspectiveCamera) {
        const pose = poseFromCamera(camera);
        walkStart.current = { x: controls.target.x, z: controls.target.z, yaw: pose.yaw };
      }
      useVisualStore.getState().setNavigation('walk');
    };
    registerViewportApi({ zoomBy, fitToContent, screenToFloor, pickSurface, cameraPose: () => ({ ...poseFromCamera(camera), fov: camera instanceof THREE.PerspectiveCamera ? camera.fov : 45 }), startWalk, gpu: () => {
      const ctx = gl.getContext();
      const ext = ctx.getExtension('WEBGL_debug_renderer_info');
      return {
        renderer: String(ext ? ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER)),
        textures: gl.info.memory.textures,
        geometries: gl.info.memory.geometries,
        programs: gl.info.programs?.length ?? 0,
        maxTexture: gl.capabilities.maxTextureSize,
        drawCalls: gl.info.render.calls,
        triangles: gl.info.render.triangles,
      };
    } });
    return () => registerViewportApi(null);
  }, [zoomBy, fitToContent, screenToFloor, pickSurface]);

  // Bij het wisselen van weergave of verdieping één keer passend maken.
  useEffect(() => {
    // Wacht tot de besturing bij de nieuwe camera hoort.
    const cameraMatches =
      viewMode === '2d' ? camera instanceof THREE.OrthographicCamera : camera instanceof THREE.PerspectiveCamera;
    if (!cameraMatches || !controls || controls.object !== camera || size.width === 0) return;
    const key = `${viewMode}:${floor.id}`;
    if (fittedFor.current === key) return;
    fittedFor.current = key;
    fitToContent();
  }, [viewMode, floor.id, controls, camera, size.width, fitToContent]);

  useEffect(() => {
    if (!controls) return;
    controls.addEventListener('change', reportZoom);
    return () => controls.removeEventListener('change', reportZoom);
  }, [controls, reportZoom]);

  const panOnLeft = tool === 'pan';

  if (viewMode !== '2d' && navigation === 'camera' && activeCameraId) return <SavedCameraView cameraId={activeCameraId} />;
  if (viewMode !== '2d' && navigation === 'walk') return <WalkView start={walkStart.current} />;

  if (viewMode === '2d') {
    return (
      <>
        <OrthographicCamera makeDefault near={0.01} far={1000} position={[0, 50, 0.0001]} zoom={BASE_ORTHO_ZOOM} />
        <MapControls
          makeDefault
          enabled={!dragging}
          enableRotate={false}
          enableDamping={false}
          zoomToCursor
          minZoom={4}
          maxZoom={4000}
          mouseButtons={{
            LEFT: THREE.MOUSE.PAN,
            MIDDLE: THREE.MOUSE.PAN,
            RIGHT: THREE.MOUSE.PAN,
          }}
        />
      </>
    );
  }

  return (
    <>
      <PerspectiveCamera makeDefault fov={45} near={0.05} far={2000} position={[8, 8, 10]} />
      <OrbitControls
        makeDefault
        enabled={!dragging}
        enableDamping={false}
        zoomToCursor
        minDistance={0.5}
        maxDistance={400}
        maxPolarAngle={Math.PI / 2 - 0.02}
        mouseButtons={{
          LEFT: panOnLeft ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE,
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.PAN,
        }}
      />
    </>
  );
}
