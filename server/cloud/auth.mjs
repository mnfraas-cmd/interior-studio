/**
 * Inloggen voor de online versie (fase 9). Eén eigenaar, geen openbare registratie.
 *
 * - Eerste installatie alleen met de geheime SETUP_TOKEN uit de serverinstellingen (Railway-variabele):
 *   zo kan niemand anders het account aanmaken voordat jij dat doet.
 * - Wachtwoord: scrypt met willekeurig zout (N = 2^15, r = 8, p = 1), minimaal 12 tekens.
 * - Herstel: tien eenmalige herstelcodes (gehasht opgeslagen), of als laatste redmiddel de SETUP_TOKEN.
 * - Sessie: ondertekende cookie (HMAC-SHA256 met APP_SECRET), HttpOnly, Secure, SameSite=Strict,
 *   30 dagen geldig. Wachtwoord wijzigen of "overal uitloggen" maakt alle bestaande sessies ongeldig.
 */
import { createHash, createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { getJson, putJson } from './storage.mjs';

const scrypt = promisify(scryptCb);
const USER_KEY = 'auth/user.json';
export const SESSION_COOKIE = 'is_session';
export const SESSION_DAYS = 30;
export const MIN_PASSWORD = 12;

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const N = 32768;
  const key = await scrypt(password, salt, 64, { N, r: 8, p: 1, maxmem: 96 * 1024 * 1024 });
  return `scrypt$${N}$8$1$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false;
  const [alg, n, r, p, salt, hash] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hash, 'base64');
  const key = await scrypt(password, Buffer.from(salt, 'base64'), expected.length, { N: Number(n), r: Number(r), p: Number(p), maxmem: 96 * 1024 * 1024 });
  return expected.length === key.length && timingSafeEqual(expected, key);
}

const B32 = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newRecoveryCodes(n = 10) {
  return Array.from({ length: n }, () => {
    const b = randomBytes(12);
    const chars = Array.from(b, (x) => B32[x % B32.length]).join('');
    return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
  });
}

const normCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function hashCode(code, salt) {
  return createHash('sha256').update(`${salt}:${normCode(code)}`).digest('base64');
}

export function validPassword(pw) {
  if (typeof pw !== 'string' || pw.length < MIN_PASSWORD) throw fail(`Kies een wachtwoord van minimaal ${MIN_PASSWORD} tekens.`);
  if (pw.length > 256) throw fail('Dit wachtwoord is te lang.');
  return pw;
}

export function validEmail(email) {
  const e = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(e)) throw fail('Vul een geldig e-mailadres in.');
  return e;
}

const sameSecret = (a, b) => {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length > 0 && x.length === y.length && timingSafeEqual(x, y);
};

export function createAuth(storage, { appSecret, setupToken, now = () => Date.now() }) {
  if (!appSecret || appSecret.length < 32) throw new Error('APP_SECRET ontbreekt of is korter dan 32 tekens.');
  let cache = null;
  const loadUser = async () => (cache ??= await getJson(storage, USER_KEY, null));
  const saveUser = async (u) => {
    await putJson(storage, USER_KEY, u);
    cache = u;
  };

  const sign = (payload) => createHmac('sha256', appSecret).update(payload).digest('base64url');

  function makeCookieValue(user) {
    const payload = Buffer.from(JSON.stringify({ e: user.email, v: user.sessionVersion, x: now() + SESSION_DAYS * 86400_000 })).toString('base64url');
    return `${payload}.${sign(payload)}`;
  }

  async function sessionFrom(cookieHeader) {
    const raw = String(cookieHeader || '')
      .split(';')
      .map((s) => s.trim())
      .find((s) => s.startsWith(`${SESSION_COOKIE}=`));
    if (!raw) return null;
    const value = raw.slice(SESSION_COOKIE.length + 1);
    const [payload, sig] = value.split('.');
    if (!payload || !sig || !sameSecret(sig, sign(payload))) return null;
    let data;
    try {
      data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    } catch {
      return null;
    }
    const user = await loadUser();
    if (!user || data.e !== user.email || data.v !== user.sessionVersion || !(data.x > now())) return null;
    return { email: user.email, expires: data.x };
  }

  async function setupAccount({ token, email, password }) {
    if (await loadUser()) throw fail('Er is al een account. Log in of gebruik een herstelcode.', 409);
    if (!setupToken) throw fail('Eerste installatie is niet mogelijk: SETUP_TOKEN ontbreekt in de serverinstellingen.', 503);
    if (!sameSecret(token, setupToken)) throw fail('De installatiecode klopt niet.', 403);
    const codes = newRecoveryCodes();
    const salt = randomBytes(12).toString('base64');
    const user = { email: validEmail(email), passwordHash: await hashPassword(validPassword(password)), recovery: { salt, codes: codes.map((c) => hashCode(c, salt)) }, sessionVersion: 1, createdAt: new Date(now()).toISOString() };
    await saveUser(user);
    return { user, recoveryCodes: codes };
  }

  async function login({ email, password }) {
    const user = await loadUser();
    // Altijd een wachtwoordcontrole uitvoeren, ook als het e-mailadres niet klopt (gelijke tijd).
    const ok = await verifyPassword(String(password || ''), user?.passwordHash ?? 'scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAA');
    if (!user || !ok || String(email || '').trim().toLowerCase() !== user.email) throw fail('E-mailadres of wachtwoord klopt niet.', 401);
    return user;
  }

  async function recover({ email, code, newPassword, token }) {
    const user = await loadUser();
    if (!user) throw fail('Er is nog geen account.', 404);
    validPassword(newPassword);
    if (String(email || '').trim().toLowerCase() !== user.email) throw fail('E-mailadres of herstelcode klopt niet.', 401);
    if (token) {
      if (!setupToken || !sameSecret(token, setupToken)) throw fail('De installatiecode klopt niet.', 403);
    } else {
      const h = hashCode(code, user.recovery.salt);
      const idx = user.recovery.codes.findIndex((c) => sameSecret(c, h));
      if (idx < 0) throw fail('E-mailadres of herstelcode klopt niet.', 401);
      user.recovery.codes.splice(idx, 1);
    }
    user.passwordHash = await hashPassword(newPassword);
    user.sessionVersion += 1;
    await saveUser(user);
    return { user, remainingCodes: user.recovery.codes.length };
  }

  async function changePassword({ current, next }) {
    const user = await loadUser();
    if (!user || !(await verifyPassword(String(current || ''), user.passwordHash))) throw fail('Je huidige wachtwoord klopt niet.', 401);
    user.passwordHash = await hashPassword(validPassword(next));
    user.sessionVersion += 1;
    await saveUser(user);
    return user;
  }

  async function regenerateCodes({ password }) {
    const user = await loadUser();
    if (!user || !(await verifyPassword(String(password || ''), user.passwordHash))) throw fail('Je wachtwoord klopt niet.', 401);
    const codes = newRecoveryCodes();
    user.recovery = { salt: randomBytes(12).toString('base64'), codes: [] };
    user.recovery.codes = codes.map((c) => hashCode(c, user.recovery.salt));
    await saveUser(user);
    return codes;
  }

  async function logoutEverywhere() {
    const user = await loadUser();
    if (!user) return null;
    user.sessionVersion += 1;
    await saveUser(user);
    return user;
  }

  async function state(cookieHeader) {
    const user = await loadUser();
    const s = user ? await sessionFrom(cookieHeader) : null;
    return { setupNeeded: !user, setupPossible: !!setupToken, loggedIn: !!s, email: s?.email ?? null, recoveryCodesLeft: s ? user.recovery.codes.length : undefined };
  }

  return { loadUser, sessionFrom, makeCookieValue, setupAccount, login, recover, changePassword, regenerateCodes, logoutEverywhere, state };
}

export function sessionCookie(value, secure, maxAgeSeconds = SESSION_DAYS * 86400) {
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure ? '; Secure' : ''}`;
}

export function clearCookie(secure) {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure ? '; Secure' : ''}`;
}

/** Eenvoudige rate limiter in het geheugen (één serverproces). */
export function rateLimiter({ max, windowMs, now = () => Date.now() }) {
  const hits = new Map();
  return {
    take(key) {
      const t = now();
      let h = hits.get(key);
      if (!h || h.reset <= t) {
        h = { count: 0, reset: t + windowMs };
        hits.set(key, h);
      }
      h.count += 1;
      if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset <= t) hits.delete(k);
      return { ok: h.count <= max, retryAfter: Math.ceil((h.reset - t) / 1000) };
    },
  };
}
