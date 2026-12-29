import type { IntegrationKind, Provider, ProviderOf } from './types';

/**
 * Registry voor koppelingen (fase 8). In fase 7 is hij leeg: `available()` geeft dus voor elke
 * soort een lege lijst, en de interface toont geen knoppen voor functies die er niet zijn.
 */
const providers = new Map<string, Provider>();
const listeners = new Set<() => void>();

export function registerProvider(p: Provider): () => void {
  if (providers.has(p.id)) throw new Error(`Koppeling “${p.id}” is al geregistreerd.`);
  providers.set(p.id, p);
  listeners.forEach((l) => l());
  return () => {
    providers.delete(p.id);
    listeners.forEach((l) => l());
  };
}

export function available<K extends IntegrationKind>(kind: K): ProviderOf<K>[] {
  return [...providers.values()].filter((p): p is ProviderOf<K> => p.kind === kind);
}

export function hasProvider(kind: IntegrationKind): boolean {
  return available(kind).length > 0;
}

export function onProvidersChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Alleen voor tests. */
export function clearProviders(): void {
  providers.clear();
  listeners.forEach((l) => l());
}
