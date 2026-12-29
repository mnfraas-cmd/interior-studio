/**
 * Universele productherkenning uit een webshoppagina (fase 8).
 *
 * Geen regels per merk of winkel. De app gebruikt wat een pagina publiceert, in deze volgorde:
 *  1. gestructureerde gegevens: schema.org Product (JSON-LD en microdata);
 *  2. de standaard productfeed van het winkelplatform (bijv. Shopify: /products/<handle>.js);
 *  3. een specificatietabel met duidelijke labels ("Breedte: 320 cm", "74 × 320 × 176 cm (H × B × D)");
 *  4. Open Graph- en productmetatags.
 * Elk veld krijgt een bron en een zekerheid. "zeker" = letterlijk zo gepubliceerd met een
 * eenduidig label; "controleren" = gevonden maar niet eenduidig (of door AI herkend).
 * Wat nergens staat, blijft leeg.
 */
import { parseLength, parsePrice, parseProductHtml, PRODUCT_SIZE_RANGE } from './productLink';
import type { ProductCategory } from '../model/product';

export type Confidence = 'zeker' | 'controleren';
export interface Field<T> {
  value: T;
  source: string;
  confidence: Confidence;
  /** Letterlijke tekst waar het vandaan komt (voor controle). */
  evidence?: string;
}
export interface ProductFields {
  name: Field<string>;
  brand: Field<string>;
  sku: Field<string>;
  ean: Field<string>;
  category: Field<ProductCategory>;
  width: Field<number>;
  depth: Field<number>;
  height: Field<number>;
  seatHeight: Field<number>;
  materials: Field<string>;
  colors: Field<string>;
  price: Field<number>;
  currency: Field<string>;
  shop: Field<string>;
  description: Field<string>;
}
export interface ModelLink {
  url: string;
  format: string;
  source: string;
  label: string;
}
export interface ProductCandidate {
  url?: string;
  fields: Partial<ProductFields>;
  variants: { label: string; sku?: string; price?: number; available?: boolean }[];
  images: string[];
  models: ModelLink[];
  notes: string[];
  /** Zichtbare paginatekst (ingekort), voor optionele AI-herkenning. */
  text?: string;
  /** Aanwijzing voor de productfeed van het platform. */
  platformFeed?: { platform: 'shopify'; url: string };
}

