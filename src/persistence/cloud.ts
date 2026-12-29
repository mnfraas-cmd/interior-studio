/**
 * Online opslag (fase 9). Als de app vanaf de online server draait, gaan projecten, bibliotheken,
 * instellingen en bestanden via de API naar de serveropslag. IndexedDB blijft als snelle lokale
 * cache voor bestanden. In de lokale versie (Mac, artifact) wordt deze module niet gebruikt.
 */
import type { Project } from '../model/types';

let cloud = false;
export const isCloud = () => cloud;
export function setCloudMode(on: boolean) {
  cloud = on;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** Wordt aangeroepen als de sessie verlopen is (de app toont dan het inlogscherm). */
let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}

export async function api<T = unknown>(path: string, init: RequestInit & { json?: unknown; raw?: boolean } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('x-interior-studio', '1');
  let body = init.body;
  if (init.json !== undefined) {
    headers.set('content-type', 'application/json');
    body = JSON.stringify(init.json);
  }
  let res: Response;
  try {
    res = await fetch(path, { ...init, body, headers, credentials: 'same-origin' });
  } catch {
    throw new ApiError('Geen verbinding met de server. Controleer je internetverbinding.', 0);
  }
  if (init.raw && res.ok) return res as unknown as T;
  const text = await res.text();
  let j: Record<string, unknown> = {};
  try {
    j = text ? JSON.parse(text) : {};
  } catch {
    j = {};
  }
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/api/auth/')) onUnauthorized?.();
    throw new ApiError(typeof j.error === 'string' ? j.error : `Serverfout (${res.status})`, res.status, j);
  }
  return j as T;
}

// ---------------- Inloggen ----------------

export interface AuthState {
  mode: 'cloud';
  version: string;
  setupNeeded: boolean;
  setupPossible: boolean;
  loggedIn: boolean;
  email: string | null;
  recoveryCodesLeft?: number;
}

/** Vraagt de server of dit de online versie is. Geeft null in de lokale versie. */
export async function detectCloud(): Promise<AuthState | null> {
  try {
    const res = await fetch('/api/auth/state', { headers: { 'x-interior-studio': '1' }, credentials: 'same-origin' });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('application/json')) return null;
    const j = (await res.json()) as AuthState;
    return j && j.mode === 'cloud' ? j : null;
  } catch {
    return null;
  }
}

export const authApi = {
  state: () => api<AuthState>('/api/auth/state'),
  setup: (token: string, email: string, password: string) => api<{ recoveryCodes: string[] }>('/api/auth/setup', { method: 'POST', json: { token, email, password } }),
  login: (email: string, password: string) => api<{ email: string }>('/api/auth/login', { method: 'POST', json: { email, password } }),
  recover: (email: string, code: string, newPassword: string, token?: string) => api<{ remainingCodes: number }>('/api/auth/recover', { method: 'POST', json: { email, code, newPassword, token } }),
  logout: () => api('/api/auth/logout', { method: 'POST', json: {} }),
  logoutAll: () => api('/api/auth/logout-all', { method: 'POST', json: {} }),
  changePassword: (current: string, next: string) => api('/api/auth/password', { method: 'POST', json: { current, next } }),
  recoveryCodes: (password: string) => api<{ recoveryCodes: string[] }>('/api/auth/recovery-codes', { method: 'POST', json: { password } }),
};

// ---------------- Projecten ----------------

/** Laatst bekende serverversie per project, voor conflictdetectie tussen apparaten. */
const known = new Map<string, string>();

export class ConflictError extends Error {
  constructor(public serverUpdatedAt: string) {
    super('Dit project is intussen op een ander apparaat opgeslagen.');
  }
}

export async function cloudListProjects() {
  return api<{ id: string; name: string; updatedAt: string }[]>('/api/projects');
}

