/**
 * Lokale proxy om productpagina's en productfoto's van webshops op te halen.
 *
 * Browsers mogen pagina's van andere websites niet zomaar uitlezen (CORS). Deze proxy
 * draait alleen lokaal (vite dev/preview of serve.mjs) en haalt een openbare pagina op
 * zoals een browser dat doet. Er worden geen gegevens bewaard of doorgestuurd.
 *
 * GET /__product-proxy?url=https://…
 *
 * Beveiliging (fase 4):
 * - Alleen verzoeken van de app zelf (Host = localhost/127.0.0.1, geen cross-site-verzoek).
 * - Alleen http(s) op poort 80/443, zonder gebruikersnaam of wachtwoord in de link.
 * - Iedere bestemming wordt opgezocht (DNS) en bij het verbinden gecontroleerd: private,
 *   lokale, link-local, multicast en gereserveerde adressen (IPv4 en IPv6) zijn geblokkeerd.
 *   Omdat de controle in de `lookup` van de verbinding zelf zit, helpt ‘DNS-rebinding’ niet.
 * - Doorverwijzingen worden niet automatisch gevolgd: maximaal 5, en iedere stap opnieuw
 *   gecontroleerd.
 * - Het type moet HTML of een afbeelding zijn; de download (ook na uitpakken) is begrensd
 *   en wordt afgebroken zodra de grens is bereikt. Tijdslimiet per verzoek.
 * - De inhoud gaat ongewijzigd en als onbetrouwbare data terug, met headers die voorkomen
 *   dat de browser haar uitvoert (nosniff, sandbox-CSP).
 */

import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import zlib from 'node:zlib';

export const MAX_BYTES = 15 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 12000;
const ALLOWED_TYPES = /^(text\/html|application\/xhtml\+xml|application\/ld\+json|image\/(png|jpeg|webp|gif|avif))\b/i;
/** Fase 8: productfeeds (JSON) en originele 3D-bestanden die een webshop of fabrikant aanbiedt. */
export const KIND_TYPES = {
  page: ALLOWED_TYPES,
  json: /^(application\/(json|ld\+json)|text\/(javascript|json|plain))\b/i,
  model: /^(model\/|application\/(octet-stream|zip|x-zip-compressed|vnd\.|sla|x-tgif|x-fbx|x-3ds))/i,
};
export const KIND_LIMITS = { page: MAX_BYTES, json: 5 * 1024 * 1024, model: 200 * 1024 * 1024 };

function fail(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

/** Is dit IP-adres privé, lokaal of anderszins niet openbaar? */
export function isBlockedAddress(address) {
  let ip = String(address).replace(/^\[|\]$/g, '').toLowerCase();
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) ip = mapped[1];
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || b === 0)) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  if (net.isIPv6(ip)) {
    return (
      ip === '::' || ip === '::1' ||
      /^f[cd]/.test(ip) || /^fe[89ab]/.test(ip) || /^ff/.test(ip) ||
      /^::ffff:/.test(ip) || /^64:ff9b:/.test(ip) || /^2001:db8:/.test(ip) || /^100::/.test(ip)
    );
  }
  return true;
}

/** Controleert een bestemming vóór het verzoek. Geeft de URL terug of gooit een fout. */
export function checkTarget(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw fail('Ongeldig adres');
  }
  if (!/^https?:$/.test(url.protocol)) throw fail('Alleen http- en https-adressen zijn toegestaan');
  if (url.username || url.password) throw fail('Adressen met inloggegevens zijn niet toegestaan');
  const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80;
  if (port !== 80 && port !== 443) throw fail('Alleen de standaardpoorten 80 en 443 zijn toegestaan');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) throw fail('Lokale adressen zijn niet toegestaan');
  if (net.isIP(host) && isBlockedAddress(host)) throw fail('Private en lokale netwerkadressen zijn niet toegestaan');
  return url;
}

/** DNS-opzoeking die geblokkeerde adressen weigert; wordt bij het verbinden zelf gebruikt. */
export function safeLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err);
    const list = Array.isArray(addresses) ? addresses : [{ address: addresses, family: options.family || 4 }];
    if (!list.length || list.some((a) => isBlockedAddress(a.address))) return callback(fail('Deze website verwijst naar een privaat of lokaal netwerkadres', 403));
    if (options.all) return callback(null, list);
    return callback(null, list[0].address, list[0].family);
  });
}

function requestOnce(url, accept) {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request(
      url,
      {
        method: 'GET',
        lookup: safeLookup,
        timeout: TIMEOUT_MS,
        headers: {
          'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
          accept,
          'accept-language': 'nl-NL,nl;q=0.9,en;q=0.7',
          'accept-encoding': 'gzip, deflate, br',
        },
      },
      resolve,
    );
    req.on('timeout', () => req.destroy(fail('De webshop reageerde niet op tijd', 504)));
    req.on('error', reject);
    req.end();
  });
}

