import { DEFAULT_POST } from '../../store/renderStore';
import { useProjectStore } from '../../store/projectStore';
import { useUiStore } from '../../store/uiStore';
import { useVisualStore } from '../../store/visualStore';
import { captureImage } from '../../viewport/RenderEngine';
import { waitForIdle } from '../../viewport/loadTracker';
import { getViewportApi } from '../../viewport/viewportApi';

export interface Pose {
  position: [number, number, number];
  yaw: number;
  pitch: number;
  fov: number;
  verticalCorrection?: boolean;
}

export interface CaptureRequest {
  variantId: string;
  quality: 'design' | 'realistic';
  width: number;
  height: number;
  pose: Pose;
  /** Muurweergave tijdens de opname: 'full' voor een camera in de kamer (standaard), 'low' voor een overzicht van boven. */
  walls?: 'full' | 'low';
}

/**
 * Beelden van meerdere varianten vanuit precies dezelfde camerastand. Wisselt daarvoor kort
 * (zonder geschiedenis) van variant in de geladen 3D-scène en zet daarna alles terug.
 */
export async function captureVariants(reqs: CaptureRequest[], onProgress?: (done: number, total: number) => void): Promise<(string | null)[]> {
  const ui = useUiStore.getState();
  const visual = useVisualStore.getState();
  const originalVariant = useProjectStore.getState().project.activeVariantId;
  const originalView = ui.viewMode;
  const originalNav = visual.navigation;
  const originalCam = visual.activeCameraId;
  const originalWalls = ui.wallDisplay;
  const out: (string | null)[] = [];
  try {
    if (ui.viewMode !== '3d') ui.setViewMode('3d');
    if (visual.navigation !== 'orbit') visual.setNavigation('orbit');
    await waitForIdle(4000);
    for (let i = 0; i < reqs.length; i += 1) {
      const r = reqs[i];
      useProjectStore.getState().switchVariantSilently(r.variantId);
      // Een cutaway volgt de vrije camera, niet de opnamestand: daarom muren expliciet vol of laag.
      if (useUiStore.getState().wallDisplay !== (r.walls ?? 'full')) useUiStore.getState().setWallDisplay(r.walls ?? 'full');
      await waitForIdle(10000);
      await new Promise((res) => setTimeout(res, 60));
      const canvas = await captureImage({
        cameraId: null,
        pose: r.pose,
        width: r.width,
        height: r.height,
        samples: r.quality === 'realistic' ? 8 : 2,
        format: 'png',
        post: { ...DEFAULT_POST, exposure: visual.exposure },
        softShadows: r.quality === 'realistic',
        ao: r.quality === 'realistic',
        dof: { enabled: false, focusDistance: 3, fStop: 4 },
        preview: true,
        quality: r.quality,
      });
      out.push(canvas ? canvas.toDataURL('image/jpeg', 0.9) : null);
      onProgress?.(i + 1, reqs.length);
    }
  } finally {
    useProjectStore.getState().switchVariantSilently(originalVariant);
    if (originalView !== useUiStore.getState().viewMode) useUiStore.getState().setViewMode(originalView);
    if (originalWalls !== useUiStore.getState().wallDisplay) useUiStore.getState().setWallDisplay(originalWalls);
    if (originalNav !== 'orbit') useVisualStore.getState().setNavigation(originalNav, originalCam);
  }
  return out;
}

/** De huidige 3D-camerastand (vrije weergave). */
export function currentPose(): Pose | null {
  const p = getViewportApi()?.cameraPose();
  return p ? { position: p.position, yaw: p.yaw, pitch: p.pitch, fov: p.fov } : null;
}
