// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
// @ts-expect-error JS-module zonder types
import { createApp } from './app.mjs';
// @ts-expect-error JS-module zonder types
import { fsStorage } from './storage.mjs';
// @ts-expect-error JS-module zonder types
import { decryptJson, encryptJson } from './secrets.mjs';
// @ts-expect-error JS-module zonder types
import { itemAssetIds } from './data.mjs';

let server: Server;
let base = '';
let dir = '';
const SETUP = 'installatie-code-voor-de-test-1234';
let cookie = '';

const H = { 'content-type': 'application/json', 'x-interior-studio': '1' };
async function call(path: string, init: RequestInit & { noCookie?: boolean } = {}) {
  const headers = new Headers(init.headers);
  if (cookie && !init.noCookie) headers.set('cookie', cookie);
  const res = await fetch(base + path, { ...init, headers });
  const sc = res.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0].endsWith('=') ? '' : sc.split(';')[0];
  return res;
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'is-cloud-'));
  const dist = join(dir, 'dist');
  await mkdir(join(dist, 'assets'), { recursive: true });
  await writeFile(join(dist, 'index.html'), '<!doctype html><title>Interior Studio</title>');
  await writeFile(join(dist, 'assets', 'app.js'), 'console.log(1)');
  const storage = fsStorage(join(dir, 'data'));
  const handler = createApp({ storage, distDir: dist, env: { APP_SECRET: 'x'.repeat(40), SETUP_TOKEN: SETUP, RATE_AUTH: '8' }, log: { info() {}, error() {} } });
  server = createServer(handler);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const a = server.address();
  base = `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}`;
});
afterAll(async () => {
  server.close();
  await rm(dir, { recursive: true, force: true });
});

const project = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ id, name, schemaVersion: 6, assets: [], elements: [], ...extra });

describe('online server: inloggen en toegang', () => {
  it('app-bestanden zijn openbaar met beveiligingsheaders; API vraagt inloggen', async () => {
    const r = await call('/');
    expect(r.status).toBe(200);
    expect(r.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect((await call('/assets/app.js')).headers.get('cache-control')).toContain('immutable');
    expect((await call('/projecten/iets')).status).toBe(200); // SPA-terugval
    expect((await call('/api/projects')).status).toBe(401);
    expect((await call('/__ai/status', { headers: { 'x-interior-studio': '1' } })).status).toBe(401);
    expect((await call('/__product-proxy?url=https://example.com')).status).toBe(401);
  });

  it('status: installatie nodig; installatie alleen met de juiste code en een sterk wachtwoord', async () => {
    const s = await (await call('/api/auth/state')).json();
    expect(s).toMatchObject({ setupNeeded: true, loggedIn: false, mode: 'cloud' });
    const bad = await call('/api/auth/setup', { method: 'POST', headers: H, body: JSON.stringify({ token: 'fout', email: 'ik@example.nl', password: 'heel-lang-wachtwoord' }) });
    expect(bad.status).toBe(403);
    const weak = await call('/api/auth/setup', { method: 'POST', headers: H, body: JSON.stringify({ token: SETUP, email: 'ik@example.nl', password: 'kort' }) });
    expect(weak.status).toBe(400);
    const noHeader = await call('/api/auth/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: SETUP, email: 'ik@example.nl', password: 'heel-lang-wachtwoord' }) });
    expect(noHeader.status).toBe(403);
  });

  it('account aanmaken geeft tien herstelcodes en een veilige sessiecookie', async () => {
    const r = await call('/api/auth/setup', { method: 'POST', headers: H, body: JSON.stringify({ token: SETUP, email: 'Ik@Example.nl', password: 'heel-lang-wachtwoord' }) });
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.recoveryCodes).toHaveLength(10);
    expect(r.headers.get('set-cookie')).toMatch(/HttpOnly; SameSite=Strict/);
    (globalThis as Record<string, unknown>).codes = j.recoveryCodes;
    const s = await (await call('/api/auth/state')).json();
    expect(s).toMatchObject({ setupNeeded: false, loggedIn: true, email: 'ik@example.nl', recoveryCodesLeft: 10 });
    expect((await call('/api/auth/setup', { method: 'POST', headers: H, body: JSON.stringify({ token: SETUP, email: 'x@y.nl', password: 'nog-een-lang-wachtwoord' }) })).status).toBe(409);
  });

  it('verzoeken van een andere website en zonder app-header worden geweigerd', async () => {
    expect((await call('/api/projects', { headers: { 'sec-fetch-site': 'cross-site' } })).status).toBe(403);
    expect((await call('/api/projects', { headers: { origin: 'https://kwaad.example' } })).status).toBe(403);
    expect((await call('/api/projects/p1', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(project('p1', 'x')) })).status).toBe(403);
    expect((await call('/api/projects', { noCookie: true })).status).toBe(401);
    expect((await call('/api/projects', { headers: { cookie: 'is_session=vervalst.handtekening' }, noCookie: true })).status).toBe(401);
  });

  it('uitloggen, verkeerd wachtwoord, opnieuw inloggen', async () => {
    await call('/api/auth/logout', { method: 'POST', headers: H });
    expect(cookie).toBe('');
    expect((await call('/api/projects')).status).toBe(401);
    expect((await call('/api/auth/login', { method: 'POST', headers: H, body: JSON.stringify({ email: 'ik@example.nl', password: 'fout-wachtwoord-123' }) })).status).toBe(401);
    expect((await call('/api/auth/login', { method: 'POST', headers: H, body: JSON.stringify({ email: 'ik@example.nl', password: 'heel-lang-wachtwoord' }) })).status).toBe(200);
    expect((await call('/api/projects')).status).toBe(200);
  });
});

