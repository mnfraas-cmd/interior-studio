import { create } from 'zustand';

/**
 * Weergave-instellingen voor licht en visualisatie (fase 6C). Hoort niet bij het project:
 * het zijn instellingen van deze werkplek (prestaties verschillen per Mac).
 */
export type Quality = 'design' | 'realistic' | 'render';
export type Navigation = 'orbit' | 'camera' | 'walk';
export type PerfLevel = 'zuinig' | 'normaal' | 'hoog';

export const PERF_SETTINGS: Record<PerfLevel, { label: string; shadowMap: number; dpr: number; ao: boolean; maxAnisotropy: number; note: string }> = {
  zuinig: { label: 'Zuinig', shadowMap: 1024, dpr: 1, ao: false, maxAnisotropy: 2, note: 'Voor oudere Macs of grote woningen: kleinere schaduwkaart, geen AO, schermresolutie 1×.' },
  normaal: { label: 'Normaal', shadowMap: 2048, dpr: 1.5, ao: true, maxAnisotropy: 8, note: 'Goede balans tussen kwaliteit en snelheid.' },
  hoog: { label: 'Hoog', shadowMap: 4096, dpr: 2, ao: true, maxAnisotropy: 16, note: 'Scherpe schaduwen en volle Retina-resolutie; vraagt meer van de GPU.' },
};

interface VisualState {
  quality: Quality;
  navigation: Navigation;
  activeCameraId: string | null;
  /** Belichting (0,25–4) en toonweergave in de realistische weergave. */
  exposure: number;
  perf: PerfLevel;
  walkSpeed: number;
  eyeHeight: number;
  /** Werkelijke beeldgrootte voor de cameraframe-overlay. */
  showFrame: boolean;
  setQuality: (q: Quality) => void;
  setNavigation: (n: Navigation, cameraId?: string | null) => void;
  setExposure: (e: number) => void;
  setPerf: (p: PerfLevel) => void;
  setWalkSpeed: (v: number) => void;
  setEyeHeight: (v: number) => void;
  setShowFrame: (v: boolean) => void;
}

const loadPerf = (): PerfLevel => {
  try {
    const v = localStorage.getItem('interior-studio-perf');
    return v === 'zuinig' || v === 'hoog' ? v : 'normaal';
  } catch {
    return 'normaal';
  }
};

export const useVisualStore = create<VisualState>()((set) => ({
  quality: 'design',
  navigation: 'orbit',
  activeCameraId: null,
  exposure: 1,
  perf: loadPerf(),
  walkSpeed: 1.4,
  eyeHeight: 1.6,
  showFrame: true,
  setQuality: (quality) => set({ quality }),
  setNavigation: (navigation, cameraId = null) => set({ navigation, activeCameraId: navigation === 'camera' ? cameraId : null }),
  setExposure: (exposure) => set({ exposure: Math.min(4, Math.max(0.25, exposure)) }),
  setPerf: (perf) => {
    try {
      localStorage.setItem('interior-studio-perf', perf);
    } catch {
      /* geen opslag */
    }
    set({ perf });
  },
  setWalkSpeed: (walkSpeed) => set({ walkSpeed }),
  setEyeHeight: (eyeHeight) => set({ eyeHeight }),
  setShowFrame: (showFrame) => set({ showFrame }),
}));
