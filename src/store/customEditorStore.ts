import { create } from 'zustand';
import type { CustomDesign } from '../model/custom';
import type { Product } from '../model/product';
import type { Id, WallSide } from '../model/types';

/**
 * Open maatwerkeditor.
 * - product: bestaand ontwerp uit bibliotheek of project (null = nieuw);
 * - context.wall: ontwerpen tegen een wandzijde, eventueel rondom een opening;
 * - context.furnitureId: een geplaatst exemplaar bewerken; scope bepaalt of andere exemplaren meegaan.
 */
export interface CustomEditorContext {
  floorId: Id;
  wall?: { wallId: Id; side: WallSide; openingId?: Id };
  furnitureId?: Id;
  scope?: 'all' | 'single';
}

export interface CustomEditorSession {
  product: Product | null;
  design: CustomDesign;
  name: string;
  context?: CustomEditorContext;
}

interface State {
  session: CustomEditorSession | null;
  /** Keuzevenster: welke configurator, eventueel met een wandzijde of opening. */
  chooser: { wall?: { wallId: Id; side: WallSide; openingId?: Id } } | null;
  open: (s: CustomEditorSession) => void;
  close: () => void;
  openChooser: (c: State['chooser']) => void;
  closeChooser: () => void;
}

export const useCustomEditorStore = create<State>()((set) => ({
  session: null,
  chooser: null,
  open: (session) => set({ session, chooser: null }),
  close: () => set({ session: null }),
  openChooser: (chooser) => set({ chooser }),
  closeChooser: () => set({ chooser: null }),
}));