describe('online server: projecten, versies, prullenbak', () => {
  it('opslaan, lijst, openen', async () => {
    const r = await call('/api/projects/p1', { method: 'PUT', headers: H, body: JSON.stringify(project('p1', 'Mijn woning')) });
    expect(r.status).toBe(200);
    const { savedAt } = await r.json();
    const list = await (await call('/api/projects')).json();
    expect(list).toEqual([{ id: 'p1', name: 'Mijn woning', updatedAt: savedAt }]);
    expect((await (await call('/api/projects/p1')).json()).name).toBe('Mijn woning');
    (globalThis as Record<string, unknown>).savedAt = savedAt;
  });

  it('opslaan vanaf een ander apparaat: conflict 409, overschrijven bewaart de vorige versie', async () => {
    const first = (globalThis as Record<string, unknown>).savedAt as string;
    // Apparaat A slaat op (bouwt voort op first).
    const a = await call('/api/projects/p1', { method: 'PUT', headers: { ...H, 'x-base-updated-at': first }, body: JSON.stringify(project('p1', 'Versie A')) });
    expect(a.status).toBe(200);
    // Apparaat B had ook first geladen.
    const b = await call('/api/projects/p1', { method: 'PUT', headers: { ...H, 'x-base-updated-at': first }, body: JSON.stringify(project('p1', 'Versie B')) });
    expect(b.status).toBe(409);
    const forced = await call('/api/projects/p1', { method: 'PUT', headers: { ...H, 'x-base-updated-at': first, 'x-force': '1' }, body: JSON.stringify(project('p1', 'Versie B')) });
    expect(forced.status).toBe(200);
    const versions = await (await call('/api/projects/p1/versions')).json();
    expect(versions.length).toBeGreaterThanOrEqual(1);
    const v = await (await call(`/api/projects/p1/versions/${versions[0].id}`)).json();
    expect(v.project.name).toBe('Versie A');
  });

  it('verwijderen gaat naar de prullenbak en is terug te zetten', async () => {
    expect((await (await call('/api/projects/p1', { method: 'DELETE', headers: H })).json()).ok).toBe(true);
    expect(await (await call('/api/projects')).json()).toEqual([]);
    const trash = await (await call('/api/trash')).json();
    expect(trash[0]).toMatchObject({ id: 'p1', name: 'Versie B' });
    const back = await call('/api/trash/restore', { method: 'POST', headers: H, body: JSON.stringify({ key: trash[0].key }) });
    expect((await back.json()).id).toBe('p1');
    expect((await (await call('/api/projects')).json())[0].name).toBe('Versie B');
  });

  it('weigert ongeldige id\'s en een project met een ander id', async () => {
    expect((await call('/api/projects/..%2Fauth', { method: 'PUT', headers: H, body: '{}' })).status).toBe(400);
    expect((await call('/api/projects/p2', { method: 'PUT', headers: H, body: JSON.stringify(project('p3', 'x')) })).status).toBe(400);
  });
});

