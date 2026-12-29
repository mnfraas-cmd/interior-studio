import { fetchExternal } from './productLink';
import { extractFromHtml, extractMaterialSpecs, type Field, type WallpaperSpec } from './productSources';

/**
 * Materiaalgegevens van een webshoplink (fase 8.2), voor ieder merk en iedere winkel:
 * naam, merk, artikelnummer, prijs en winkel uit gestructureerde gegevens of Open Graph, en
 * rol-, rapport-, plank- en pakgegevens uit specificaties met labels. Afbeeldingen van de pagina
 * worden opgehaald zodat de gebruiker zelf kiest welke het motief of staal toont. Er wordt
 * niets geraden: ontbrekende gegevens blijven leeg.
 */

export interface MaterialLinkResult {
  url: string;
  name?: Field<string>;
  brand?: Field<string>;
  sku?: Field<string>;
  price?: Field<number>;
  shop?: Field<string>;
  specs: WallpaperSpec;
  images: { url: string; blob: Blob }[];
  notes: string[];
}

export async function fetchMaterialLink(url: string, maxImages = 8): Promise<MaterialLinkResult> {
  const out: MaterialLinkResult = { url, specs: {}, images: [], notes: [] };
  const page = await fetchExternal(url, 'text');
  if (!page.ok || typeof page.body !== 'string') {
    out.notes.push(`De pagina kon niet worden opgehaald: ${page.reason ?? 'onbekende reden'}.`);
    return out;
  }
  const finalUrl = page.finalUrl ?? url;
  out.url = finalUrl;
  const c = extractFromHtml(page.body, finalUrl);
  out.name = c.fields.name;
  out.brand = c.fields.brand;
  out.sku = c.fields.sku ?? c.fields.ean;
  out.price = c.fields.price;
  out.shop = c.fields.shop;
  out.specs = extractMaterialSpecs(new DOMParser().parseFromString(page.body.slice(0, 5_000_000), 'text/html'));
  if (!c.fields.name && /robot|captcha|verif|cloudflare|access denied/i.test(c.text ?? '')) out.notes.push('Deze website toont een robotcontrole in plaats van de productpagina. Probeer de pagina van een andere winkel, of upload de afbeelding en vul de maten zelf in.');
  const imgs = [...new Set(c.images)].slice(0, maxImages);
  const got = await Promise.all(
    imgs.map(async (u) => {
      const r = await fetchExternal(u, 'blob');
      return r.ok && r.body instanceof Blob && r.body.type.startsWith('image/') ? { url: u, blob: r.body } : null;
    }),
  );
  out.images = got.filter((x): x is { url: string; blob: Blob } => !!x);
  if (imgs.length && !out.images.length) out.notes.push('De afbeeldingen van de pagina konden niet worden opgehaald.');
  const missing = (['rollWidth', 'rollLength', 'patternRepeat'] as const).filter((k) => !out.specs[k]);
  if (missing.length === 3) out.notes.push('Op de pagina zijn geen rol- of rapportgegevens met labels gevonden. Vul ze zelf in (staan meestal op het etiket of in de specificaties).');
  return out;
}
