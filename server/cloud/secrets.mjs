/**
 * Versleutelde opslag van AI-sleutels voor de online versie (fase 9).
 * AES-256-GCM met een sleutel die uit APP_SECRET wordt afgeleid (HKDF-SHA256). In de opslag staat
 * alleen versleutelde tekst; zonder APP_SECRET (alleen in de serverinstellingen) is die onleesbaar.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

const KEY = 'secrets/ai-keys.json';

export function encryptJson(obj, appSecret) {
  const key = Buffer.from(hkdfSync('sha256', appSecret, 'interior-studio', 'ai-keys-v1', 32));
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') });
}

export function decryptJson(text, appSecret) {
  const j = JSON.parse(text);
  const key = Buffer.from(hkdfSync('sha256', appSecret, 'interior-studio', 'ai-keys-v1', 32));
  const d = createDecipheriv('aes-256-gcm', key, Buffer.from(j.iv, 'base64'));
  d.setAuthTag(Buffer.from(j.tag, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(j.data, 'base64')), d.final()]).toString('utf8'));
}

/** Backend voor keyStore.mjs: lezen en schrijven van alle sleutels als één versleuteld object. */
export function encryptedSecretBackend(storage, appSecret) {
  return {
    kind: 'cloud',
    async read() {
      const buf = await storage.get(KEY);
      if (!buf) return {};
      try {
        return decryptJson(buf.toString('utf8'), appSecret);
      } catch {
        // Andere APP_SECRET of beschadigd: sleutels opnieuw invoeren.
        return {};
      }
    },
    async write(obj) {
      await storage.put(KEY, Buffer.from(encryptJson(obj, appSecret)));
    },
  };
}

/** Gebruikslogboek per maand in de opslag (backend voor ai.mjs). */
export function storageUsageBackend(storage, lock) {
  const keyFor = (d) => `logs/ai-usage-${d.toISOString().slice(0, 7)}.json`;
  return {
    async append(entry) {
      const key = keyFor(new Date());
      await lock(key, async () => {
        const buf = await storage.get(key);
        const list = buf ? JSON.parse(buf.toString('utf8')) : [];
        list.push(entry);
        await storage.put(key, Buffer.from(JSON.stringify(list.slice(-5000))));
      });
    },
    async read(limit = 500) {
      const keys = (await storage.list('logs/ai-usage-')).map((o) => o.key).sort().reverse().slice(0, 3);
      const out = [];
      for (const k of keys) {
        const buf = await storage.get(k);
        if (buf) out.push(...JSON.parse(buf.toString('utf8')).reverse());
        if (out.length >= limit) break;
      }
      return out.slice(0, limit);
    },
  };
}
