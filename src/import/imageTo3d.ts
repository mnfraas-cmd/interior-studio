import type { InputFile } from './modelImport';

/**
 * Voorbereiding op image-to-3D (fase later). Een dienst krijgt productfoto's met
 * hun aanzicht en de werkelijke maten, en levert modelbestanden terug (bijv. GLB).
 * Die gaan daarna door dezelfde importvoorvertoning als ieder ander model en
 * krijgen de herkomst 'ai'. In deze fase is er bewust geen (betaalde) dienst gekoppeld.
 */
export interface ImageTo3DRequest {
  photos: { blob: Blob; view: string }[];
  dimensions: { width: number | null; depth: number | null; height: number | null };
}

export interface ImageTo3DProvider {
  id: string;
  name: string;
  /** Kosten en voorwaarden, zichtbaar voor de gebruiker vóór het starten. */
  terms: string;
  generate: (request: ImageTo3DRequest, onProgress?: (fraction: number) => void) => Promise<InputFile[]>;
}

const providers: ImageTo3DProvider[] = [];

export function registerImageTo3DProvider(provider: ImageTo3DProvider): void {
  providers.push(provider);
}

export function imageTo3DProviders(): readonly ImageTo3DProvider[] {
  return providers;
}
