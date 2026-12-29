import { afterEach, describe, expect, it } from 'vitest';
import { available, clearProviders, hasProvider, registerProvider } from './registry';
import type { AdviceProvider } from './types';

describe('koppelingsregistry (voorbereiding fase 8)', () => {
  afterEach(() => clearProviders());

  it('is in fase 7 leeg: er worden geen functies aangeboden', () => {
    for (const k of ['product-data', 'photo-to-3d', 'design-proposal', 'visualisation', 'alternatives', 'advice'] as const) {
      expect(available(k)).toEqual([]);
      expect(hasProvider(k)).toBe(false);
    }
  });

  it('registreert en verwijdert een provider per soort', () => {
    // Een testprovider bestaat alleen binnen deze test en wordt nooit door de app geladen.
    const p: AdviceProvider = {
      id: 'test-advies',
      kind: 'advice',
      name: 'Test',
      runsLocally: true,
      paid: false,
      dataSent: 'niets',
      advise: () => Promise.reject(new Error('niet gebruikt')),
    };
    const off = registerProvider(p);
    expect(available('advice').map((x) => x.id)).toEqual(['test-advies']);
    expect(available('product-data')).toEqual([]);
    expect(() => registerProvider(p)).toThrow();
    off();
    expect(hasProvider('advice')).toBe(false);
  });
});