describe('online server: bibliotheek, instellingen, bestanden, back-up', () => {
  it('bibliotheek per soort', async () => {
    await call('/api/library/products/prod-1', { method: 'PUT', headers: H, body: JSON.stringify({ id: 'prod-1', name: 'Bank', photos: [{ assetId: 'a1' }] }) });
    await call('/api/library/materials/mat-1', { method: 'PUT', headers: H, body: JSON.stringify({ id: 'mat-1', name: 'PVC', texture: { assetId: 'a2', sourceAssetId: 'a3' } }) });
    expect((await (await call('/api/library/products')).json()).map((p: { id: string }) => p.id)).toEqual(['prod-1']);
    await call('/api/library/products/prod-1', { method: 'DELETE', headers: H });
    expect(await (await call('/api/library/products')).json()).toEqual([]);
    expect(itemAssetIds({ texture: { assetId: 'a2', sourceAssetId: 'a3' }, pbr: { normal: { assetId: 'a4' } } }).sort()).toEqual(['a2', 'a3', 'a4']);
  });

  it('instellingen: alleen eigen sleutels, geen willekeurige', async () => {
    const s = await (await call('/api/settings', { method: 'PUT', headers: H, body: JSON.stringify({ 'interior-studio-ai-settings': '{"a":1}', kwaad: 'x' }) })).json();
    expect(s).toEqual({ 'interior-studio-ai-settings': '{"a":1}' });
  });

  it('bestand uploaden en terughalen; altijd als download, met gegevens', async () => {
    const bytes = new Uint8Array(200_000).map((_, i) => i % 251);
    const meta = Buffer.from(JSON.stringify({ projectId: 'p1', kind: 'model', mimeType: 'model/gltf-binary', name: 'bank.glb', createdAt: '2026-12-29T00:00:00Z' })).toString('base64');
    const up = await call('/api/assets/asset-bank', { method: 'PUT', headers: { 'x-interior-studio': '1', 'x-asset-meta': meta, 'content-type': 'application/octet-stream' }, body: bytes });
    expect(await up.json()).toMatchObject({ ok: true, existed: false });
    const again = await call('/api/assets/asset-bank', { method: 'PUT', headers: { 'x-interior-studio': '1', 'x-asset-meta': meta }, body: bytes });
    expect((await again.json()).existed).toBe(true);
    const get = await call('/api/assets/asset-bank');
    expect(get.headers.get('content-type')).toBe('application/octet-stream');
    expect(get.headers.get('content-disposition')).toBe('attachment');
    const m = JSON.parse(Buffer.from(get.headers.get('x-asset-meta')!, 'base64').toString());
    expect(m).toMatchObject({ name: 'bank.glb', mimeType: 'model/gltf-binary', bytes: 200000 });
    expect(new Uint8Array(await get.arrayBuffer())).toEqual(bytes);
  });

  it('volledige back-up bevat projecten, bibliotheek, instellingen en bestanden', async () => {
    await call('/api/projects/p1', { method: 'PUT', headers: { ...H, 'x-force': '1' }, body: JSON.stringify(project('p1', 'Met bestand', { assets: [{ id: 'asset-bank' }] })) });
    const r = await call('/api/backup');
    expect(r.headers.get('content-disposition')).toMatch(/\.istudio-backup/);
    const files = unzipSync(new Uint8Array(await r.arrayBuffer()));
    expect(JSON.parse(strFromU8(files['backup.json'])).format).toBe('interior-studio-backup');
    expect(JSON.parse(strFromU8(files['projects/p1.json'])).name).toBe('Met bestand');
    expect(files['assets/asset-bank.bin'].length).toBe(200000);
    expect(JSON.parse(strFromU8(files['library/materials.json']))[0].id).toBe('mat-1');
  });

  it('opruimen verwijdert alleen oude bestanden waar niets naar verwijst', async () => {
    const meta = Buffer.from(JSON.stringify({ name: 'los.png', mimeType: 'image/png' })).toString('base64');
    await call('/api/assets/asset-los', { method: 'PUT', headers: { 'x-interior-studio': '1', 'x-asset-meta': meta }, body: new Uint8Array(10) });
    const dry = await (await call('/api/maintenance/gc', { method: 'POST', headers: H, body: JSON.stringify({ dryRun: true }) })).json();
    expect(dry.removed).toBe(0); // jonger dan 7 dagen
  });
});

