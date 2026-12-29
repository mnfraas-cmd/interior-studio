/**
 * Productgegevens uit een webshoppagina halen.
 *
 * We lezen alleen gestructureerde gegevens die de webshop zelf publiceert:
 * schema.org Product (JSON-LD) en Open Graph-metatags. Vrije tekst (zoals
 * "Afmetingen: 220 x 95 x 82") interpreteren we bewust niet, omdat dan niet
 * vaststaat welke maat breedte, diepte of hoogte is. Wat niet gevonden wordt,
 * blijft leeg. Er wordt niets verzonnen.
 */

export interface LinkData {
  name?: string;
  brand?: string;
  shop?: string;
  price?: number;
  currency?: string;
  color?: string;
  material?: string;
  width?: number;
  depth?: number;
  height?: number;
  /** Artikelnummer (sku, mpn of gtin). */
  sku?: string;
  manufacturer?: string;
  images: string[];
  /** Gevonden maar afgewezen gegevens (bijv. onrealistische maten), met reden. */
  rejected?: { field: string; reason: string }[];
  /** Welke velden zijn gevonden, met de bron (bijvoorbeeld "JSON-LD"). */
  found: { field: string; source: string }[];
}

type Json = Record<string, unknown>;
const isObj = (x: unknown): x is Json => !!x && typeof x === 'object' && !Array.isArray(x);
const asArray = <T,>(x: T | T[] | undefined): T[] => (x === undefined ? [] : Array.isArray(x) ? x : [x]);
const text = (x: unknown): string | undefined => {
  if (typeof x === 'string') return x.trim() || undefined;
  if (typeof x === 'number') return String(x);
  if (isObj(x) && typeof x.name === 'string') return x.name.trim() || undefined;
  return undefined;
};

