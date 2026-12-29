import { create } from 'zustand';
import type { TextureSpec } from '../model/materials';

/** Open textuureditor: welke bronafbeelding, met welke beginwaarden, en wat er met het resultaat gebeurt. */
interface TextureEditorState {
  session: {
    sourceAssetId: string;
    initial: TextureSpec | null;
    /** Voor een behang: bekende rolbreedte en rapport, als hulp bij het invullen (niet automatisch). */
    hints?: { rollWidth?: number | null; patternRepeat?: number | null; horizontalRepeat?: number | null };
    onDone: (spec: TextureSpec) => void;
  } | null;
  open: (s: NonNullable<TextureEditorState['session']>) => void;
  close: () => void;
}

export const useTextureEditorStore = create<TextureEditorState>()((set) => ({
  session: null,
  open: (session) => set({ session }),
  close: () => set({ session: null }),
}));
