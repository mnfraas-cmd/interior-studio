import { create } from 'zustand';

/** Online versie: wie is ingelogd, en is de sessie verlopen (dan opnieuw inloggen zonder werk te verliezen). */
export const useSessionStore = create<{ email: string | null; expired: boolean; setEmail: (e: string | null) => void; setExpired: (v: boolean) => void }>((set) => ({
  email: null,
  expired: false,
  setEmail: (email) => set({ email }),
  setExpired: (expired) => set({ expired }),
}));
