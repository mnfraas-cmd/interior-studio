/**
 * Opslag voor de online versie (fase 9).
 *
 * Twee uitwisselbare drivers met dezelfde vorm:
 * - `s3`: S3-compatibele objectopslag (Railway Storage Bucket, of elke andere S3-dienst).
 *   Instellen met BUCKET, ENDPOINT, REGION, ACCESS_KEY_ID, SECRET_ACCESS_KEY (de namen die
 *   Railway automatisch aan een service geeft). Optioneel S3_PATH_STYLE=0 voor virtual-hosted URL's.
 * - `fs`: een map op schijf (STORAGE_DIR), voor ontwikkelen en testen.
 *
 * Alles wordt als object onder een sleutel bewaard (geen aparte database nodig): JSON voor
 * projecten, bibliotheken en instellingen; binaire bestanden voor foto's, texturen en 3D-modellen.
 */
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { AwsClient } from 'aws4fetch';

/** Sleutels: alleen veilige tekens, geen lege delen of '..'. */
export function assertKey(key) {
  if (typeof key !== 'string' || !/^[a-zA-Z0-9._/-]{1,400}$/.test(key) || key.split('/').some((p) => !p || p === '.' || p === '..')) {
    throw Object.assign(new Error('Ongeldige opslagsleutel'), { status: 400 });
  }
  return key;
}

// ---------------- Map op schijf ----------------

export function fsStorage(root) {
  const file = (key) => join(root, ...assertKey(key).split('/'));
  return {
    kind: 'fs',
    async get(key) {
      try {
        return await readFile(file(key));
      } catch (e) {
        if (e.code === 'ENOENT') return null;
        throw e;
      }
    },
    async put(key, data) {
      const f = file(key);
      await mkdir(dirname(f), { recursive: true });
      const tmp = `${f}.${process.pid}.${Date.now()}.tmp`;
      await writeFile(tmp, data);
      await rename(tmp, f);
    },
    async head(key) {
      const s = await stat(file(key)).catch(() => null);
      return s && s.isFile() ? { size: s.size } : null;
    },
    async getStream(key) {
      const s = await this.head(key);
      return s ? { stream: createReadStream(file(key)), size: s.size } : null;
    },
    async putStream(key, readable, size) {
      const f = file(key);
      await mkdir(dirname(f), { recursive: true });
      const tmp = `${f}.${process.pid}.${Date.now()}.tmp`;
      await pipeline(readable, createWriteStream(tmp));
      const s = await stat(tmp);
      if (size != null && s.size !== size) {
        await rm(tmp, { force: true });
        throw Object.assign(new Error('Upload onvolledig'), { status: 400 });
      }
      await rename(tmp, f);
      return s.size;
    },
    async delete(key) {
      await rm(file(key), { force: true });
    },
    async list(prefix) {
      const base = join(root, ...prefix.split('/').filter(Boolean));
      const out = [];
      const walk = async (dir) => {
        const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
        for (const e of entries) {
          const p = join(dir, e.name);
          if (e.isDirectory()) await walk(p);
          else if (!e.name.endsWith('.tmp')) {
            const s = await stat(p);
            out.push({ key: relative(root, p).split(sep).join('/'), size: s.size, modified: s.mtime.toISOString() });
          }
        }
      };
      // prefix kan op een deel van een naam eindigen: loop dan door de bovenliggende map.
      const parent = prefix.endsWith('/') ? base : dirname(base);
      await walk(parent);
      return out.filter((o) => o.key.startsWith(prefix)).sort((a, b) => a.key.localeCompare(b.key));
    },
  };
}

// ---------------- S3-compatibel ----------------

const xmlValues = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => m[1]);
const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