const MODEL_EXT = /\.(glb|gltf|usdz|obj|fbx|dae|3mf|stl|ply|zip)(\?|#|$)/i;

export function emptyCandidate(url?: string): ProductCandidate {
  return { url, fields: {}, variants: [], images: [], models: [], notes: [] };
}

/** Voegt een veld toe als het nog leeg is (eerdere bronnen gaan voor). */
export function setField<K extends keyof ProductFields>(c: ProductCandidate, key: K, value: ProductFields[K]['value'] | undefined | null, source: string, confidence: Confidence = 'zeker', evidence?: string) {
  if (value === undefined || value === null || value === '' || (typeof value === 'number' && !Number.isFinite(value))) return;
  const existing = c.fields[key];
  if (existing && !(existing.confidence === 'controleren' && confidence === 'zeker')) return;
  (c.fields as Record<string, Field<unknown>>)[key] = { value, source, confidence, evidence };
}

const plausible = (m: number) => m >= PRODUCT_SIZE_RANGE.min && m <= PRODUCT_SIZE_RANGE.max;

// ---------------- Specificaties uit tekst met labels ----------------

const LABELS: { key: 'width' | 'depth' | 'height' | 'seatHeight'; re: RegExp }[] = [
  { key: 'seatHeight', re: /^(zithoogte|seat height|sitzhöhe)\b/i },
  { key: 'width', re: /^(breedte|width|breite|b)\b/i },
  { key: 'depth', re: /^(diepte|depth|tiefe|d)\b/i },
  { key: 'height', re: /^(hoogte|height|höhe|h)\b/i },
];
const LETTER: Record<string, 'width' | 'depth' | 'height'> = { b: 'width', w: 'width', d: 'depth', l: 'depth', h: 'height', t: 'depth' };

function unitFactor(u: string | undefined): number | null {
  if (!u) return null;
  const x = u.toLowerCase();
  if (x.startsWith('mm') || x.startsWith('millim')) return 0.001;
  if (x.startsWith('cm') || x.startsWith('centim')) return 0.01;
  if (x === 'm' || x.startsWith('meter') || x.startsWith('metre')) return 1;
  return null;
}
const num = (s: string) => Number(s.replace(/\s/g, '').replace(',', '.'));

/**
 * Leest maten uit één label/waarde-paar of één regel tekst. Alleen eenduidige vormen:
 *  - "Breedte: 320 cm", "Hoogte 74 cm"
 *  - "74 × 320 × 176 cm (H × B × D)" of "Afmetingen (b x d x h): 220 x 95 x 82 cm"
 * Een losse "220 x 95 x 82 cm" zonder volgorde wordt alleen als hint teruggegeven.
 */
export function parseSpecLine(label: string, value: string): { dims: Partial<Record<'width' | 'depth' | 'height' | 'seatHeight', number>>; hint?: string; evidence: string } {
  const evidence = `${label}${label && value ? ': ' : ''}${value}`.trim().slice(0, 160);
  const dims: Partial<Record<'width' | 'depth' | 'height' | 'seatHeight', number>> = {};
  const all = `${label} ${value}`;
  // Drie maten met een expliciete volgorde (letters).
  const triple = all.match(/(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|m)\b/i);
  const order = all.match(/\(?\b([bwdlht])\s*[x×*]\s*([bwdlht])\s*[x×*]\s*([bwdlht])\b\)?/i);
  if (triple) {
    const f = unitFactor(triple[4]);
    if (f && order) {
      const keys = [order[1], order[2], order[3]].map((k) => LETTER[k.toLowerCase()]);
      if (new Set(keys).size === 3) {
        [triple[1], triple[2], triple[3]].forEach((v, i) => {
          const m = num(v) * f;
          if (plausible(m)) dims[keys[i]] = Math.round(m * 10000) / 10000;
        });
        return { dims, evidence };
      }
    }
    return { dims, hint: `${triple[1]} × ${triple[2]} × ${triple[3]} ${triple[4]} (volgorde niet vermeld)`, evidence };
  }
  // Eén maat met label.
  const lab = LABELS.find((l) => l.re.test(label.trim()));
  if (lab) {
    const m = value.match(/(\d+(?:[.,]\d+)?)\s*(mm|cm|m)\b/i);
    const f = unitFactor(m?.[2]);
    if (m && f) {
      const v = num(m[1]) * f;
      if (plausible(v)) dims[lab.key] = Math.round(v * 10000) / 10000;
    }
  }
  return { dims, evidence };
}

/** Alle label/waarde-paren uit tabellen, definitielijsten en "Label: waarde"-regels. */
export function specPairs(doc: Document): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  for (const tr of Array.from(doc.querySelectorAll('tr'))) {
    const cells = Array.from(tr.querySelectorAll('th,td')).map((c) => clean(c.textContent));
    if (cells.length >= 2 && cells[0].length <= 60) out.push({ label: cells[0], value: cells.slice(1).join(' ') });
  }
  for (const dt of Array.from(doc.querySelectorAll('dt'))) {
    const dd = dt.nextElementSibling;
    if (dd?.tagName === 'DD') out.push({ label: clean(dt.textContent), value: clean(dd.textContent) });
  }
  for (const el of Array.from(doc.querySelectorAll('li,p,span,div'))) {
    if (el.children.length > 3) continue;
    const t = clean(el.textContent);
    const m = t.match(/^([A-Za-zÀ-ÿ ()/×x.-]{1,40}):\s*(.{1,120})$/);
    if (m) out.push({ label: m[1].trim(), value: m[2].trim() });
  }
  return out;
}

