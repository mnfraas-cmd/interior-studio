/**
 * Browserkant van de AI-koppelingen. Praat alleen met de lokale server (/__ai), die de sleutel
 * toevoegt. Er is niets gesimuleerd: zonder sleutel of verbinding geeft elke functie een fout.
 */
import { useAiSettings } from './aiSettings';

export type AiProvider = 'openai' | 'anthropic' | 'replicate' | 'fal';
export const AI_PROVIDERS: { id: AiProvider; label: string; kind: 'llm' | 'jobs'; site: string; keyUrl: string; use: string }[] = [
  { id: 'openai', label: 'OpenAI', kind: 'llm', site: 'https://platform.openai.com', keyUrl: 'https://platform.openai.com/api-keys', use: 'Assistent, productherkenning, advies, productzoeken' },
  { id: 'anthropic', label: 'Anthropic', kind: 'llm', site: 'https://console.anthropic.com', keyUrl: 'https://console.anthropic.com/settings/keys', use: 'Assistent, productherkenning, advies, productzoeken' },
  { id: 'replicate', label: 'Replicate', kind: 'jobs', site: 'https://replicate.com', keyUrl: 'https://replicate.com/account/api-tokens', use: 'Foto naar 3D-model, fotorealistische visualisatie' },
  { id: 'fal', label: 'fal', kind: 'jobs', site: 'https://fal.ai', keyUrl: 'https://fal.ai/dashboard/keys', use: 'Foto naar 3D-model, fotorealistische visualisatie' },
];
export const providerLabel = (p: AiProvider) => AI_PROVIDERS.find((x) => x.id === p)?.label ?? p;

export class AiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const root = () => new URL('./__ai', document.baseURI).pathname;