/** Getal uit een prijs zoals 1299, "1299.00", "1.299,00" of "€ 1.299,-". */
export function parsePrice(x: unknown): number | undefined {
  if (typeof x === 'number' && Number.isFinite(x)) return x;
  if (typeof x !== 'string') return undefined;
  let s = x.replace(/[^\d.,-]/g, '').replace(/[-–]+$/, '');
  if (!s) return undefined;
  if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (s.includes(',')) s = /,\d{1,2}$/.test(s) ? s.replace(',', '.') : s.replace(/,/g, '');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

const UNIT_CODES: Record<string, number> = { MMT: 0.001, CMT: 0.01, MTR: 1, INH: 0.0254, mm: 0.001, cm: 0.01, m: 1, millimeter: 0.001, centimeter: 0.01, meter: 1, inch: 0.0254, in: 0.0254 };

/** Realistische grenzen voor één productmaat (5 mm tot 20 m). */
export const PRODUCT_SIZE_RANGE = { min: 0.005, max: 20 } as const;
const plausible = (m: number) => m >= PRODUCT_SIZE_RANGE.min && m <= PRODUCT_SIZE_RANGE.max;

/**
 * Decimaal getal in internationale notaties: "80.5", "80,5", "1.234,5", "1,234.5", "1 234,5".
 * Eén scheidingsteken is een decimaalteken, tenzij er precies drie cijfers achter staan en
 * alleen de duizendtal-lezing een realistische lengte geeft (`plausibleAt`).
 * Geeft beide lezingen terug als ze allebei kunnen; de aanroeper kiest met de eenheid.
 */
export function parseDecimalCandidates(raw: string): number[] {
  const s = raw.trim().replace(/[\s\u00a0\u202f']/g, '');
  if (!/^\d[\d.,]*$/.test(s)) return [];
  const commas = (s.match(/,/g) ?? []).length;
  const dots = (s.match(/\./g) ?? []).length;
  const num = (t: string) => {
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  };
  let out: (number | null)[] = [];
  if (commas && dots) {
    // Het laatste teken is het decimaalteken; het andere groepeert duizendtallen.
    const dec = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.';
    const group = dec === ',' ? '.' : ',';
    out = [num(s.split(group).join('').replace(dec, '.'))];
  } else if (commas + dots === 0) out = [num(s)];
  else {
    const sep = commas ? ',' : '.';
    const count = commas || dots;
    if (count > 1) out = [num(s.split(sep).join(''))];
    else {
      const [int, frac] = s.split(sep);
      const decimal = num(`${int}.${frac}`);
      out = frac.length === 3 ? [decimal, num(int + frac)] : [decimal];
    }
  }
  return out.filter((n): n is number => n !== null && n >= 0);
}

function toMeters(candidates: number[], factor: number): number | undefined {
  const values = candidates.map((v) => Math.round(v * factor * 100000) / 100000);
  return values.find(plausible) ?? values[0];
}

/** Lengte in meters uit een schema.org QuantitativeValue of een tekst met eenheid ("80 cm", "80,5 cm", "1.2 m"). */
export function parseLength(x: unknown): number | undefined {
  if (isObj(x)) {
    const unit = typeof x.unitCode === 'string' ? x.unitCode : typeof x.unitText === 'string' ? x.unitText : undefined;
    if (!unit) return undefined; // zonder eenheid niet raden
    const f = UNIT_CODES[unit] ?? UNIT_CODES[unit.toLowerCase()];
    if (!f) return undefined;
    if (typeof x.value === 'number' && Number.isFinite(x.value)) return Math.round(x.value * f * 100000) / 100000;
    return typeof x.value === 'string' ? toMeters(parseDecimalCandidates(x.value), f) : undefined;
  }
  if (typeof x === 'string') {
    const m = x.trim().match(/^([\d.,\s\u00a0]+?)\s*(mm|cm|m|millimeter|centimeter|meter)\.?$/i);
    if (!m) return undefined;
    return toMeters(parseDecimalCandidates(m[1]), UNIT_CODES[m[2].toLowerCase()]);
  }
  return undefined;
}

function findProducts(node: unknown, out: Json[] = []): Json[] {
  if (Array.isArray(node)) node.forEach((n) => findProducts(n, out));
  else if (isObj(node)) {
    const types = asArray(node['@type'] as string | string[] | undefined).map(String);
    if (types.some((t) => /^(Product|ProductGroup|IndividualProduct)$/i.test(t))) out.push(node);
    if (node['@graph']) findProducts(node['@graph'], out);
  }
  return out;
}

function metaContent(doc: Document, keys: string[]): string | undefined {
  for (const key of keys) {
    const el = doc.querySelector(`meta[property="${key}"], meta[name="${key}"], meta[itemprop="${key}"]`);
    const v = el?.getAttribute('content')?.trim();
    if (v) return v;
  }
  return undefined;
}

/** Maximale omvang van een pagina die we inlezen (externe HTML is onbetrouwbare data). */
export const MAX_HTML_CHARS = 5_000_000;

export function parseProductHtml(html: string, pageUrl: string): LinkData {
  // DOMParser voert geen scripts uit en laadt geen bronnen; we lezen alleen JSON-LD en metatags.
  const doc = new DOMParser().parseFromString(html.length > MAX_HTML_CHARS ? html.slice(0, MAX_HTML_CHARS) : html, 'text/html');
  const data: LinkData = { images: [], found: [], rejected: [] };
  const set = <K extends keyof LinkData>(field: K, value: LinkData[K] | undefined, source: string) => {
    if (value === undefined || value === '' || data[field] !== undefined) return;
    if ((field === 'width' || field === 'depth' || field === 'height') && typeof value === 'number' && !plausible(value)) {
      data.rejected!.push({ field, reason: `${(value * 100).toLocaleString('nl-NL')} cm is geen realistische productmaat` });
      return;
    }
    if (typeof value === 'string' && value.length > 300) return;
    data[field] = value;
    data.found.push({ field, source });
  };
  const absolute = (u: string) => {
    try {
      const url = new URL(u, pageUrl);
      // Alleen gewone webadressen; geen javascript:, data: of file:.
      return /^https?:$/.test(url.protocol) ? url.href : null;
    } catch {
      return null;
    }
  };

  // 1. JSON-LD (schema.org Product)
  for (const script of Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))) {
    let json: unknown;
    try {
      json = JSON.parse(script.textContent ?? '');
    } catch {
      continue;
    }
    for (const p of findProducts(json)) {
      set('name', text(p.name), 'JSON-LD');
      set('brand', text(p.brand) ?? text(p.manufacturer), 'JSON-LD');
      set('color', text(p.color), 'JSON-LD');
      set('material', text(p.material), 'JSON-LD');
      set('sku', text(p.sku) ?? text(p.mpn) ?? text(p.gtin13) ?? text(p.gtin), 'JSON-LD');
      set('manufacturer', text(p.manufacturer), 'JSON-LD');
      set('width', parseLength(p.width), 'JSON-LD');
      set('depth', parseLength(p.depth), 'JSON-LD');
      set('height', parseLength(p.height), 'JSON-LD');
      for (const offer of asArray(p.offers as Json | Json[] | undefined).filter(isObj)) {
        const spec = asArray(offer.priceSpecification as Json | Json[] | undefined).filter(isObj)[0];
        set('price', parsePrice(offer.price ?? offer.lowPrice ?? spec?.price), 'JSON-LD');
        set('currency', text(offer.priceCurrency ?? spec?.priceCurrency), 'JSON-LD');
        if (isObj(offer.seller)) set('shop', text(offer.seller), 'JSON-LD');
      }
      for (const img of asArray(p.image as unknown)) {
        const u = typeof img === 'string' ? img : isObj(img) ? (img.url as string) ?? (img.contentUrl as string) : undefined;
        const abs = u ? absolute(u) : null;
        if (abs && !data.images.includes(abs)) data.images.push(abs);
      }
    }
  }

  // 2. Open Graph en productmetatags
  set('name', metaContent(doc, ['og:title', 'twitter:title']), 'Open Graph');
  set('brand', metaContent(doc, ['product:brand', 'og:brand']), 'Open Graph');
  set('price', parsePrice(metaContent(doc, ['product:price:amount', 'og:price:amount'])), 'Open Graph');
  set('currency', metaContent(doc, ['product:price:currency', 'og:price:currency']), 'Open Graph');
  set('color', metaContent(doc, ['product:color']), 'Open Graph');
  set('material', metaContent(doc, ['product:material']), 'Open Graph');
  set('shop', metaContent(doc, ['og:site_name']), 'Open Graph');
  for (const u of [metaContent(doc, ['og:image', 'og:image:url', 'twitter:image'])]) {
    const abs = u ? absolute(u) : null;
    if (abs && !data.images.includes(abs)) data.images.push(abs);
  }
  if (data.found.length) {
    try {
      set('shop', new URL(pageUrl).hostname.replace(/^www\./, ''), 'adres van de link');
    } catch {
      /* geen geldige url */
    }
  }
  if (data.images.length) data.found.push({ field: 'images', source: `${data.images.length} foto-adres(sen)` });
  return data;
}

export interface FetchResult {
  ok: boolean;
  body?: string | Blob;
  finalUrl?: string;
  reason?: string;
}

/**
 * Haalt een pagina of afbeelding op: eerst via de lokale proxy (npm run dev/preview of
 * serve.mjs), anders rechtstreeks. Rechtstreeks lukt alleen als de webshop dat toestaat.
 */
export async function fetchExternal(url: string, as: 'text' | 'blob'): Promise<FetchResult> {
  const attempts: [string, string][] = [
    [`${new URL('./__product-proxy', document.baseURI).pathname}?url=${encodeURIComponent(url)}`, 'lokale proxy'],
    [url, 'rechtstreeks'],
  ];
  const reasons: string[] = [];
  for (const [target, label] of attempts) {
    try {
      const res = await fetch(target, { headers: { accept: as === 'text' ? 'text/html' : 'image/*' } });
      const type = res.headers.get('content-type') ?? '';
      if (!res.ok) {
        reasons.push(`${label}: ${res.status === 404 ? 'niet beschikbaar' : (await res.text()).slice(0, 120) || res.status}`);
        continue;
      }
      // Alleen de echte proxy zet x-final-url; anders is het de app zelf (bijv. index.html).
      if (label === 'lokale proxy' && !res.headers.get('x-final-url')) {
        reasons.push(`${label}: niet beschikbaar`);
        continue;
      }
      void type;
      return { ok: true, body: as === 'text' ? await res.text() : await res.blob(), finalUrl: res.headers.get('x-final-url') ?? url };
    } catch {
      reasons.push(`${label}: geblokkeerd door de browser of webshop`);
    }
  }
  return { ok: false, reason: reasons.join(' · ') };
}
