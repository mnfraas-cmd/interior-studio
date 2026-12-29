import { create } from 'zustand';

export type ToneMap = 'aces' | 'neutral' | 'none';

export interface PostSettings {
  exposure: number;
  /** Witbalans in Kelvin: de kleurtemperatuur die neutraal wit wordt (6500 = geen correctie). */
  whiteBalance: number;
  contrast: number;
  toneMapping: ToneMap;
  sharpness: number;
  bloom: number;
}

export interface RenderJob {
  /** null = huidige weergave. */
  cameraId: string | null;
  width: number;
  height: number;
  samples: number;
  format: 'png' | 'jpg';
  post: PostSettings;
  softShadows: boolean;
  ao: boolean;
  dof: { enabled: boolean; focusDistance: number; fStop: number };
  preview: boolean;
  /** Vaste camerastand in plaats van cameraId of de huidige weergave (vergelijken, presentatie). */
  pose?: { position: [number, number, number]; yaw: number; pitch: number; fov: number; verticalCorrection?: boolean };
  /** Verlichting tijdens het renderen; standaard de realistische renderverlichting. */
  quality?: 'design' | 'realistic';
  /** Fase 8C: 'raster' = snelle progressieve rasterweergave; 'pathtrace' = fysiek nauwkeurige path tracing. */
  engine?: 'raster' | 'pathtrace';
  /** Path tracing: aantal lichtbounces, ruisonderdrukking, eigen HDRI (bestand) en hemelsterkte. */
  bounces?: number;
  denoise?: boolean;
  hdri?: { url: string; name: string } | null;
  environmentIntensity?: number;
  /** Fase 8C: 'depth' = dieptekaart (dichtbij licht, ver donker) als hulpbeeld voor AI-visualisatie. */
  pass?: 'beauty' | 'depth';
}

export const DEFAULT_POST: PostSettings = { exposure: 1, whiteBalance: 6500, contrast: 0, toneMapping: 'aces', sharpness: 0.15, bloom: 0 };

interface RenderState {
  job: RenderJob | null;
  status: 'idle' | 'rendering' | 'done' | 'cancelled' | 'error';
  progress: number;
  sample: number;
  message: string;
  result: { url: string; blob: Blob; width: number; height: number; format: 'png' | 'jpg'; seconds: number; samples: number; engine?: 'raster' | 'pathtrace'; notes?: string[] } | null;
  cancelRequested: boolean;
  start: (job: RenderJob) => void;
  cancel: () => void;
  setProgress: (sample: number, total: number, message?: string) => void;
  finish: (r: RenderState['result']) => void;
  fail: (message: string) => void;
  cancelled: () => void;
  clear: () => void;
}

export const useRenderStore = create<RenderState>()((set, get) => ({
  job: null,
  status: 'idle',
  progress: 0,
  sample: 0,
  message: '',
  result: null,
  cancelRequested: false,
  start: (job) => {
    if (get().status === 'rendering') return;
    const old = get().result;
    if (old) URL.revokeObjectURL(old.url);
    set({ job, status: 'rendering', progress: 0, sample: 0, message: 'Voorbereiden…', result: null, cancelRequested: false });
  },
  cancel: () => set({ cancelRequested: true }),
  setProgress: (sample, total, message) => set({ sample, progress: total ? sample / total : 0, message: message ?? `Sample ${sample} van ${total}` }),
  finish: (result) => set({ status: 'done', result, job: null, progress: 1, message: 'Klaar' }),
  fail: (message) => set({ status: 'error', message, job: null }),
  cancelled: () => set({ status: 'cancelled', job: null, message: 'Geannuleerd' }),
  clear: () => {
    const old = get().result;
    if (old) URL.revokeObjectURL(old.url);
    set({ status: 'idle', result: null, progress: 0, message: '' });
  },
}));
