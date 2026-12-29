/**
 * Uitbreidingspunten voor fase 8 (koppelingen en AI).
 *
 * Fase 7 legt alleen de contracten en een lege registry vast. Er is bewust GEEN enkele
 * implementatie meegeleverd: geen nepdienst, geen voorbeeldantwoorden, geen betaalde API.
 * De interface toont een functie pas wanneer er een echte provider is geregistreerd
 * (zie `registry.ts`). Elke provider:
 *  - geeft herkomst mee (`provenance`), zodat de app kan tonen wat van een bron of model komt;
 *  - mag gegevens alleen voorstellen; de gebruiker bevestigt altijd vóór iets in het project komt;
 *  - meldt ontbrekende gegevens als `null`, nooit als verzonnen waarde.
 */

import type { Product } from '../model/product';
import type { Project } from '../model/types';
import type { PaletteColor } from '../core/palette';

export type IntegrationKind = 'product-data' | 'photo-to-3d' | 'design-proposal' | 'visualisation' | 'alternatives' | 'advice';

export interface ProviderInfo {
  id: string;
  kind: IntegrationKind;
  /** Naam zoals de gebruiker hem ziet. */
  name: string;
  /** Draait alles lokaal in de browser, of gaan er gegevens naar een externe dienst? */
  runsLocally: boolean;
  /** Kost het geld per gebruik? Fase 8 mag dit alleen optioneel aanbieden. */
  paid: boolean;
  /** Wat er de deur uitgaat (getoond vóór de eerste aanroep). */
  dataSent: string;
}

export interface Provenance {
  providerId: string;
  /** Bijv. de webshop-URL of de modelnaam. */
  source: string;
  retrievedAt: string;
  /** Velden die rechtstreeks uit de bron komen; de rest is leeg gelaten. */
  fields: string[];
}

export interface CancelSignal {
  signal?: AbortSignal;
  onProgress?: (fraction: number, message: string) => void;
}

/** 8.1 Productgegevens uit een webshoplink. */
export interface ProductDataProvider extends ProviderInfo {
  kind: 'product-data';
  canHandle(url: string): boolean;
  fetch(url: string, opts?: CancelSignal): Promise<{ draft: Partial<Product>; images: Blob[]; provenance: Provenance }>;
}

/** 8.2 3D-model uit foto's. Levert een GLB; de gebruiker controleert maten in de bestaande importflow. */
export interface PhotoTo3DProvider extends ProviderInfo {
  kind: 'photo-to-3d';
  create(photos: Blob[], hint: { width: number | null; depth: number | null; height: number | null }, opts?: CancelSignal): Promise<{ glb: Blob; provenance: Provenance }>;
}

/** Wat een ontwerp- of adviesprovider van het project te zien krijgt: alleen wat de gebruiker kiest. */
export interface DesignContext {
  project: Project;
  variantId: string;
  roomIds: string[];
  budget: number | null;
  /** Smaak in eigen woorden, en eventueel moodboardkleuren. */
  taste: string;
  palette: PaletteColor[];
  /** Producten waaruit gekozen mag worden (bibliotheek/collecties). Een voorstel verzint geen producten. */
  candidates: Product[];
}

export interface PlacementProposal {
  productId: string;
  roomId: string;
  x: number;
  z: number;
  rotation: number;
  reason: string;
}

/** 8.3 AI-interieurvoorstel: plaatsingen van bestaande producten in een nieuwe variant. */
export interface DesignProposalProvider extends ProviderInfo {
  kind: 'design-proposal';
  propose(ctx: DesignContext, opts?: CancelSignal): Promise<{ placements: PlacementProposal[]; notes: string; provenance: Provenance }>;
}

/** 8.4 Fotorealistische visualisatie van een render of camerabeeld. Altijd gelabeld als bewerkt beeld. */
export interface VisualisationProvider extends ProviderInfo {
  kind: 'visualisation';
  enhance(image: Blob, prompt: string, opts?: CancelSignal): Promise<{ image: Blob; provenance: Provenance }>;
}

/** 8.5 Alternatieven voor een geplaatst product, uit echte productdata. */
export interface AlternativesProvider extends ProviderInfo {
  kind: 'alternatives';
  suggest(product: Product, constraints: { maxWidth: number | null; maxDepth: number | null; maxHeight: number | null; maxPrice: number | null }, opts?: CancelSignal): Promise<{ products: Partial<Product>[]; provenance: Provenance }>;
}

/** 8.6 Advies op basis van plattegrond, smaak en budget. Tekst, geen wijzigingen. */
export interface AdviceProvider extends ProviderInfo {
  kind: 'advice';
  advise(ctx: DesignContext, question: string, opts?: CancelSignal): Promise<{ answer: string; references: string[]; provenance: Provenance }>;
}

export type Provider = ProductDataProvider | PhotoTo3DProvider | DesignProposalProvider | VisualisationProvider | AlternativesProvider | AdviceProvider;

export type ProviderOf<K extends IntegrationKind> = Extract<Provider, { kind: K }>;