export function s3Storage({ endpoint, bucket, region = 'auto', accessKeyId, secretAccessKey, pathStyle = true }) {
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) throw new Error('S3-opslag: BUCKET, ENDPOINT, ACCESS_KEY_ID en SECRET_ACCESS_KEY zijn nodig.');
  const aws = new AwsClient({ accessKeyId, secretAccessKey, service: 's3', region: region || 'auto' });
  const ep = new URL(endpoint.startsWith('http') ? endpoint : `https://${endpoint}`);
  const base = pathStyle ? `${ep.origin}/${bucket}` : `${ep.protocol}//${bucket}.${ep.host}`;
  const objUrl = (key) => `${base}/${assertKey(key).split('/').map(encodeURIComponent).join('/')}`;
  const call = async (url, init = {}, body) => {
    const signed = await aws.sign(url, { method: init.method || 'GET', headers: init.headers || {} });
    const res = await fetch(signed.url, { method: signed.method, headers: signed.headers, body, duplex: body ? 'half' : undefined });
    return res;
  };
  const failOn = async (res, what) => {
    if (res.ok) return;
    const text = await res.text().catch(() => '');
    throw Object.assign(new Error(`Opslag: ${what} mislukt (${res.status}) ${xmlValues(text, 'Code')[0] ?? ''}`.trim()), { status: 502 });
  };
  return {
    kind: 's3',
    async get(key) {
      const res = await call(objUrl(key));
      if (res.status === 404) return null;
      await failOn(res, 'lezen');
      return Buffer.from(await res.arrayBuffer());
    },
    async put(key, data) {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
      const res = await call(objUrl(key), { method: 'PUT', headers: { 'content-length': String(buf.length) } }, buf);
      await failOn(res, 'opslaan');
    },
    async head(key) {
      const res = await call(objUrl(key), { method: 'HEAD' });
      if (res.status === 404) return null;
      await failOn(res, 'controleren');
      return { size: Number(res.headers.get('content-length') || 0) };
    },
    async getStream(key) {
      const res = await call(objUrl(key));
      if (res.status === 404) return null;
      await failOn(res, 'lezen');
      return { stream: Readable.fromWeb(res.body), size: Number(res.headers.get('content-length') || 0) };
    },
    async putStream(key, readable, size) {
      if (size == null) throw Object.assign(new Error('Bestandsgrootte ontbreekt'), { status: 411 });
      const res = await call(objUrl(key), { method: 'PUT', headers: { 'content-length': String(size) } }, Readable.toWeb(readable));
      await failOn(res, 'uploaden');
      return size;
    },
    async delete(key) {
      const res = await call(objUrl(key), { method: 'DELETE' });
      if (res.status !== 404) await failOn(res, 'verwijderen');
    },
    async list(prefix) {
      const out = [];
      let token = null;
      do {
        const u = new URL(`${base}/`);
        u.searchParams.set('list-type', '2');
        u.searchParams.set('prefix', prefix);
        if (token) u.searchParams.set('continuation-token', token);
        const res = await call(u.href);
        await failOn(res, 'lijst ophalen');
        const xml = await res.text();
        for (const c of xmlValues(xml, 'Contents')) {
          out.push({ key: unxml(xmlValues(c, 'Key')[0] ?? ''), size: Number(xmlValues(c, 'Size')[0] ?? 0), modified: xmlValues(c, 'LastModified')[0] ?? '' });
        }
        token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? unxml(xmlValues(xml, 'NextContinuationToken')[0] ?? '') : null;
      } while (token);
      return out;
    },
  };
}

/** Kiest de driver uit de omgeving. */
export function storageFromEnv(env = process.env) {
  if (env.BUCKET && env.ENDPOINT) {
    return s3Storage({ endpoint: env.ENDPOINT, bucket: env.BUCKET, region: env.REGION, accessKeyId: env.ACCESS_KEY_ID, secretAccessKey: env.SECRET_ACCESS_KEY, pathStyle: env.S3_PATH_STYLE !== '0' });
  }
  return fsStorage(env.STORAGE_DIR || join(process.cwd(), 'data'));
}

// ---------------- JSON-hulpjes ----------------

export async function getJson(storage, key, fallback = null) {
  const buf = await storage.get(key);
  if (!buf) return fallback;
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    return fallback;
  }
}

export async function putJson(storage, key, value) {
  await storage.put(key, Buffer.from(JSON.stringify(value)));
}
