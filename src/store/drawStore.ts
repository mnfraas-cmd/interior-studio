import { create } from 'zustand';
import type { Vec2 } from '../model/types';
import type { SnapResult } from '../core/snap';

/**
 * Tijdelijke tekenstatus (niet in het project en niet in de undo-geschiedenis):
 * geplaatste punten, de cursor met snapresultaat en een getypte lengte.
 */
interface DrawState {
  points: Vec2[];
  cursor: SnapResult | null;
  /** Getypte maat in de interface-eenheid, bijvoorbeeld "350". */
  typed: string;
  /** Kalibratie: de twee aangeklikte punten. */
  calibration: Vec2[];
  setPoints: (points: Vec2[]) => void;
  addPoint: (p: Vec2) => void;
  setCursor: (c: SnapResult | null) => void;
  setTyped: (t: string) => void;
  setCalibration: (pts: Vec2[]) => void;
  reset: () => void;
}

export const useDrawStore = create<DrawState>()((set) => ({
  points: [],
  cursor: null,
  typed: '',
  calibration: [],
  setPoints: (points) => set({ points }),
  addPoint: (p) => set((s) => ({ points: [...s.points, p], typed: '' })),
  setCursor: (cursor) => set({ cursor }),
  setTyped: (typed) => set({ typed }),
  setCalibration: (calibration) => set({ calibration }),
  reset: () => set({ points: [], cursor: null, typed: '', calibration: [] }),
}));