describe('online server: AI-sleutels en rate limiting', () => {
  it('sleutels worden versleuteld bewaard, de browser ziet alleen de laatste vier tekens', async () => {
    const r = await call('/__ai/key', { method: 'POST', headers: H, body: JSON.stringify({ provider: 'openai', key: 'sk-geheim-abcdef-1234' }) });
    const j = await r.json();
    expect(j.storage).toBe('cloud');
    expect(j.status.providers.openai).toMatchObject({ configured: true, hint: '…1234' });
    expect(JSON.stringify(j)).not.toContain('geheim');
    const { readFile } = await import('node:fs/promises');
    const raw = await readFile(join(dir, 'data', 'secrets', 'ai-keys.json'), 'utf8');
    expect(raw).not.toContain('sk-geheim');
    expect(decryptJson(raw, 'x'.repeat(40)).openai).toBe('sk-geheim-abcdef-1234');
    expect(() => decryptJson(encryptJson({ a: 1 }, 'y'.repeat(40)), 'x'.repeat(40))).toThrow();
    const backup = await call('/api/backup');
    const files = unzipSync(new Uint8Array(await backup.arrayBuffer()));
    expect(Object.keys(files).some((k) => k.includes('secret'))).toBe(false);
  });

  it('herstelcode zet een nieuw wachtwoord en is daarna verbruikt; oude sessies vervallen', async () => {
    const codes = (globalThis as Record<string, unknown>).codes as string[];
    const old = cookie;
    const r = await call('/api/auth/recover', { method: 'POST', headers: H, body: JSON.stringify({ email: 'ik@example.nl', code: codes[0].toLowerCase(), newPassword: 'nieuw-lang-wachtwoord' }) });
    expect(r.status).toBe(200);
    expect((await r.json()).remainingCodes).toBe(9);
    expect((await call('/api/projects', { headers: { cookie: old }, noCookie: true })).status).toBe(401);
    expect((await call('/api/projects')).status).toBe(200);
    const again = await call('/api/auth/recover', { method: 'POST', headers: H, body: JSON.stringify({ email: 'ik@example.nl', code: codes[0], newPassword: 'nog-ander-wachtwoord' }) });
    expect(again.status).toBe(401);
  });

  it('te veel inlogpogingen geeft 429', async () => {
    let last = 0;
    for (let i = 0; i < 9; i += 1) last = (await call('/api/auth/login', { method: 'POST', headers: H, body: JSON.stringify({ email: 'ik@example.nl', password: 'fout-fout-fout-fout' }) })).status;
    expect(last).toBe(429);
  });
});
