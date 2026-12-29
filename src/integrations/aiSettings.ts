import { create } from 'zustand';
import type { AiProvider } from './aiClient';

/**
 * Instellingen voor AI-koppelingen. Bewaard in deze browser (niet in projecten, niet in
 * exports). API-sleutels staan hier NIET: die bewaart de lokale server veilig.
 */
export interface AiSettings {
  llm: { provider: 'openai' | 'anthropic' | null; model: string };
  imageTo3d: { recipeId: string | null };
  visualise: { recipeId: string | null };
  quality: 'snel' | 'normaal' | 'hoog';
  consent: Record<AiProvider, 'ask' | 'always'>;
  privacy: { sendProjectSummary: boolean; maxImageSide: number };
  /** Budget is voor deze gebruiker geen prioriteit: standaard verborgen in de navigatie. */
  showBudget: boolean;
  advanced: boolean;
  /** Eigen tarieven per miljoen tokens (de diensten bieden hiervoor geen prijs-API). */
  rates: Record<string, { input: number; output: number; currency: string }>;
  /** Eigen invoertoewijzing per recept (geavanceerd, als een model zijn schema wijzigt). */
  overrides: Record<string, string>;
}

const KEY = 'interior-studio-ai-settings';
const DEFAULTS: AiSettings = {
  llm: { provider: null, model: '' },
  imageTo3d: { recipeId: null },
  visualise: { recipeId: null },
  quality: 'normaal',
  consent: { openai: 'ask', anthropic: 'ask', replicate: 'ask', fal: 'ask' },
  privacy: { sendProjectSummary: true, maxImageSide: 1024 },
  showBudget: false,
  advanced: false,
  rates: {},
  overrides: {},
};

function load(): AiSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (!raw || typeof raw !== 'object') return DEFAULTS;
    return { ...DEFAULTS, ...raw, llm: { ...DEFAULTS.llm, ...raw.llm }, consent: { ...DEFAULTS.consent, ...raw.consent }, privacy: { ...DEFAULTS.privacy, ...raw.privacy } };
  } catch {
    return DEFAULTS;
  }
}

interface Store extends AiSettings {
  set: (patch: Partial<AiSettings>) => void;
}

export const useAiSettings = create<Store>((set, get) => ({
  ...load(),
  set: (patch) => {
    set(patch);
    try {
      const { set: _s, ...rest } = get();
      void _s;
      localStorage.setItem(KEY, JSON.stringify(rest));
    } catch {
      /* geen opslag beschikbaar: alleen voor deze sessie */
    }
  },
}));
