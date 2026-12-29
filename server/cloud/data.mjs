/**
 * Gegevens van de online versie (fase 9): projecten met versiegeschiedenis en prullenbak,
 * bibliotheken, instellingen en bestanden. Alles staat als objecten in de opslag (zie storage.mjs).
 *
 * Indeling van de opslag:
 *   projects/<id>/current.json      het project zoals het nu is
 *   projects/<id>/meta.json         { id, name, updatedAt } voor de projectlijst
 *   versions/<id>/<tijd>.json       eerdere versies (automatisch, zie VERSION_EVERY_MS)
 *   trash/<id>/<tijd>.json          verwijderde projecten (30 dagen terug te zetten)
 *   library/products.json           productbibliotheek { id: product }
 *   library/materials.json          materialenbibliotheek
 *   library/collections.json        collecties
 *   settings/app.json               instellingen van de app (weergave, AI-voorkeuren; geen sleutels)
 *   assets/<id>.bin + .json         bestanden en hun gegevens
 */
import { getJson, putJson } from './storage.mjs';

export const VERSION_EVERY_MS = 10 * 60 * 1000;
export const KEEP_RECENT_VERSIONS = 40;
export const KEEP_DAYS = 30;
export const ID_RE = /^[a-zA-Z0-9_-]{1,100}$/;
export const LIBRARY_KINDS = { products: 'library/products.json', materials: 'library/materials.json', collections: 'library/collections.json' };

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
export const checkId = (id) => {
  if (typeof id !== 'string' || !ID_RE.test(id)) throw fail('Ongeldig id');
  return id;
};
const stamp = (iso) => iso.replace(/[:.]/g, '-');

/** Eén schrijver tegelijk per sleutel (één serverproces), zodat lezen-wijzigen-schrijven veilig is. */
export function keyedMutex() {
  const tails = new Map();
  return async (key, fn) => {
    const prev = tails.get(key) ?? Promise.resolve();
    let release;
    const next = new Promise((r) => (release = r));
    tails.set(key, prev.then(() => next));
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (tails.get(key) === next) tails.delete(key);
    }
  };
}

/** Alle bestands-id's waar een project naar verwijst. */
export function projectAssetIds(project) {
  return (project?.assets ?? []).map((a) => a.id).filter((x) => typeof x === 'string');
}

/** Bestands-id's van een bibliotheekitem (product of materiaal), zonder het model te kennen. */
export function itemAssetIds(item) {
  const out = new Set();
  const walk = (v, depth) => {
    if (!v || depth > 6) return;
    if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1));
    if (typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        if ((k === 'assetId' || k === 'sourceAssetId') && typeof x === 'string') out.add(x);
        else walk(x, depth + 1);
      }
    }
  };
  walk(item, 0);
  return [...out];
}

