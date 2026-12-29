/**
 * De online Interior Studio-server (fase 9): de gebouwde app, inloggen, opslag-API, de
 * productproxy en de AI-koppelingen, met beveiliging voor gebruik op internet.
 *
 * Beveiliging in het kort:
 * - Alles behalve de app-bestanden en het inlogscherm vraagt een geldige sessie.
 * - Verzoeken die iets wijzigen moeten van deze site komen (Origin/Sec-Fetch-Site) en de eigen
 *   header `x-interior-studio: 1` dragen; de sessiecookie is SameSite=Strict.
 * - Rate limiting op inloggen/herstel, AI-opdrachten, de proxy en de API.
 * - Beveiligingsheaders (HSTS, CSP, nosniff, frame-ancestors none). HTTP wordt HTTPS.
 * - Bestanden worden altijd als download (application/octet-stream, nosniff) geserveerd, nooit
 *   als pagina van deze site.
 */
import { once } from 'node:events';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { Zip, ZipPassThrough, strToU8 } from 'fflate';
import { clearCookie, createAuth, rateLimiter, sessionCookie } from './auth.mjs';
import { createData, keyedMutex, LIBRARY_KINDS } from './data.mjs';
import { encryptedSecretBackend, storageUsageBackend } from './secrets.mjs';
import { handleProductProxy, setProxyGuard } from '../productProxy.mjs';
import { handleAi, setAiGuard, setUsageBackend } from '../ai.mjs';
import { setSecretBackend } from '../keyStore.mjs';

export const APP_VERSION = '0.9.0';
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webp': 'image/webp', '.jpg': 'image/jpeg',
};

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "media-src 'self' blob: data:",
  "font-src 'self' data:",
  "connect-src 'self' blob: data:",
  "worker-src 'self' blob:",
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

function send(res, status, body, extra = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra });
  res.end(JSON.stringify(body));
}

async function readBody(req, max) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > max) throw fail('Te groot', 413);
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
const readJson = async (req, max = 1_000_000) => {
  const b = await readBody(req, max);
  try {
    return b.length ? JSON.parse(b.toString('utf8')) : {};
  } catch {
    throw fail('Ongeldige JSON');
  }
};