/** Zichtbare tekst van een pagina, zonder scripts en stijlen. */
export function pageText(doc: Document, max = 15000): string {
  const clone = doc.body?.cloneNode(true) as HTMLElement | undefined;
  if (!clone) return '';
  clone.querySelectorAll('script,style,noscript,svg,iframe,template').forEach((n) => n.remove());
  return (clone.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

// ---------------- Pagina ----------------

export function extractFromHtml(html: string, pageUrl: string): ProductCandidate {
  const c = emptyCandidate(pageUrl);
  const base = parseProductHtml(html, pageUrl);
  const doc = new DOMParser().parseFromString(html.length > 5_000_000 ? html.slice(0, 5_000_000) : html, 'text/html');
  const srcOf = (field: string) => base.found.find((f) => f.field === field)?.source ?? 'pagina';
  setField(c, 'name', base.name, srcOf('name'));
  setField(c, 'brand', base.brand, srcOf('brand'));
  setField(c, 'sku', base.sku, srcOf('sku'));
  setField(c, 'width', base.width, srcOf('width'));
  setField(c, 'depth', base.depth, srcOf('depth'));
  setField(c, 'height', base.height, srcOf('height'));
  setField(c, 'colors', base.color, srcOf('color'));
  setField(c, 'materials', base.material, srcOf('material'));
  setField(c, 'price', base.price, srcOf('price'));
  setField(c, 'currency', base.currency, srcOf('currency'));
  setField(c, 'shop', base.shop, srcOf('shop'));
  c.images.push(...base.images);
  for (const r of base.rejected ?? []) c.notes.push(`${r.field}: ${r.reason}`);

  // Microdata (itemprop) als aanvulling op JSON-LD.
  const prop = (name: string) => {
    const el = doc.querySelector(`[itemtype*="schema.org/Product"] [itemprop="${name}"], [itemprop="${name}"]`);
    return el ? (el.getAttribute('content') ?? el.textContent ?? '').trim() : undefined;
  };
  if (doc.querySelector('[itemtype*="schema.org/Product"]')) {
    setField(c, 'name', prop('name'), 'microdata');
    setField(c, 'brand', prop('brand'), 'microdata');
    setField(c, 'sku', prop('sku') ?? prop('mpn'), 'microdata');
    setField(c, 'ean', prop('gtin13') ?? prop('gtin'), 'microdata');
    setField(c, 'price', parsePrice(prop('price')), 'microdata');
    setField(c, 'currency', prop('priceCurrency'), 'microdata');
    setField(c, 'width', parseLength(prop('width')), 'microdata');
    setField(c, 'depth', parseLength(prop('depth')), 'microdata');
    setField(c, 'height', parseLength(prop('height')), 'microdata');
  }

  // Specificatietabel met duidelijke labels.
  const hints = new Set<string>();
  for (const { label, value } of specPairs(doc)) {
    const r = parseSpecLine(label, value);
    for (const [k, v] of Object.entries(r.dims)) setField(c, k as 'width', v, 'specificaties op de pagina', 'zeker', r.evidence);
    if (r.hint) hints.add(r.hint);
    const l = label.toLowerCase();
    if (/^(artikelnummer|artikelnr|art\.? ?nr|sku|productcode|item number)\b/.test(l)) setField(c, 'sku', value.split(/\s/)[0], 'specificaties op de pagina', 'zeker', `${label}: ${value}`);
    if (/^(ean|gtin|barcode)\b/.test(l) && /^\d{8,14}$/.test(value.replace(/\s/g, ''))) setField(c, 'ean', value.replace(/\s/g, ''), 'specificaties op de pagina', 'zeker', `${label}: ${value}`);
    if (/^(materiaal|material|bekleding|stof|upholstery)\b/.test(l)) setField(c, 'materials', value.slice(0, 120), 'specificaties op de pagina', 'zeker', `${label}: ${value}`);
    if (/^(kleur|colou?r|farbe)\b/.test(l)) setField(c, 'colors', value.slice(0, 80), 'specificaties op de pagina', 'zeker', `${label}: ${value}`);
    if (/^(merk|brand|fabrikant|manufacturer)\b/.test(l)) setField(c, 'brand', value.slice(0, 80), 'specificaties op de pagina', 'zeker', `${label}: ${value}`);
  }
  for (const h of hints) if (!c.fields.width || !c.fields.depth || !c.fields.height) c.notes.push(`Maten gevonden zonder volgorde: ${h}. Controleer zelf welke maat breedte, diepte en hoogte is.`);

  // Originele 3D-bestanden die de pagina aanbiedt.
  const abs = (u: string | null) => {
    if (!u) return null;
    try {
      const x = new URL(u, pageUrl);
      return /^https?:$/.test(x.protocol) ? x.href : null;
    } catch {
      return null;
    }
  };
  for (const mv of Array.from(doc.querySelectorAll('model-viewer'))) {
    for (const [attr, label] of [['src', 'model-viewer'], ['ios-src', 'AR (iOS)']] as const) {
      const u = abs(mv.getAttribute(attr));
      if (u) addModel(c, u, label);
    }
  }
  for (const a of Array.from(doc.querySelectorAll('a[href], link[href], source[src]'))) {
    const u = abs(a.getAttribute('href') ?? a.getAttribute('src'));
    if (!u || !MODEL_EXT.test(u)) continue;
    const text = (a.textContent ?? '').toLowerCase();
    // .zip alleen als de link duidelijk over 3D/CAD gaat.
    if (/\.zip(\?|#|$)/i.test(u) && !/3d|cad|model|bim|download/.test(text + u.toLowerCase())) continue;
    addModel(c, u, (a.textContent ?? '').trim().slice(0, 60) || 'download op de pagina');
  }
  const handle = pageUrl.match(/\/products\/([^/?#]+)/)?.[1];
  if (handle && (/cdn\.shopify\.com|\/cdn\/shop\//.test(html) || /Shopify\.(shop|theme)/.test(html))) {
    const u = new URL(pageUrl);
    c.platformFeed = { platform: 'shopify', url: `${u.origin}/products/${handle}.js` };
  }
  c.text = pageText(doc);
  return c;
}

function addModel(c: ProductCandidate, url: string, source: string) {
  if (c.models.some((m) => m.url === url)) return;
  const format = (url.match(MODEL_EXT)?.[1] ?? '').toLowerCase();
  c.models.push({ url, format, source, label: `${format.toUpperCase()}-bestand` });
}

// ---------------- Productfeed van het platform ----------------

/** Shopify Ajax-productfeed (openbaar, gedocumenteerd door Shopify): /products/<handle>.js */
export function extractShopifyProduct(json: unknown, pageUrl: string): ProductCandidate {
  const c = emptyCandidate(pageUrl);
  if (!json || typeof json !== 'object') return c;
  const p = json as Record<string, any>;
  const src = 'productfeed van de winkel (Shopify)';
  setField(c, 'name', typeof p.title === 'string' ? p.title : undefined, src);
  setField(c, 'brand', typeof p.vendor === 'string' ? p.vendor : undefined, src, 'controleren', `vendor: ${p.vendor}`);
  // Shopify geeft prijzen in centen.
  if (typeof p.price === 'number') setField(c, 'price', p.price / 100, src);
  const variants = Array.isArray(p.variants) ? p.variants : [];
  const current = variants.find((v: any) => pageUrl.includes(`variant=${v.id}`)) ?? (variants.length === 1 ? variants[0] : null);
  if (current?.sku) setField(c, 'sku', String(current.sku), src);
  if (current?.barcode && /^\d{8,14}$/.test(String(current.barcode))) setField(c, 'ean', String(current.barcode), src);
  c.variants = variants.slice(0, 40).map((v: any) => ({ label: String(v.title ?? v.public_title ?? ''), sku: v.sku ? String(v.sku) : undefined, price: typeof v.price === 'number' ? v.price / 100 : undefined, available: typeof v.available === 'boolean' ? v.available : undefined }));
  const abs = (u: string) => {
    try {
      return new URL(u.startsWith('//') ? `https:${u}` : u, pageUrl).href;
    } catch {
      return null;
    }
  };
  for (const img of Array.isArray(p.images) ? p.images : []) {
    const u = typeof img === 'string' ? abs(img) : img?.src ? abs(img.src) : null;
    if (u && !c.images.includes(u)) c.images.push(u);
  }
  for (const m of Array.isArray(p.media) ? p.media : []) {
    if (m?.media_type === 'model' && Array.isArray(m.sources)) {
      for (const s of m.sources) {
        const u = s?.url ? abs(s.url) : null;
        if (u) c.models.push({ url: u, format: String(s.format ?? '').toLowerCase() || (u.match(MODEL_EXT)?.[1] ?? ''), source: src, label: `${String(s.format ?? '3D').toUpperCase()}-model van de winkel` });
      }
    }
  }
  if (typeof p.description === 'string') {
    const doc = new DOMParser().parseFromString(p.description, 'text/html');
    const text = pageText(doc, 4000);
    setField(c, 'description', text.slice(0, 600), src);
    for (const { label, value } of specPairs(doc)) {
      const r = parseSpecLine(label, value);
      for (const [k, v] of Object.entries(r.dims)) setField(c, k as 'width', v, 'productomschrijving', 'zeker', r.evidence);
    }
    c.text = text;
  }
  return c;
}

/** Combineert bronnen: eerdere gaan voor, behalve dat 'zeker' een 'controleren'-waarde vervangt. */
export function mergeCandidates(...list: ProductCandidate[]): ProductCandidate {
  const out = emptyCandidate(list.find((c) => c.url)?.url);
  for (const c of list) {
    for (const [k, f] of Object.entries(c.fields)) if (f) setField(out, k as keyof ProductFields, f.value as never, f.source, f.confidence, f.evidence);
    for (const i of c.images) if (!out.images.includes(i)) out.images.push(i);
    for (const m of c.models) if (!out.models.some((x) => x.url === m.url)) out.models.push(m);
    if (!out.variants.length && c.variants.length) out.variants = c.variants;
    out.notes.push(...c.notes.filter((n) => !out.notes.includes(n)));
    out.text = out.text || c.text;
    out.platformFeed = out.platformFeed ?? c.platformFeed;
  }
  return out;
}

// ---------------- Behang en materialen ----------------

export interface WallpaperSpec {
  rollWidth?: Field<number>;
  rollLength?: Field<number>;
  patternRepeat?: Field<number>;
  match?: Field<'straight' | 'offset' | 'free'>;
  offset?: Field<number>;
  plankWidth?: Field<number>;
  plankLength?: Field<number>;
  packageSize?: Field<number>;
}

/** Rol-, rapport- en plankgegevens uit specificaties met labels. */
export function extractMaterialSpecs(doc: Document): WallpaperSpec {
  const s: WallpaperSpec = {};
  const len = (v: string) => {
    const m = v.match(/(\d+(?:[.,]\d+)?)\s*(mm|cm|m)\b/i);
    const f = unitFactor(m?.[2]);
    return m && f ? Math.round(num(m[1]) * f * 10000) / 10000 : undefined;
  };
  const put = <K extends keyof WallpaperSpec>(k: K, value: NonNullable<WallpaperSpec[K]>['value'] | undefined, evidence: string) => {
    if (value === undefined || s[k]) return;
    (s as Record<string, Field<unknown>>)[k] = { value, source: 'specificaties op de pagina', confidence: 'zeker', evidence };
  };
  for (const { label, value } of specPairs(doc)) {
    const l = label.toLowerCase();
    const ev = `${label}: ${value}`;
    if (/rol ?breedte|roll width|breedte rol/.test(l)) put('rollWidth', len(value), ev);
    else if (/rol ?lengte|roll length|lengte rol/.test(l)) put('rollLength', len(value), ev);
    else if (/(patroon)?rapport|pattern repeat|patroonherhaling|herhaling/.test(l)) put('patternRepeat', len(value), ev);
    else if (/aanzet|aansluiting|pattern match|match/.test(l)) {
      const v = value.toLowerCase();
      put('match', /versprin|offset|half drop|drop/.test(v) ? 'offset' : /recht|straight|gerade/.test(v) ? 'straight' : /vrij|free|random/.test(v) ? 'free' : undefined, ev);
      if (/versprin|offset/.test(v)) put('offset', len(value), ev);
    } else if (/verspring|offset/.test(l)) put('offset', len(value), ev);
    else if (/plank ?breedte|breedte plank|plank width/.test(l)) put('plankWidth', len(value), ev);
    else if (/plank ?lengte|lengte plank|plank length/.test(l)) put('plankLength', len(value), ev);
    else if (/inhoud (pak|verpakking)|m² per (pak|doos)|per pak|pakinhoud/.test(l)) {
      const m = value.match(/(\d+(?:[.,]\d+)?)\s*m(²|2)/i);
      if (m) put('packageSize', num(m[1]), ev);
    }
  }
  return s;
}