export async function cloudLoadProject(id: string): Promise<Project | null> {
  try {
    const p = await api<Project>(`/api/projects/${encodeURIComponent(id)}`);
    if (p.updatedAt) known.set(id, p.updatedAt);
    return p;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

export async function cloudSaveProject(project: Project, opts: { force?: boolean; snapshot?: boolean } = {}): Promise<string> {
  const base = known.get(project.id);
  try {
    const r = await api<{ savedAt: string }>(`/api/projects/${encodeURIComponent(project.id)}`, {
      method: 'PUT',
      json: project,
      headers: { ...(base ? { 'x-base-updated-at': base } : {}), ...(opts.force ? { 'x-force': '1' } : {}), ...(opts.snapshot ? { 'x-snapshot': '1' } : {}) },
    });
    known.set(project.id, r.savedAt);
    return r.savedAt;
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) throw new ConflictError(String(e.body.serverUpdatedAt ?? ''));
    throw e;
  }
}

export async function cloudDeleteProject(id: string) {
  await api(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
  known.delete(id);
}

export const cloudVersions = {
  list: (id: string) => api<{ id: string; savedAt: string; size: number }[]>(`/api/projects/${encodeURIComponent(id)}/versions`),
  get: (id: string, v: string) => api<{ savedAt: string; reason: string; project: Project }>(`/api/projects/${encodeURIComponent(id)}/versions/${encodeURIComponent(v)}`),
};

export const cloudTrash = {
  list: () => api<{ key: string; id: string; name: string; deletedAt: string }[]>('/api/trash'),
  restore: (key: string) => api<{ id: string }>('/api/trash/restore', { method: 'POST', json: { key } }),
};

// ---------------- Bibliotheken ----------------

export type LibraryKind = 'products' | 'materials' | 'collections';
export const cloudLibrary = {
  list: <T>(kind: LibraryKind) => api<T[]>(`/api/library/${kind}`),
  put: (kind: LibraryKind, item: { id: string }) => api(`/api/library/${kind}/${encodeURIComponent(item.id)}`, { method: 'PUT', json: item }),
  remove: (kind: LibraryKind, id: string) => api(`/api/library/${kind}/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

// ---------------- Bestanden ----------------

export interface CloudAssetMeta {
  id: string;
  projectId: string;
  kind: string;
  mimeType: string;
  name: string;
  createdAt: string;
  bytes?: number;
}

const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const unb64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));

export async function cloudPutAsset(meta: Omit<CloudAssetMeta, 'bytes'>, blob: Blob): Promise<void> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await api(`/api/assets/${encodeURIComponent(meta.id)}`, { method: 'PUT', body: blob, headers: { 'x-asset-meta': b64(JSON.stringify(meta)), 'content-type': 'application/octet-stream' } });
      return;
    } catch (e) {
      lastError = e;
      if (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 429) break;
      await new Promise((r) => setTimeout(r, 800 * 2 ** attempt));
    }
  }
  throw lastError;
}

export async function cloudGetAsset(id: string): Promise<{ meta: CloudAssetMeta; blob: Blob } | null> {
  let res: Response;
  try {
    res = await api<Response>(`/api/assets/${encodeURIComponent(id)}`, { raw: true });
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
  const meta = JSON.parse(unb64(res.headers.get('x-asset-meta') ?? 'e30=')) as CloudAssetMeta;
  const buf = await res.arrayBuffer();
  return { meta, blob: new Blob([buf], { type: meta.mimeType || 'application/octet-stream' }) };
}

// ---------------- Instellingen ----------------

const SETTING_PREFIX = 'interior-studio';
let settingsTimer: ReturnType<typeof setTimeout> | null = null;
const pending: Record<string, string | null> = {};

/** Haalt de instellingen van de server op en zet ze in localStorage, vóór de app start. */
export async function pullSettings(): Promise<void> {
  try {
    const s = await api<Record<string, string>>('/api/settings');
    for (const [k, v] of Object.entries(s)) if (k.startsWith(SETTING_PREFIX)) localStorage.setItem(k, v);
  } catch {
    /* zonder instellingen werkt de app ook */
  }
}

function flushSettings() {
  settingsTimer = null;
  const patch = { ...pending };
  for (const k of Object.keys(pending)) delete pending[k];
  if (Object.keys(patch).length) void api('/api/settings', { method: 'PUT', json: patch }).catch(() => Object.assign(pending, patch));
}

/** Stuurt wijzigingen in de eigen instellingen (localStorage-sleutels van de app) door naar de server. */
export function syncSettings(): void {
  const proto = Storage.prototype;
  const setItem = proto.setItem;
  const removeItem = proto.removeItem;
  const queue = (k: string, v: string | null) => {
    if (!k.startsWith(SETTING_PREFIX)) return;
    pending[k] = v;
    if (settingsTimer) clearTimeout(settingsTimer);
    settingsTimer = setTimeout(flushSettings, 1500);
  };
  proto.setItem = function (this: Storage, k: string, v: string) {
    setItem.call(this, k, v);
    if (this === window.localStorage) queue(k, v);
  };
  proto.removeItem = function (this: Storage, k: string) {
    removeItem.call(this, k);
    if (this === window.localStorage) queue(k, null);
  };
  window.addEventListener('pagehide', () => {
    if (!Object.keys(pending).length) return;
    // Laatste wijzigingen nog meesturen bij sluiten.
    void fetch('/api/settings', { method: 'PUT', keepalive: true, headers: { 'content-type': 'application/json', 'x-interior-studio': '1' }, body: JSON.stringify(pending) });
  });
}

export const cloudStorageInfo = () => api<{ totalBytes: number; assetsBytes: number; versionsBytes: number; trashBytes: number; objects: number; driver: string }>('/api/storage');
export const cloudGc = (keep: string[], dryRun = false) => api<{ removed: number; bytes: number }>('/api/maintenance/gc', { method: 'POST', json: { keep, dryRun } });