export function createApp({ storage, distDir, env = process.env, log = console }) {
  const production = env.NODE_ENV === 'production';
  const appSecret = env.APP_SECRET || (production ? '' : 'ontwikkel-geheim-niet-voor-productie-0123456789');
  const auth = createAuth(storage, { appSecret, setupToken: env.SETUP_TOKEN || '' });
  const data = createData(storage);
  const lock = keyedMutex();
  const maxUpload = Number(env.MAX_UPLOAD_MB || 300) * 1024 * 1024;
  const maxProject = Number(env.MAX_PROJECT_MB || 60) * 1024 * 1024;

  setSecretBackend(encryptedSecretBackend(storage, appSecret));
  setUsageBackend(storageUsageBackend(storage, lock));

  const limits = {
    auth: rateLimiter({ max: Number(env.RATE_AUTH || 10), windowMs: 15 * 60_000 }),
    authGlobal: rateLimiter({ max: 100, windowMs: 15 * 60_000 }),
    api: rateLimiter({ max: Number(env.RATE_API || 1200), windowMs: 60_000 }),
    ai: rateLimiter({ max: Number(env.RATE_AI || 60), windowMs: 60_000 }),
    proxy: rateLimiter({ max: Number(env.RATE_PROXY || 180), windowMs: 60_000 }),
  };

  const clientIp = (req) => (env.TRUST_PROXY === '0' ? req.socket.remoteAddress : String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '?');
  const isHttps = (req) => req.headers['x-forwarded-proto'] === 'https' || production;
  const host = (req) => String(req.headers['x-forwarded-host'] || req.headers.host || '');

  /** Komt het verzoek van deze site zelf? */
  function sameSite(req) {
    const site = String(req.headers['sec-fetch-site'] || '');
    if (site && site !== 'same-origin' && site !== 'none') return false;
    const origin = req.headers.origin;
    if (origin) {
      try {
        if (new URL(origin).host !== host(req)) return false;
      } catch {
        return false;
      }
    }
    return true;
  }

  function limited(res, limiter, key) {
    const r = limiter.take(key);
    if (r.ok) return false;
    send(res, 429, { error: `Te veel verzoeken. Probeer het over ${r.retryAfter} seconden opnieuw.` }, { 'retry-after': String(r.retryAfter) });
    return true;
  }

  /** Toegang voor beveiligde routes: ingelogd, zelfde site, en voor wijzigingen de eigen header. */
  async function guard(req, { needHeader }) {
    if (!sameSite(req)) return { message: 'Verzoek van een andere website geweigerd.', status: 403 };
    if (needHeader && req.headers['x-interior-studio'] !== '1') return { message: 'Ontbrekende app-header.', status: 403 };
    const s = await auth.sessionFrom(req.headers.cookie);
    if (!s) return { message: 'Je bent niet (meer) ingelogd.', status: 401 };
    req.session = s;
    return null;
  }
  setAiGuard((req) => guard(req, { needHeader: true }));
  setProxyGuard((req) => guard(req, { needHeader: false }));

  function securityHeaders(res, req) {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'same-origin');
    res.setHeader('x-frame-options', 'DENY');
    res.setHeader('permissions-policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('cross-origin-opener-policy', 'same-origin');
    if (isHttps(req)) res.setHeader('strict-transport-security', 'max-age=31536000');
  }

  async function serveStatic(req, res) {
    let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '');
    if (path.includes('..')) throw fail('Niet gevonden', 404);
    let file = join(distDir, path || 'index.html');
    let s = await stat(file).catch(() => null);
    if (!s || s.isDirectory()) {
      // Onbekend pad zonder extensie: de app zelf (SPA).
      if (extname(path)) return send(res, 404, { error: 'Niet gevonden' });
      file = join(distDir, 'index.html');
    }
    const body = await readFile(file);
    const isIndex = file.endsWith('index.html');
    res.writeHead(200, {
      'content-type': TYPES[extname(file)] || 'application/octet-stream',
      'cache-control': isIndex ? 'no-cache' : path.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
      ...(isIndex ? { 'content-security-policy': CSP } : {}),
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  // ---------------- API ----------------

  async function authRoutes(req, res, path) {
    const ip = clientIp(req);
    if (req.method === 'GET' && path === '/state') return send(res, 200, { ...(await auth.state(req.headers.cookie)), version: APP_VERSION, mode: 'cloud' });
    if (req.method !== 'POST') throw fail('Niet gevonden', 404);
    if (!sameSite(req) || req.headers['x-interior-studio'] !== '1') throw fail('Verzoek geweigerd.', 403);
    if (['/setup', '/login', '/recover'].includes(path) && (limited(res, limits.auth, ip) || limited(res, limits.authGlobal, 'all'))) return;
    const secure = isHttps(req);
    if (path === '/setup') {
      const b = await readJson(req, 10_000);
      const { user, recoveryCodes } = await auth.setupAccount(b);
      log.info?.(`Account aangemaakt voor ${user.email}`);
      return send(res, 200, { ok: true, recoveryCodes }, { 'set-cookie': sessionCookie(auth.makeCookieValue(user), secure) });
    }
    if (path === '/login') {
      const b = await readJson(req, 10_000);
      const user = await auth.login(b);
      return send(res, 200, { ok: true, email: user.email }, { 'set-cookie': sessionCookie(auth.makeCookieValue(user), secure) });
    }
    if (path === '/recover') {
      const b = await readJson(req, 10_000);
      const { user, remainingCodes } = await auth.recover(b);
      return send(res, 200, { ok: true, remainingCodes }, { 'set-cookie': sessionCookie(auth.makeCookieValue(user), secure) });
    }
    if (path === '/logout') return send(res, 200, { ok: true }, { 'set-cookie': clearCookie(secure) });
    // Hieronder alleen ingelogd.
    const denied = await guard(req, { needHeader: true });
    if (denied) throw fail(denied.message, denied.status);
    if (path === '/password') {
      const user = await auth.changePassword(await readJson(req, 10_000));
      return send(res, 200, { ok: true }, { 'set-cookie': sessionCookie(auth.makeCookieValue(user), secure) });
    }
    if (path === '/recovery-codes') return send(res, 200, { recoveryCodes: await auth.regenerateCodes(await readJson(req, 10_000)) });
    if (path === '/logout-all') {
      await auth.logoutEverywhere();
      return send(res, 200, { ok: true }, { 'set-cookie': clearCookie(secure) });
    }
    throw fail('Niet gevonden', 404);
  }

  async function backup(res) {
    const stampDate = new Date().toISOString().slice(0, 10);
    res.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="Interior Studio back-up ${stampDate}.istudio-backup"`, 'cache-control': 'no-store' });
    const zip = new Zip((err, chunk, final) => {
      if (err) res.destroy(err);
      else {
        res.write(Buffer.from(chunk));
        if (final) res.end();
      }
    });
    const addBytes = (name, bytes) => {
      const f = new ZipPassThrough(name);
      zip.add(f);
      f.push(bytes, true);
    };
    const projects = await data.listProjects();
    const manifest = { format: 'interior-studio-backup', version: 1, createdAt: new Date().toISOString(), app: APP_VERSION, projects };
    addBytes('backup.json', strToU8(JSON.stringify(manifest, null, 2)));
    for (const p of projects) addBytes(`projects/${p.id}.json`, strToU8(JSON.stringify(await data.getProject(p.id))));
    for (const kind of Object.keys(LIBRARY_KINDS)) addBytes(`library/${kind}.json`, strToU8(JSON.stringify(await data.listLibrary(kind))));
    addBytes('settings.json', strToU8(JSON.stringify(await data.getSettings())));
    for (const o of await storage.list('assets/')) {
      if (!o.key.endsWith('.json')) continue;
      const id = o.key.slice(7, -5);
      const meta = await data.getAssetMeta(id);
      const s = await data.getAssetStream(id);
      if (!meta || !s) continue;
      addBytes(`assets/${id}.json`, strToU8(JSON.stringify(meta)));
      const f = new ZipPassThrough(`assets/${id}.bin`);
      zip.add(f);
      for await (const chunk of s.stream) {
        f.push(new Uint8Array(chunk));
        if (res.writableNeedDrain) await once(res, 'drain');
      }
      f.push(new Uint8Array(0), true);
    }
    zip.end();
  }

  async function apiRoutes(req, res, path) {
    const denied = await guard(req, { needHeader: req.method !== 'GET' && req.method !== 'HEAD' });
    if (denied) throw fail(denied.message, denied.status);
    if (limited(res, limits.api, 'api')) return;
    const m = req.method;
    let r;
    if (m === 'GET' && path === '/projects') return send(res, 200, await data.listProjects());
    if ((r = path.match(/^\/projects\/([^/]+)$/))) {
      if (m === 'GET') {
        const p = await data.getProject(r[1]);
        return p ? send(res, 200, p) : send(res, 404, { error: 'Project niet gevonden' });
      }
      if (m === 'PUT') {
        const body = await readJson(req, maxProject);
        try {
          const savedAt = await data.saveProject(r[1], body, { baseUpdatedAt: req.headers['x-base-updated-at'] || null, force: req.headers['x-force'] === '1', snapshotFirst: req.headers['x-snapshot'] === '1' });
          return send(res, 200, { savedAt });
        } catch (e) {
          if (e.status === 409) return send(res, 409, { error: e.message, serverUpdatedAt: e.serverUpdatedAt });
          throw e;
        }
      }
      if (m === 'DELETE') return send(res, 200, { ok: await data.deleteProject(r[1]) });
    }
    if (m === 'GET' && (r = path.match(/^\/projects\/([^/]+)\/versions$/))) return send(res, 200, await data.listVersions(r[1]));
    if (m === 'GET' && (r = path.match(/^\/projects\/([^/]+)\/versions\/([^/]+)$/))) {
      const v = await data.getVersion(r[1], r[2]);
      return v ? send(res, 200, v) : send(res, 404, { error: 'Versie niet gevonden' });
    }
    if (m === 'GET' && path === '/trash') return send(res, 200, await data.listTrash());
    if (m === 'POST' && path === '/trash/restore') return send(res, 200, await data.restoreTrash((await readJson(req, 10_000)).key));
    if ((r = path.match(/^\/library\/(products|materials|collections)$/)) && m === 'GET') return send(res, 200, await data.listLibrary(r[1]));
    if ((r = path.match(/^\/library\/(products|materials|collections)\/([^/]+)$/))) {
      if (m === 'PUT') {
        await data.putLibraryItem(r[1], r[2], await readJson(req, 20_000_000));
        return send(res, 200, { ok: true });
      }
      if (m === 'DELETE') {
        await data.deleteLibraryItem(r[1], r[2]);
        return send(res, 200, { ok: true });
      }
    }
    if (path === '/settings') {
      if (m === 'GET') return send(res, 200, await data.getSettings());
      if (m === 'PUT') return send(res, 200, await data.putSettings(await readJson(req, 2_000_000)));
    }
    if ((r = path.match(/^\/assets\/([^/]+)$/))) {
      if (m === 'HEAD' || m === 'GET') {
        const meta = await data.getAssetMeta(r[1]);
        if (!meta) return send(res, 404, { error: 'Bestand niet gevonden' });
        const s = m === 'GET' ? await data.getAssetStream(r[1]) : null;
        res.writeHead(200, {
          'content-type': 'application/octet-stream',
          'content-disposition': 'attachment',
          'x-asset-meta': Buffer.from(JSON.stringify(meta)).toString('base64'),
          'cache-control': 'private, max-age=31536000, immutable',
          ...(meta.bytes ? { 'content-length': String(meta.bytes) } : {}),
        });
        if (!s) return res.end();
        s.stream.on('error', () => res.destroy());
        return s.stream.pipe(res);
      }
      if (m === 'PUT') {
        const size = Number(req.headers['content-length']);
        if (!Number.isFinite(size) || size < 0) throw fail('Bestandsgrootte ontbreekt', 411);
        if (size > maxUpload) throw fail(`Bestand is te groot (maximaal ${Math.round(maxUpload / 1048576)} MB).`, 413);
        let meta = {};
        try {
          meta = JSON.parse(Buffer.from(String(req.headers['x-asset-meta'] || ''), 'base64').toString('utf8') || '{}');
        } catch {
          throw fail('Ongeldige bestandsgegevens');
        }
        const out = await data.putAsset(r[1], meta, req, size);
        return send(res, 200, { ok: true, ...out });
      }
    }
    if (m === 'GET' && path === '/storage') return send(res, 200, { ...(await data.usageSummary()), driver: storage.kind });
    if (m === 'POST' && path === '/maintenance/gc') {
      const b = await readJson(req, 2_000_000);
      return send(res, 200, await data.collectGarbage({ keep: Array.isArray(b.keep) ? b.keep : [], dryRun: !!b.dryRun }));
    }
    if (m === 'GET' && path === '/backup') return backup(res);
    throw fail('Niet gevonden', 404);
  }

  return async function handler(req, res) {
    securityHeaders(res, req);
    try {
      if (production && req.headers['x-forwarded-proto'] === 'http') {
        res.writeHead(301, { location: `https://${host(req)}${req.url}` });
        return res.end();
      }
      const url = new URL(req.url, 'http://x');
      if (url.pathname === '/healthz') return send(res, 200, { ok: true, version: APP_VERSION });
      if (url.pathname.startsWith('/api/auth/')) return await authRoutes(req, res, url.pathname.slice('/api/auth'.length));
      if (url.pathname.startsWith('/api/')) return await apiRoutes(req, res, url.pathname.slice('/api'.length));
      if (url.pathname.startsWith('/__product-proxy')) {
        if (limited(res, limits.proxy, 'proxy')) return;
        return await handleProductProxy(req, res);
      }
      if (url.pathname.startsWith('/__ai/')) {
        if (/\/(llm|jobs)$/.test(url.pathname) && limited(res, limits.ai, 'ai')) return;
        return await handleAi(req, res);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') throw fail('Niet toegestaan', 405);
      return await serveStatic(req, res);
    } catch (e) {
      const status = e.status && e.status < 600 ? e.status : 500;
      if (status >= 500) log.error?.(e);
      if (!res.headersSent) send(res, status, { error: status >= 500 && !e.status ? 'Er ging iets mis op de server.' : e.message });
      else res.end();
    }
  };
}