async function api<T>(path: string, init: RequestInit = {}, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${root()}${path}`, { ...init, signal, headers: { 'x-interior-studio': '1', ...(init.body ? { 'content-type': 'application/json' } : {}), ...(init.headers ?? {}) } });
  } catch (e) {
    if (signal?.aborted) throw new AiError('Geannuleerd.', 499);
    throw new AiError('De lokale AI-server is niet bereikbaar. Start Interior Studio met “Start Interior Studio.command” (of npm run dev).', 0);
  }
  const type = res.headers.get('content-type') ?? '';
  if (!type.includes('application/json')) {
    if (res.status === 404 || type.includes('text/html')) throw new AiError('De lokale AI-server ontbreekt. Gebruik de gebouwde app met “Start Interior Studio.command” of npm run dev.', res.status);
    throw new AiError(`Onverwacht antwoord (${res.status}).`, res.status);
  }
  const j = await res.json();
  if (!res.ok) throw new AiError(j.error ?? `Fout ${res.status}`, res.status);
  return j as T;
}

export interface KeyStatus {
  providers: Record<AiProvider, { configured: boolean; source?: 'env' | 'keychain' | 'file' | 'cloud'; hint?: string }>;
  storage: 'keychain' | 'file' | 'cloud';
}

export const aiStatus = () => api<KeyStatus>('/status');
export const aiSetKey = (provider: AiProvider, key: string) => api<{ ok: boolean; storage: string; status: KeyStatus }>('/key', { method: 'POST', body: JSON.stringify({ provider, key }) });
export const aiDeleteKey = (provider: AiProvider) => api<{ ok: boolean; status: KeyStatus }>(`/key?provider=${provider}`, { method: 'DELETE' });
export const aiTest = (provider: AiProvider) => api<{ ok: boolean; detail: string; ms: number }>('/test', { method: 'POST', body: JSON.stringify({ provider }) });
export const aiModels = (provider: AiProvider) => api<{ models: { id: string; label: string }[] }>(`/models?provider=${provider}`).then((r) => r.models);
export const aiUsage = () => api<{ entries: UsageEntry[] }>('/usage').then((r) => r.entries);
export const aiSchema = (provider: AiProvider, model: string) => api<{ input: JsonSchema; output: unknown; description: string; url: string }>(`/schema?provider=${provider}&model=${encodeURIComponent(model)}`);
export const aiPrice = (provider: AiProvider, model: string) => api<{ price: { amount: number | null; unit: string | null; currency: string; source: string } | null }>(`/price?provider=${provider}&model=${encodeURIComponent(model)}`).then((r) => r.price);

export interface UsageEntry {
  ts: string;
  provider: AiProvider;
  kind: 'llm' | 'job';
  task: string;
  model?: string;
  status: string;
  inputTokens?: number | null;
  outputTokens?: number | null;
  seconds?: number | null;
  error?: string;
  webSearch?: boolean;
}

export interface JsonSchema {
  type?: string;
  properties?: Record<string, JsonSchema & { description?: string; default?: unknown; enum?: unknown[]; minimum?: number; maximum?: number }>;
  required?: string[];
  items?: JsonSchema;
  [k: string]: unknown;
}

// ---------------- Taalmodel ----------------

export type LlmContent = { type: 'text'; text: string } | { type: 'image'; mediaType: 'image/jpeg' | 'image/png' | 'image/webp'; data: string };
export interface LlmRequest {
  system?: string;
  messages: { role: 'user' | 'assistant'; content: LlmContent[] }[];
  output?: { name: string; description?: string; schema: JsonSchema };
  webSearch?: boolean;
  maxTokens?: number;
  task: string;
}
export interface LlmResult<T = unknown> {
  text: string;
  data: T | null;
  sources: { url: string; title: string }[];
  usage: { inputTokens: number | null; outputTokens: number | null };
  model: string;
}

/** Roept het taalmodel aan dat in de AI-instellingen voor de assistent is gekozen. */
export async function runLlm<T>(req: LlmRequest, signal?: AbortSignal): Promise<LlmResult<T>> {
  const s = useAiSettings.getState();
  if (!s.llm.provider || !s.llm.model) throw new AiError('Kies eerst een dienst en model voor de assistent in de AI-instellingen.', 412);
  return api<LlmResult<T>>('/llm', { method: 'POST', body: JSON.stringify({ ...req, provider: s.llm.provider, model: s.llm.model }) }, signal);
}

// ---------------- Opdrachten (Replicate, fal) ----------------

export type JobState = 'queued' | 'running' | 'succeeded' | 'failed' | 'canceled' | 'cancel-requested';
export interface JobRef {
  id: string;
  state: JobState;
  statusUrl?: string;
  responseUrl?: string;
  cancelUrl?: string;
}
export interface JobStatus {
  id: string;
  state: JobState;
  output?: unknown;
  error?: string | null;
  logs?: string;
  progress?: number | null;
  queuePosition?: number | null;
}

export const createJob = (provider: AiProvider, model: string, input: Record<string, unknown>, task: string) => api<JobRef>('/jobs', { method: 'POST', body: JSON.stringify({ provider, model, input, task }) });
export const jobStatus = (ref: JobRef) =>
  api<JobStatus>(`/jobs/status?id=${encodeURIComponent(ref.id)}${ref.statusUrl ? `&statusUrl=${encodeURIComponent(ref.statusUrl)}&responseUrl=${encodeURIComponent(ref.responseUrl ?? '')}&cancelUrl=${encodeURIComponent(ref.cancelUrl ?? '')}` : ''}`);
export const cancelJob = (ref: JobRef) => api<{ state: JobState }>('/jobs/cancel', { method: 'POST', body: JSON.stringify(ref) });

/** Volgt een opdracht tot hij klaar is. Annuleren via het signaal annuleert ook bij de dienst. */
export async function waitForJob(ref: JobRef, onUpdate: (s: JobStatus, seconds: number) => void, signal?: AbortSignal, maxMinutes = 30): Promise<JobStatus> {
  const t0 = Date.now();
  let delay = 1500;
  for (;;) {
    if (signal?.aborted) {
      await cancelJob(ref).catch(() => undefined);
      throw new AiError('Geannuleerd.', 499);
    }
    const s = await jobStatus(ref);
    onUpdate(s, (Date.now() - t0) / 1000);
    if (s.state === 'succeeded') return s;
    if (s.state === 'failed') throw new AiError(s.error || 'De opdracht is mislukt bij de dienst.', 502);
    if (s.state === 'canceled') throw new AiError('De opdracht is geannuleerd.', 499);
    if (Date.now() - t0 > maxMinutes * 60_000) throw new AiError(`De opdracht duurde langer dan ${maxMinutes} minuten.`, 504);
    await new Promise((r) => setTimeout(r, delay));
    delay = Math.min(delay * 1.3, 6000);
  }
}

/** Haalt een uitvoerbestand op via de lokale server (alleen van de opslag van de dienst). */
export async function fetchJobFile(provider: AiProvider, url: string): Promise<Blob> {
  const res = await fetch(`${root()}/file?provider=${provider}&url=${encodeURIComponent(url)}`, { headers: { 'x-interior-studio': '1' } });
  if (!res.ok) {
    const t = await res.text();
    let msg = t;
    try {
      msg = JSON.parse(t).error;
    } catch {
      /* platte tekst */
    }
    throw new AiError(msg || `Bestand ophalen mislukt (${res.status})`, res.status);
  }
  return res.blob();
}

/** Alle URL's in een (genest) antwoord, met de sleutelnaam erbij. */
export function findUrls(x: unknown, path = ''): { url: string; path: string }[] {
  if (typeof x === 'string') return /^https?:\/\//.test(x) ? [{ url: x, path }] : [];
  if (Array.isArray(x)) return x.flatMap((v, i) => findUrls(v, `${path}[${i}]`));
  if (x && typeof x === 'object') return Object.entries(x).flatMap(([k, v]) => findUrls(v, path ? `${path}.${k}` : k));
  return [];
}

// ---------------- Afbeeldingen ----------------

/** Verkleint een afbeelding tot maxSide en geeft base64 (zonder voorvoegsel) en een data-URL terug. */
export async function imageForAi(src: Blob | HTMLCanvasElement, maxSide = 1024, type: 'image/jpeg' | 'image/png' = 'image/jpeg', quality = 0.88): Promise<{ data: string; dataUrl: string; mediaType: 'image/jpeg' | 'image/png'; width: number; height: number; bytes: number }> {
  let w: number;
  let h: number;
  let draw: (ctx: CanvasRenderingContext2D, cw: number, ch: number) => void;
  if (src instanceof HTMLCanvasElement) {
    w = src.width;
    h = src.height;
    draw = (ctx, cw, ch) => ctx.drawImage(src, 0, 0, cw, ch);
  } else {
    const bmp = await createImageBitmap(src);
    w = bmp.width;
    h = bmp.height;
    draw = (ctx, cw, ch) => ctx.drawImage(bmp, 0, 0, cw, ch);
  }
  const s = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * s));
  c.height = Math.max(1, Math.round(h * s));
  const ctx = c.getContext('2d')!;
  if (type === 'image/jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
  }
  draw(ctx, c.width, c.height);
  const dataUrl = c.toDataURL(type, quality);
  const data = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return { data, dataUrl, mediaType: type, width: c.width, height: c.height, bytes: Math.round((data.length * 3) / 4) };
}

/** Een data-URL die onder de grens van de dienst blijft (Replicate: 256 kB per data-URL). */
export async function dataUrlWithin(src: Blob | HTMLCanvasElement, maxBytes: number, type: 'image/jpeg' | 'image/png' = 'image/jpeg'): Promise<string> {
  for (const side of [1280, 1024, 896, 768, 640, 512]) {
    for (const q of type === 'image/jpeg' ? [0.88, 0.78, 0.68] : [1]) {
      const r = await imageForAi(src, side, type, q);
      if (r.bytes <= maxBytes) return r.dataUrl;
    }
  }
  throw new AiError('De afbeelding is te groot om te versturen, ook na verkleinen.', 413);
}