function readLimited(res, maxBytes = MAX_BYTES) {
  return new Promise((resolve, reject) => {
    const enc = String(res.headers['content-encoding'] || '').toLowerCase();
    let stream = res;
    if (enc === 'gzip' || enc === 'x-gzip') stream = res.pipe(zlib.createGunzip());
    else if (enc === 'deflate') stream = res.pipe(zlib.createInflate());
    else if (enc === 'br') stream = res.pipe(zlib.createBrotliDecompress());
    else if (enc && enc !== 'identity') return reject(fail(`Onbekende codering: ${enc}`, 415));
    const declared = Number(res.headers['content-length'] || 0);
    if (declared > maxBytes) {
      res.destroy();
      return reject(fail('Het bestand is te groot', 413));
    }
    const chunks = [];
    let size = 0;
    const timer = setTimeout(() => {
      res.destroy();
      reject(fail('Het ophalen duurde te lang', 504));
    }, TIMEOUT_MS);
    stream.on('data', (chunk) => {
      size += chunk.length;
      // Ook na uitpakken begrensd (beschermt tegen ‘zip-bommen’).
      if (size > maxBytes) {
        clearTimeout(timer);
        res.destroy();
        stream.destroy();
        reject(fail('Het bestand is te groot', 413));
        return;
      }
      chunks.push(chunk);
    });
    stream.on('end', () => {
      clearTimeout(timer);
      resolve(Buffer.concat(chunks));
    });
    stream.on('error', (e) => {
      clearTimeout(timer);
      reject(e.status ? e : fail('Ophalen mislukt', 502));
    });
  });
}

/** Haalt een adres op met gecontroleerde doorverwijzingen. Exporteerbaar voor tests. */
export async function fetchPublic(rawUrl, accept = 'text/html,application/xhtml+xml,image/avif,image/webp,image/*;q=0.9', kind = 'page') {
  const types = KIND_TYPES[kind] ?? ALLOWED_TYPES;
  const maxBytes = KIND_LIMITS[kind] ?? MAX_BYTES;
  let url = checkTarget(rawUrl);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const res = await requestOnce(url, accept);
    const status = res.statusCode || 0;
    if (status >= 300 && status < 400 && res.headers.location) {
      res.resume();
      if (hop === MAX_REDIRECTS) throw fail('Te veel doorverwijzingen', 508);
      url = checkTarget(new URL(res.headers.location, url).href);
      continue;
    }
    if (status < 200 || status >= 300) {
      res.resume();
      throw fail(`De webshop antwoordde met status ${status}`, 502);
    }
    const type = String(res.headers['content-type'] || '');
    if (!types.test(type)) {
      res.resume();
      throw fail(`Onverwacht type: ${type || 'onbekend'}`, 415);
    }
    return { url: url.href, type, body: await readLimited(res, maxBytes) };
  }
  throw fail('Te veel doorverwijzingen', 508);
}

/** Alleen de app zelf mag de proxy gebruiken: lokaal adres en geen verzoek van een andere site. */
export function isLocalRequest(req) {
  const host = String(req.headers.host || '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  if (!['localhost', '127.0.0.1', '::1'].includes(host)) return false;
  const site = String(req.headers['sec-fetch-site'] || '');
  if (site === 'cross-site') return false;
  const origin = req.headers.origin;
  if (origin) {
    try {
      const o = new URL(origin);
      if (!['localhost', '127.0.0.1', '[::1]'].includes(o.hostname)) return false;
    } catch {
      return false;
    }
  }
  return true;
}

// Fase 9: in de online versie bepaalt de server (ingelogd, zelfde site) wie de proxy mag gebruiken.
let proxyGuard = null;
export function setProxyGuard(fn) {
  proxyGuard = fn;
}

export async function handleProductProxy(req, res) {
  try {
    if (req.method !== 'GET') throw fail('Alleen GET is toegestaan', 405);
    if (proxyGuard) {
      const denied = await proxyGuard(req);
      if (denied) throw fail(denied.message, denied.status);
    } else if (!isLocalRequest(req)) throw fail('De proxy is alleen beschikbaar voor Interior Studio op deze computer', 403);
    const params = new URL(req.url, 'http://local').searchParams;
    const target = params.get('url');
    if (!target) throw fail('Geen url opgegeven');
    const kind = ['page', 'json', 'model'].includes(params.get('kind') ?? '') ? params.get('kind') : 'page';
    const accept = kind === 'json' ? 'application/json,text/javascript;q=0.9,*/*;q=0.1' : kind === 'model' ? '*/*' : undefined;
    const result = await fetchPublic(target, accept, kind);
    res.statusCode = 200;
    res.setHeader('content-type', result.type);
    res.setHeader('x-final-url', result.url);
    res.setHeader('cache-control', 'no-store');
    // Externe inhoud is onbetrouwbaar: nooit als pagina of script van deze app uitvoeren.
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('content-security-policy', "sandbox; default-src 'none'");
    res.setHeader('content-disposition', 'attachment');
    res.end(result.body);
  } catch (error) {
    res.statusCode = error.status || 502;
    res.setHeader('content-type', 'text/plain; charset=utf-8');
    res.setHeader('x-content-type-options', 'nosniff');
    res.end(error.status ? error.message : error.code === 'ENOTFOUND' ? 'Website niet gevonden' : 'Ophalen mislukt');
  }
}

/** Vite-plugin: maakt de proxy beschikbaar in `npm run dev` en `npm run preview`. */
export function productProxyPlugin() {
  // Let op: niets teruggeven, anders ziet Vite het als een 'post'-hook.
  const attach = (server) => {
    server.middlewares.use('/__product-proxy', (req, res) => {
      void handleProductProxy(req, res);
    });
  };
  return { name: 'interior-studio-product-proxy', configureServer: attach, configurePreviewServer: attach };
}