export function createData(storage) {
  const lock = keyedMutex();

  // ---------- projecten ----------
  async function listProjects() {
    const metas = (await storage.list('projects/')).filter((o) => o.key.endsWith('/meta.json'));
    const out = await Promise.all(metas.map((m) => getJson(storage, m.key, null)));
    return out.filter(Boolean).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }

  const getProject = (id) => getJson(storage, `projects/${checkId(id)}/current.json`, null);

  async function snapshot(id, project, reason) {
    const at = new Date().toISOString();
    await putJson(storage, `versions/${id}/${stamp(at)}.json`, { savedAt: at, reason, project });
    await pruneVersions(id);
  }

  async function pruneVersions(id) {
    const all = (await storage.list(`versions/${id}/`)).sort((a, b) => b.key.localeCompare(a.key));
    const cutoff = Date.now() - KEEP_DAYS * 86400_000;
    const days = new Set();
    for (const [i, v] of all.entries()) {
      const t = Date.parse(v.modified) || Date.now();
      const day = (v.modified || '').slice(0, 10);
      const keep = i < KEEP_RECENT_VERSIONS || (t > cutoff && !days.has(day));
      days.add(day);
      if (!keep) await storage.delete(v.key);
    }
  }

  async function listVersions(id) {
    checkId(id);
    const all = await storage.list(`versions/${id}/`);
    return all
      .map((v) => ({ id: v.key.split('/').pop().replace(/\.json$/, ''), savedAt: v.modified, size: v.size }))
      .sort((a, b) => b.id.localeCompare(a.id));
  }

  async function getVersion(id, versionId) {
    checkId(id);
    if (!/^[0-9TZ-]{10,40}$/.test(versionId)) throw fail('Ongeldige versie');
    return getJson(storage, `versions/${id}/${versionId}.json`, null);
  }

  /**
   * Slaat een project op. `baseUpdatedAt`: de versie waarop de wijziging voortbouwt. Is het project
   * intussen op een ander apparaat opgeslagen, dan volgt 409 (tenzij `force`): niets gaat verloren,
   * want bij overschrijven wordt de vorige versie eerst als versie bewaard.
   */
  async function saveProject(id, project, { baseUpdatedAt = null, force = false, snapshotFirst = false } = {}) {
    checkId(id);
    if (!project || typeof project !== 'object' || project.id !== id) throw fail('Project en id komen niet overeen');
    if (typeof project.name !== 'string') throw fail('Project zonder naam');
    return lock(`project:${id}`, async () => {
      const current = await getJson(storage, `projects/${id}/meta.json`, null);
      if (current && baseUpdatedAt && current.updatedAt !== baseUpdatedAt && !force) {
        throw Object.assign(fail('Dit project is intussen op een ander apparaat opgeslagen.', 409), { serverUpdatedAt: current.updatedAt });
      }
      const savedAt = new Date().toISOString();
      const data = { ...project, updatedAt: savedAt };
      if (current) {
        const versions = await storage.list(`versions/${id}/`);
        const last = versions.map((v) => Date.parse(v.modified) || 0).reduce((a, b) => Math.max(a, b), 0);
        const conflict = current.updatedAt !== baseUpdatedAt && baseUpdatedAt !== null;
        if (snapshotFirst || conflict || Date.now() - last > VERSION_EVERY_MS) {
          const prev = await getProject(id);
          if (prev) await snapshot(id, prev, snapshotFirst ? 'voor terugzetten of herstellen' : conflict ? 'voor overschrijven vanaf een ander apparaat' : 'automatisch');
        }
      }
      await putJson(storage, `projects/${id}/current.json`, data);
      await putJson(storage, `projects/${id}/meta.json`, { id, name: project.name, updatedAt: savedAt });
      return savedAt;
    });
  }

  async function deleteProject(id) {
    checkId(id);
    return lock(`project:${id}`, async () => {
      const p = await getProject(id);
      if (!p) return false;
      const at = new Date().toISOString();
      await putJson(storage, `trash/${id}/${stamp(at)}.json`, { deletedAt: at, project: p });
      await storage.delete(`projects/${id}/current.json`);
      await storage.delete(`projects/${id}/meta.json`);
      return true;
    });
  }

  async function listTrash() {
    const all = await storage.list('trash/');
    const cutoff = Date.now() - KEEP_DAYS * 86400_000;
    const out = [];
    for (const o of all) {
      if ((Date.parse(o.modified) || Date.now()) < cutoff) {
        await storage.delete(o.key);
        continue;
      }
      const j = await getJson(storage, o.key, null);
      if (j?.project) out.push({ key: o.key.slice('trash/'.length).replace(/\.json$/, ''), id: j.project.id, name: j.project.name, deletedAt: j.deletedAt });
    }
    return out.sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)));
  }

  async function restoreTrash(key) {
    if (!/^[a-zA-Z0-9_-]{1,100}\/[0-9TZ-]{10,40}$/.test(key)) throw fail('Ongeldig item');
    const j = await getJson(storage, `trash/${key}.json`, null);
    if (!j?.project) throw fail('Niet gevonden', 404);
    const p = j.project;
    if (await getProject(p.id)) p.id = `${p.id}-hersteld-${Date.now().toString(36)}`;
    await saveProject(p.id, p, { force: true });
    await storage.delete(`trash/${key}.json`);
    return { id: p.id };
  }

  // ---------- bibliotheken ----------
  const libKey = (kind) => {
    const k = LIBRARY_KINDS[kind];
    if (!k) throw fail('Onbekende bibliotheek', 404);
    return k;
  };
  async function listLibrary(kind) {
    return Object.values((await getJson(storage, libKey(kind), {})) ?? {});
  }
  async function putLibraryItem(kind, id, item) {
    checkId(id);
    if (!item || item.id !== id) throw fail('Item en id komen niet overeen');
    const key = libKey(kind);
    await lock(key, async () => {
      const all = (await getJson(storage, key, {})) ?? {};
      all[id] = item;
      await putJson(storage, key, all);
    });
  }
  async function deleteLibraryItem(kind, id) {
    checkId(id);
    const key = libKey(kind);
    await lock(key, async () => {
      const all = (await getJson(storage, key, {})) ?? {};
      delete all[id];
      await putJson(storage, key, all);
    });
  }

  // ---------- instellingen ----------
  const SETTINGS = 'settings/app.json';
  const getSettings = async () => (await getJson(storage, SETTINGS, {})) ?? {};
  async function putSettings(patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw fail('Ongeldige instellingen');
    return lock(SETTINGS, async () => {
      const s = await getSettings();
      for (const [k, v] of Object.entries(patch)) {
        if (!/^interior-studio[a-zA-Z0-9._-]{0,80}$/.test(k)) continue;
        if (v === null) delete s[k];
        else if (typeof v === 'string' && v.length <= 200_000) s[k] = v;
      }
      await putJson(storage, SETTINGS, s);
      return s;
    });
  }

  // ---------- bestanden ----------
  const assetMetaKey = (id) => `assets/${checkId(id)}.json`;
  const assetBinKey = (id) => `assets/${checkId(id)}.bin`;
  const getAssetMeta = (id) => getJson(storage, assetMetaKey(id), null);
  async function putAsset(id, meta, readable, size) {
    checkId(id);
    if (await storage.head(assetBinKey(id))) return { existed: true };
    const clean = {
      id,
      projectId: String(meta?.projectId ?? '').slice(0, 100),
      kind: String(meta?.kind ?? 'image').slice(0, 30),
      mimeType: /^[a-z0-9.+-]{1,40}\/[a-z0-9.+-]{1,80}$/i.test(meta?.mimeType ?? '') ? meta.mimeType : 'application/octet-stream',
      name: String(meta?.name ?? id).replace(/[\u0000-\u001f]/g, '').slice(0, 200),
      createdAt: typeof meta?.createdAt === 'string' ? meta.createdAt.slice(0, 40) : new Date().toISOString(),
      bytes: size,
    };
    await storage.putStream(assetBinKey(id), readable, size);
    await putJson(storage, assetMetaKey(id), clean);
    return { existed: false };
  }
  const getAssetStream = (id) => storage.getStream(assetBinKey(id));

  /** Alles waar nog iets naar verwijst: projecten, versies, prullenbak en bibliotheken. */
  async function referencedAssets() {
    const used = new Set();
    for (const prefix of ['projects/', 'versions/', 'trash/']) {
      for (const o of (await storage.list(prefix)).filter((x) => x.key.endsWith('.json') && !x.key.endsWith('meta.json'))) {
        const j = await getJson(storage, o.key, null);
        for (const id of projectAssetIds(j?.project ?? j)) used.add(id);
      }
    }
    for (const kind of Object.keys(LIBRARY_KINDS)) for (const item of await listLibrary(kind)) for (const id of itemAssetIds(item)) used.add(id);
    return used;
  }

  /** Verwijdert bestanden waar niets meer naar verwijst en die ouder zijn dan `minAgeDays`. */
  async function collectGarbage({ keep = [], minAgeDays = 7, dryRun = false } = {}) {
    const used = await referencedAssets();
    for (const k of keep) used.add(k);
    const cutoff = Date.now() - minAgeDays * 86400_000;
    let removed = 0;
    let bytes = 0;
    for (const o of await storage.list('assets/')) {
      if (!o.key.endsWith('.bin')) continue;
      const id = o.key.slice('assets/'.length, -4);
      if (used.has(id) || (Date.parse(o.modified) || Date.now()) > cutoff) continue;
      removed += 1;
      bytes += o.size;
      if (!dryRun) {
        await storage.delete(o.key);
        await storage.delete(`assets/${id}.json`);
      }
    }
    return { removed, bytes };
  }

  async function usageSummary() {
    const all = await storage.list('');
    const sum = (p) => all.filter((o) => o.key.startsWith(p)).reduce((s, o) => s + o.size, 0);
    return { totalBytes: all.reduce((s, o) => s + o.size, 0), assetsBytes: sum('assets/'), projectsBytes: sum('projects/'), versionsBytes: sum('versions/'), trashBytes: sum('trash/'), objects: all.length };
  }

  return {
    listProjects,
    getProject,
    saveProject,
    deleteProject,
    listVersions,
    getVersion,
    listTrash,
    restoreTrash,
    listLibrary,
    putLibraryItem,
    deleteLibraryItem,
    getSettings,
    putSettings,
    getAssetMeta,
    putAsset,
    getAssetStream,
    collectGarbage,
    referencedAssets,
    usageSummary,
  };
}
