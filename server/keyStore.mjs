/**
 * Veilige opslag van API-sleutels voor AI-koppelingen (fase 8).
 *
 * - Op een Mac: in de macOS-sleutelhanger (Keychain), via het ingebouwde `security`-commando.
 *   De sleutel staat dan versleuteld in je eigen sleutelhanger, niet in een bestand van de app.
 * - Elders, of als de sleutelhanger niet beschikbaar is: in een bestand dat alleen jij kunt
 *   lezen (rechten 600) in ~/.interior-studio/ai-keys.json.
 * - Omgevingsvariabelen (OPENAI_API_KEY, ANTHROPIC_API_KEY, REPLICATE_API_TOKEN, FAL_KEY) gaan
 *   voor; die worden nooit weggeschreven.
 *
 * Sleutels verlaten de lokale server nooit richting de browser. De browser ziet alleen of er
 * een sleutel is en de laatste vier tekens.
 */
import { execFile } from 'node:child_process';
import { chmod, mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const PROVIDER_IDS = ['openai', 'anthropic', 'replicate', 'fal'];
const ENV = { openai: 'OPENAI_API_KEY', anthropic: 'ANTHROPIC_API_KEY', replicate: 'REPLICATE_API_TOKEN', fal: 'FAL_KEY' };
const SERVICE = 'Interior Studio AI';

/**
 * Fase 9: in de online versie worden sleutels versleuteld in de serveropslag bewaard in plaats van
 * in de sleutelhanger of een lokaal bestand. server/cloud/app.mjs zet daarvoor een backend.
 */
let backend = null;
export function setSecretBackend(b) {
  backend = b;
}

export function dataDir() {
  return process.env.INTERIOR_STUDIO_HOME || join(homedir(), '.interior-studio');
}

const run = (cmd, args) =>
  new Promise((resolve) => {
    execFile(cmd, args, { timeout: 8000 }, (err, stdout) => resolve(err ? null : String(stdout)));
  });

let keychainChecked = null;
async function keychainAvailable() {
  if (backend) return false;
  if (process.env.INTERIOR_STUDIO_NO_KEYCHAIN === '1' || process.platform !== 'darwin') return false;
  if (keychainChecked === null) keychainChecked = (await run('/usr/bin/security', ['help'])) !== null || (await run('/usr/bin/which', ['security'])) !== null;
  return keychainChecked;
}

async function readFileStore() {
  if (backend) return backend.read();
  try {
    return JSON.parse(await readFile(join(dataDir(), 'ai-keys.json'), 'utf8'));
  } catch {
    return {};
  }
}

async function writeFileStore(obj) {
  if (backend) return backend.write(obj);
  await mkdir(dataDir(), { recursive: true, mode: 0o700 });
  const file = join(dataDir(), 'ai-keys.json');
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(obj, null, 2), { mode: 0o600 });
  await chmod(tmp, 0o600);
  await rename(tmp, file);
}

function assertProvider(p) {
  if (!PROVIDER_IDS.includes(p)) throw Object.assign(new Error('Onbekende dienst'), { status: 400 });
}

/** Geldige sleutel: alleen zichtbare ASCII, zonder spaties, redelijke lengte. */
export function validKey(key) {
  return typeof key === 'string' && /^[\x21-\x7e]{8,400}$/.test(key);
}

export async function getKey(provider) {
  assertProvider(provider);
  const env = process.env[ENV[provider]];
  if (env) return { key: env, source: 'env' };
  if (await keychainAvailable()) {
    const out = await run('/usr/bin/security', ['find-generic-password', '-s', SERVICE, '-a', provider, '-w']);
    if (out && out.trim()) return { key: out.trim(), source: 'keychain' };
  }
  const store = await readFileStore();
  if (store[provider]) return { key: store[provider], source: backend ? backend.kind : 'file' };
  return null;
}

export async function setKey(provider, key) {
  assertProvider(provider);
  if (!validKey(key)) throw Object.assign(new Error('Deze sleutel ziet er niet geldig uit (geen spaties, minimaal 8 tekens).'), { status: 400 });
  if (await keychainAvailable()) {
    // -U: bijwerken als hij al bestaat. De sleutel gaat als argument mee aan het systeemcommando,
    // niet via een shell, en komt niet in een bestand terecht.
    const ok = await run('/usr/bin/security', ['add-generic-password', '-U', '-s', SERVICE, '-a', provider, '-w', key]);
    if (ok !== null) {
      const store = await readFileStore();
      if (store[provider]) {
        delete store[provider];
        await writeFileStore(store);
      }
      return 'keychain';
    }
  }
  const store = await readFileStore();
  store[provider] = key;
  await writeFileStore(store);
  return backend ? backend.kind : 'file';
}

export async function deleteKey(provider) {
  assertProvider(provider);
  if (await keychainAvailable()) await run('/usr/bin/security', ['delete-generic-password', '-s', SERVICE, '-a', provider]);
  const store = await readFileStore();
  if (store[provider]) {
    delete store[provider];
    await writeFileStore(store);
  }
}

/** Wat de browser mag zien: of er een sleutel is, waar hij staat en de laatste vier tekens. */
export async function keyStatus() {
  const out = {};
  for (const p of PROVIDER_IDS) {
    const k = await getKey(p);
    out[p] = k ? { configured: true, source: k.source, hint: `…${k.key.slice(-4)}` } : { configured: false };
  }
  return { providers: out, storage: backend ? backend.kind : (await keychainAvailable()) ? 'keychain' : 'file', envNames: ENV };
}
