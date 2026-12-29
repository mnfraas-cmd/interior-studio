/**
 * Lokale AI-server van Interior Studio (fase 8).
 *
 * De browser praat alleen met deze server (/__ai/...). Deze server voegt de API-sleutel toe en
 * praat met de echte, gedocumenteerde API's:
 *   - OpenAI      Responses API   POST https://api.openai.com/v1/responses, GET /v1/models
 *   - Anthropic   Messages API    POST https://api.anthropic.com/v1/messages, GET /v1/models
 *   - Replicate   Predictions     POST /v1/models/{owner}/{name}/predictions of /v1/predictions,
 *                                 GET/cancel /v1/predictions/{id}, GET /v1/account, GET /v1/models/{o}/{n}
 *   - fal         Queue API       POST https://queue.fal.run/{endpoint}, status/response/cancel-URL's,
 *                                 GET https://api.fal.ai/v1/models/pricing (prijzen, sleuteltest)
 *
 * Niets hier is gesimuleerd: zonder sleutel geeft elke aanroep een duidelijke melding.
 * Beveiliging: alleen verzoeken van Interior Studio op deze computer (localhost, geen cross-site,
 * eigen header), vaste bestemmingen per dienst, uitvoerbestanden alleen van de bekende
 * opslaghosts van de dienst, begrensde groottes en tijdslimieten. Sleutels gaan nooit terug.
 */
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isLocalRequest } from './productProxy.mjs';
import { dataDir, deleteKey, getKey, keyStatus, setKey } from './keyStore.mjs';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

/** Basisadressen. Alleen in automatische tests te vervangen (INTERIOR_STUDIO_AI_BASE_<DIENST>). */
function base(provider, part = 'api') {
  const env = process.env[`INTERIOR_STUDIO_AI_BASE_${provider.toUpperCase()}${part === 'api' ? '' : `_${part.toUpperCase()}`}`];
  if (env) return env.replace(/\/$/, '');
  return {
    openai: { api: 'https://api.openai.com' },
    anthropic: { api: 'https://api.anthropic.com' },
    replicate: { api: 'https://api.replicate.com' },
    fal: { api: 'https://queue.fal.run', platform: 'https://api.fal.ai', openapi: 'https://fal.ai' },
  }[provider][part];
}

export const ANTHROPIC_VERSION = process.env.INTERIOR_STUDIO_ANTHROPIC_VERSION || '2023-06-01';
const LLM_TIMEOUT = 180_000;
const JOB_TIMEOUT = 60_000;
const MAX_BODY = 30 * 1024 * 1024;
const MAX_FILE = 250 * 1024 * 1024;

async function authHeaders(provider) {
  const k = await getKey(provider);
  if (!k) throw fail(`Er is nog geen API-sleutel voor ${LABELS[provider]}. Vul hem in bij AI-instellingen.`, 412);
  switch (provider) {
    case 'openai':
    case 'replicate':
      return { authorization: `Bearer ${k.key}` };
    case 'anthropic':
      return { 'x-api-key': k.key, 'anthropic-version': ANTHROPIC_VERSION };
    case 'fal':
      return { authorization: `Key ${k.key}` };
    default:
      throw fail('Onbekende dienst');
  }
}

export const LABELS = { openai: 'OpenAI', anthropic: 'Anthropic', replicate: 'Replicate', fal: 'fal' };

/** Foutmelding van een dienst omzetten naar een begrijpelijke Nederlandse melding. */
export function providerError(provider, status, body) {
  let detail = '';
  try {
    const j = typeof body === 'string' ? JSON.parse(body) : body;
    detail = j?.error?.message || j?.error?.type || j?.detail || j?.message || j?.title || (typeof j?.error === 'string' ? j.error : '') || '';
    if (Array.isArray(detail)) detail = detail.map((d) => d.msg || JSON.stringify(d)).join('; ');
  } catch {
    detail = String(body || '').slice(0, 200);
  }
  const name = LABELS[provider] ?? provider;
  const reason =
    status === 401 || status === 403
      ? 'de API-sleutel wordt geweigerd (ongeldig, ingetrokken of zonder rechten)'
      : status === 402
        ? 'er is onvoldoende tegoed of geen betaalmethode ingesteld'
        : status === 404
          ? 'het model of de opdracht bestaat niet (meer)'
          : status === 422 || status === 400
            ? 'de invoer werd niet geaccepteerd'
            : status === 429
              ? 'te veel verzoeken of een limiet bereikt; probeer het later opnieuw'
              : status >= 500
                ? 'de dienst heeft een storing'
                : `status ${status}`;
  return fail(`${name}: ${reason}${detail ? ` (${String(detail).slice(0, 300)})` : ''}.`, status === 401 || status === 403 ? 401 : status >= 500 ? 502 : status || 502);
}

async function call(provider, url, { method = 'GET', body, headers = {}, timeout = JOB_TIMEOUT, signal, raw = false } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error('timeout')), timeout);
  const onAbort = () => ctrl.abort(new Error('geannuleerd'));
  signal?.addEventListener('abort', onAbort);
  try {
    const res = await fetch(url, {
      method,
      headers: { ...(await authHeaders(provider)), ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
      redirect: 'error',
    });
    if (raw) return res;
    const text = await res.text();
    if (!res.ok) throw providerError(provider, res.status, text);
    return text ? JSON.parse(text) : {};
  } catch (e) {
    if (e.status) throw e;
    if (ctrl.signal.aborted) throw fail(signal?.aborted ? 'Geannuleerd.' : `${LABELS[provider]} reageerde niet op tijd.`, signal?.aborted ? 499 : 504);
    throw fail(`${LABELS[provider]} is niet bereikbaar (${e.cause?.code || e.message}). Controleer je internetverbinding.`, 502);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

// ---------------- Gebruiksregistratie ----------------

// Fase 9: in de online versie staan registratie en toegangscontrole elders (zie server/cloud/app.mjs).
let usageBackend = null;
let guard = null;
export function setUsageBackend(b) {
  usageBackend = b;
}
export function setAiGuard(fn) {
  guard = fn;
}

export async function logUsage(entry) {
  if (usageBackend) {
    try {
      await usageBackend.append({ ts: new Date().toISOString(), ...entry });
    } catch {
      /* registratie mag een opdracht nooit laten mislukken */
    }
    return;
  }
  try {
    await mkdir(dataDir(), { recursive: true, mode: 0o700 });
    await appendFile(join(dataDir(), 'ai-usage.jsonl'), `${JSON.stringify({ ts: new Date().toISOString(), ...entry })}\n`, { mode: 0o600 });
  } catch {
    /* registratie mag een opdracht nooit laten mislukken */
  }
}

async function readUsage(limit = 500) {
  if (usageBackend) return usageBackend.read(limit);
  try {
    const lines = (await readFile(join(dataDir(), 'ai-usage.jsonl'), 'utf8')).trim().split('\n').filter(Boolean);
    return lines.slice(-limit).map((l) => JSON.parse(l)).reverse();
  } catch {
    return [];
  }
}

// ---------------- Verbinding testen en modellen ----------------

/** Kosteloze controle van de sleutel: lijst modellen / account / prijzen opvragen. */
export async function testProvider(provider) {
  const t0 = Date.now();
  if (provider === 'openai') {
    const j = await call('openai', `${base('openai')}/v1/models`);
    return { ok: true, detail: `${(j.data ?? []).length} modellen beschikbaar`, ms: Date.now() - t0 };
  }
  if (provider === 'anthropic') {
    const j = await call('anthropic', `${base('anthropic')}/v1/models?limit=100`);
    return { ok: true, detail: `${(j.data ?? []).length} modellen beschikbaar`, ms: Date.now() - t0 };
  }
  if (provider === 'replicate') {
    const j = await call('replicate', `${base('replicate')}/v1/account`);
    return { ok: true, detail: `account ${j.username ?? j.name ?? 'gevonden'}`, ms: Date.now() - t0 };
  }
  if (provider === 'fal') {
    // De prijzen-API vraagt een sleutel en kost niets.
    const j = await call('fal', `${base('fal', 'platform')}/v1/models/pricing?endpoint_id=fal-ai/flux/dev`);
    return { ok: true, detail: j.prices ? 'sleutel geaccepteerd' : 'verbonden', ms: Date.now() - t0 };
  }
  throw fail('Onbekende dienst');
}

export async function listModels(provider) {
  if (provider === 'openai') {
    const j = await call('openai', `${base('openai')}/v1/models`);
    return (j.data ?? []).map((m) => ({ id: m.id, label: m.id, created: m.created ?? null })).sort((a, b) => (b.created ?? 0) - (a.created ?? 0));
  }
  if (provider === 'anthropic') {
    const out = [];
    let after = '';
    for (let i = 0; i < 5; i += 1) {
      const j = await call('anthropic', `${base('anthropic')}/v1/models?limit=100${after ? `&after_id=${encodeURIComponent(after)}` : ''}`);
      for (const m of j.data ?? []) out.push({ id: m.id, label: m.display_name || m.id, created: m.created_at ? Date.parse(m.created_at) / 1000 : null });
      if (!j.has_more || !j.last_id) break;
      after = j.last_id;
    }
    return out;
  }
  throw fail('Voor deze dienst kies je een model uit de lijst met recepten.');
}

// ---------------- Taalmodel (assistent, herkenning, advies) ----------------

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

/** Controleert de algemene invoer en geeft een nette fout bij iets onverwachts. */
export function validateLlmInput(x) {
  if (!x || typeof x !== 'object') throw fail('Ongeldige opdracht');
  if (!['openai', 'anthropic'].includes(x.provider)) throw fail('Kies OpenAI of Anthropic voor deze opdracht.');
  if (typeof x.model !== 'string' || !/^[\w.:/-]{2,120}$/.test(x.model)) throw fail('Kies een model in de AI-instellingen.');
  if (!Array.isArray(x.messages) || !x.messages.length) throw fail('Geen bericht');
  for (const m of x.messages) {
    if (!['user', 'assistant'].includes(m.role) || !Array.isArray(m.content)) throw fail('Ongeldig bericht');
    for (const c of m.content) {
      if (c.type === 'text' && typeof c.text === 'string') continue;
      if (c.type === 'image' && IMAGE_TYPES.includes(c.mediaType) && typeof c.data === 'string' && /^[A-Za-z0-9+/=]+$/.test(c.data.slice(0, 200))) continue;
      throw fail('Ongeldige berichtinhoud');
    }
  }
  if (x.output && (typeof x.output.name !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(x.output.name) || typeof x.output.schema !== 'object')) throw fail('Ongeldig uitvoerschema');
}

export function openaiRequest(x) {
  const input = x.messages.map((m) => ({
    role: m.role,
    content: m.content.map((c) =>
      c.type === 'text'
        ? { type: m.role === 'assistant' ? 'output_text' : 'input_text', text: c.text }
        : { type: 'input_image', image_url: `data:${c.mediaType};base64,${c.data}`, detail: x.imageDetail || 'auto' },
    ),
  }));
  const tools = [];
  if (x.output) tools.push({ type: 'function', name: x.output.name, description: x.output.description || '', parameters: x.output.schema, strict: false });
  if (x.webSearch) tools.push({ type: 'web_search' });
  const body = { model: x.model, input, max_output_tokens: x.maxTokens || 4096 };
  if (x.system) body.instructions = x.system;
  if (tools.length) body.tools = tools;
  if (x.output) body.tool_choice = x.webSearch ? 'auto' : { type: 'function', name: x.output.name };
  return body;
}

export function parseOpenaiResponse(j, x) {
  let text = '';
  let data = null;
  const sources = [];
  for (const item of j.output ?? []) {
    if (item.type === 'function_call' && x.output && item.name === x.output.name) {
      try {
        data = JSON.parse(item.arguments || '{}');
      } catch {
        throw fail('Het antwoord van het model was geen geldige JSON.', 502);
      }
    }
    if (item.type === 'message') {
      for (const c of item.content ?? []) {
        if (c.type === 'output_text') {
          text += c.text;
          for (const a of c.annotations ?? []) if (a.type === 'url_citation' && a.url) sources.push({ url: a.url, title: a.title || '' });
        }
      }
    }
  }
  if (x.output && !data) data = jsonFromText(text);
  return { text, data, sources, usage: { inputTokens: j.usage?.input_tokens ?? null, outputTokens: j.usage?.output_tokens ?? null }, model: j.model ?? x.model };
}

export function anthropicRequest(x) {
  const messages = x.messages.map((m) => ({
    role: m.role,
    content: m.content.map((c) => (c.type === 'text' ? { type: 'text', text: c.text } : { type: 'image', source: { type: 'base64', media_type: c.mediaType, data: c.data } })),
  }));
  const tools = [];
  if (x.output) tools.push({ name: x.output.name, description: x.output.description || 'Geef het resultaat', input_schema: x.output.schema });
  if (x.webSearch) tools.push({ type: process.env.INTERIOR_STUDIO_ANTHROPIC_WEBSEARCH || 'web_search_20250305', name: 'web_search', max_uses: 6 });
  const body = { model: x.model, max_tokens: x.maxTokens || 4096, messages };
  if (x.system) body.system = x.system;
  if (tools.length) body.tools = tools;
  if (x.output && !x.webSearch) body.tool_choice = { type: 'tool', name: x.output.name };
  return body;
}

export function parseAnthropicResponse(j, x) {
  let text = '';
  let data = null;
  const sources = [];
  for (const c of j.content ?? []) {
    if (c.type === 'tool_use' && x.output && c.name === x.output.name) data = c.input ?? null;
    if (c.type === 'text') {
      text += c.text;
      for (const cit of c.citations ?? []) if (cit.url) sources.push({ url: cit.url, title: cit.title || '' });
    }
    if (c.type === 'web_search_tool_result' && Array.isArray(c.content)) for (const r of c.content) if (r.url) sources.push({ url: r.url, title: r.title || '' });
  }
  if (x.output && !data) data = jsonFromText(text);
  return { text, data, sources, usage: { inputTokens: j.usage?.input_tokens ?? null, outputTokens: j.usage?.output_tokens ?? null }, model: j.model ?? x.model, stopReason: j.stop_reason };
}

/** Laatste redmiddel: een JSON-blok uit tekst halen (bij webzoeken kan het model geen tool forceren). */
export function jsonFromText(text) {
  const m = String(text).match(/```(?:json)?\s*([\s\S]*?)```/) ?? String(text).match(/(\{[\s\S]*\})/);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
}

export async function runLlm(x, signal) {
  validateLlmInput(x);
  const t0 = Date.now();
  try {
    let out;
    if (x.provider === 'openai') {
      const j = await call('openai', `${base('openai')}/v1/responses`, { method: 'POST', body: openaiRequest(x), timeout: LLM_TIMEOUT, signal });
      out = parseOpenaiResponse(j, x);
    } else {
      const j = await call('anthropic', `${base('anthropic')}/v1/messages`, { method: 'POST', body: anthropicRequest(x), timeout: LLM_TIMEOUT, signal });
      out = parseAnthropicResponse(j, x);
    }
    await logUsage({ provider: x.provider, kind: 'llm', task: x.task || 'assistent', model: out.model, status: 'ok', inputTokens: out.usage.inputTokens, outputTokens: out.usage.outputTokens, webSearch: !!x.webSearch, ms: Date.now() - t0 });
    return out;
  } catch (e) {
    await logUsage({ provider: x.provider, kind: 'llm', task: x.task || 'assistent', model: x.model, status: 'fout', error: e.message, ms: Date.now() - t0 });
    throw e;
  }
}

// ---------------- Opdrachten bij Replicate en fal (foto naar 3D, beeldbewerking) ----------------

const jobs = new Map(); // id -> { provider, statusUrl, responseUrl, cancelUrl, model, task, started }

function validModelId(provider, model) {
  if (provider === 'replicate') return /^[\w.-]+\/[\w.-]+(:[0-9a-f]{64})?$/.test(model);
  if (provider === 'fal') return /^[\w.-]+(\/[\w.-]+){1,5}$/.test(model);
  return false;
}

export async function createJob({ provider, model, input, task }, signal) {
  if (!['replicate', 'fal'].includes(provider)) throw fail('Kies Replicate of fal voor deze opdracht.');
  if (!validModelId(provider, model)) throw fail('Ongeldig model');
  if (!input || typeof input !== 'object') throw fail('Geen invoer');
  const t0 = Date.now();
  let job;
  if (provider === 'replicate') {
    const [name, version] = model.split(':');
    const j = version
      ? await call('replicate', `${base('replicate')}/v1/predictions`, { method: 'POST', body: { version, input }, signal })
      : await call('replicate', `${base('replicate')}/v1/models/${name}/predictions`, { method: 'POST', body: { input }, signal });
    job = { id: `replicate:${j.id}`, provider, model, task, started: t0, state: normalizeReplicate(j.status) };
  } else {
    const j = await call('fal', `${base('fal')}/${model}`, { method: 'POST', body: input, signal });
    if (!j.request_id) throw fail('fal gaf geen opdrachtnummer terug.', 502);
    job = { id: `fal:${j.request_id}`, provider, model, task, started: t0, statusUrl: j.status_url, responseUrl: j.response_url, cancelUrl: j.cancel_url, state: 'queued' };
  }
  jobs.set(job.id, job);
  await logUsage({ provider, kind: 'job', task: task || 'opdracht', model, status: 'gestart', jobId: job.id });
  return { id: job.id, state: job.state, statusUrl: job.statusUrl, responseUrl: job.responseUrl, cancelUrl: job.cancelUrl };
}

export function normalizeReplicate(s) {
  return { starting: 'queued', processing: 'running', succeeded: 'succeeded', failed: 'failed', canceled: 'canceled' }[s] ?? 'running';
}

/** fal-URL's moeten bij de queue van fal horen (voorkomt dat de sleutel naar een andere host gaat). */
function checkFalUrl(u) {
  const url = new URL(u);
  const allowed = new URL(base('fal'));
  if (url.origin !== allowed.origin) throw fail('Onverwacht adres voor een fal-opdracht.');
  return url.href;
}

export async function jobStatus(id, known = {}) {
  const [provider, rid] = String(id).split(/:(.+)/);
  if (provider === 'replicate') {
    if (!/^[\w-]{6,80}$/.test(rid || '')) throw fail('Ongeldig opdrachtnummer');
    const j = await call('replicate', `${base('replicate')}/v1/predictions/${rid}`);
    const state = normalizeReplicate(j.status);
    const logs = typeof j.logs === 'string' ? j.logs.slice(-2000) : '';
    const progress = parseProgress(logs);
    if (state === 'succeeded' || state === 'failed' || state === 'canceled') await finishLog(id, state, j.error, j.metrics?.predict_time);
    return { id, state, output: state === 'succeeded' ? j.output : null, error: j.error ? String(j.error).slice(0, 500) : null, logs, progress };
  }
  if (provider === 'fal') {
    const job = jobs.get(id) ?? (known.statusUrl ? { statusUrl: known.statusUrl, responseUrl: known.responseUrl, cancelUrl: known.cancelUrl } : null);
    if (!job) throw fail('Deze opdracht is niet meer bekend bij de lokale server. Start hem opnieuw.', 404);
    const s = await call('fal', `${checkFalUrl(job.statusUrl)}?logs=1`);
    if (s.status === 'IN_QUEUE') return { id, state: 'queued', queuePosition: s.queue_position ?? null, progress: null };
    if (s.status === 'IN_PROGRESS') {
      const logs = (s.logs ?? []).map((l) => l.message).join('\n').slice(-2000);
      return { id, state: 'running', logs, progress: parseProgress(logs) };
    }
    if (s.status === 'COMPLETED') {
      if (s.error) {
        await finishLog(id, 'failed', s.error);
        return { id, state: 'failed', error: String(s.error).slice(0, 500) };
      }
      const out = await call('fal', checkFalUrl(job.responseUrl));
      await finishLog(id, 'succeeded', null, s.metrics?.inference_time);
      return { id, state: 'succeeded', output: out };
    }
    return { id, state: 'running', progress: null };
  }
  throw fail('Ongeldig opdrachtnummer');
}

async function finishLog(id, state, error, seconds) {
  const job = jobs.get(id);
  if (job?.logged) return;
  if (job) job.logged = true;
  await logUsage({ provider: id.split(':')[0], kind: 'job', task: job?.task || 'opdracht', model: job?.model, status: state === 'succeeded' ? 'ok' : state, jobId: id, error: error ? String(error).slice(0, 300) : undefined, seconds: seconds ?? null });
}

/** Voortgang uit logregels zoals "45%" of "12/50". Geeft null als er niets bruikbaars staat. */
export function parseProgress(logs) {
  const lines = String(logs || '').trim().split('\n').reverse();
  for (const l of lines) {
    const pct = l.match(/(\d{1,3})%/);
    if (pct && Number(pct[1]) <= 100) return Number(pct[1]) / 100;
    const frac = l.match(/(\d+)\s*\/\s*(\d+)/);
    if (frac && Number(frac[2]) > 0 && Number(frac[1]) <= Number(frac[2])) return Number(frac[1]) / Number(frac[2]);
  }
  return null;
}

export async function cancelJob(id, known = {}) {
  const [provider, rid] = String(id).split(/:(.+)/);
  if (provider === 'replicate') {
    if (!/^[\w-]{6,80}$/.test(rid || '')) throw fail('Ongeldig opdrachtnummer');
    await call('replicate', `${base('replicate')}/v1/predictions/${rid}/cancel`, { method: 'POST' });
    await finishLog(id, 'canceled');
    return { id, state: 'canceled' };
  }
  if (provider === 'fal') {
    const job = jobs.get(id) ?? known;
    if (!job?.cancelUrl) throw fail('Deze opdracht is niet meer bekend.', 404);
    const res = await call('fal', checkFalUrl(job.cancelUrl), { method: 'PUT', raw: true });
    await finishLog(id, 'canceled');
    // 202: al bezig; de dienst probeert te stoppen maar dat lukt niet altijd.
    return { id, state: res.status === 200 ? 'canceled' : res.status === 202 ? 'cancel-requested' : res.status === 400 ? 'already-completed' : 'unknown' };
  }
  throw fail('Ongeldig opdrachtnummer');
}

// ---------------- Uitvoerbestanden ophalen ----------------

/** Alleen de bekende opslaghosts van de dienst; de sleutel gaat alleen mee naar Replicate zelf. */
export function allowedOutputUrl(provider, raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && !process.env.INTERIOR_STUDIO_AI_BASE_REPLICATE && !process.env.INTERIOR_STUDIO_AI_BASE_FAL) return null;
  const h = url.hostname;
  if (provider === 'replicate') {
    const testBase = process.env.INTERIOR_STUDIO_AI_BASE_REPLICATE;
    if (testBase && url.origin === new URL(testBase).origin) return { url, auth: true };
    if (h === 'api.replicate.com' || h === 'replicate.delivery' || h.endsWith('.replicate.delivery')) return { url, auth: true };
  }
  if (provider === 'fal') {
    const testBase = process.env.INTERIOR_STUDIO_AI_BASE_FAL;
    if (testBase && url.origin === new URL(testBase).origin) return { url, auth: false };
    if (h === 'fal.media' || h.endsWith('.fal.media')) return { url, auth: false };
  }
  return null;
}

export async function fetchOutput(provider, raw, res) {
  const ok = allowedOutputUrl(provider, raw);
  if (!ok) throw fail('Dit bestand komt niet van de opslag van de dienst en wordt niet opgehaald.');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 180_000);
  try {
    const r = await fetch(ok.url, { headers: ok.auth ? await authHeaders(provider) : {}, signal: ctrl.signal, redirect: 'follow' });
    if (!r.ok) throw providerError(provider, r.status, await r.text().catch(() => ''));
    const len = Number(r.headers.get('content-length') || 0);
    if (len > MAX_FILE) throw fail('Het bestand is te groot.', 413);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_FILE) throw fail('Het bestand is te groot.', 413);
    res.statusCode = 200;
    res.setHeader('content-type', r.headers.get('content-type') || 'application/octet-stream');
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('content-security-policy', "sandbox; default-src 'none'");
    res.setHeader('cache-control', 'no-store');
    res.end(buf);
  } finally {
    clearTimeout(timer);
  }
}

// ---------------- Invoerschema's en prijzen ----------------

/** Het actuele invoerschema van een model, rechtstreeks bij de dienst opgevraagd. */
export async function modelSchema(provider, model) {
  if (!validModelId(provider, model)) throw fail('Ongeldig model');
  if (provider === 'replicate') {
    const [name, version] = model.split(':');
    const j = version ? await call('replicate', `${base('replicate')}/v1/models/${name}/versions/${version}`) : await call('replicate', `${base('replicate')}/v1/models/${name}`);
    const schema = (version ? j.openapi_schema : j.latest_version?.openapi_schema)?.components?.schemas;
    if (!schema?.Input) throw fail('Replicate gaf geen invoerschema voor dit model.', 502);
    return { input: schema.Input, output: schema.Output ?? null, description: j.description ?? '', url: j.url ?? `https://replicate.com/${name}` };
  }
  // fal publiceert het OpenAPI-schema openbaar per endpoint.
  const r = await fetch(`${base('fal', 'openapi')}/api/openapi/queue/openapi.json?endpoint_id=${encodeURIComponent(model)}`, { redirect: 'follow' });
  if (!r.ok) throw providerError('fal', r.status, await r.text().catch(() => ''));
  const doc = await r.json();
  const post = Object.values(doc.paths ?? {}).map((p) => p.post).find((p) => p?.requestBody);
  const ref = post?.requestBody?.content?.['application/json']?.schema?.$ref;
  const name = ref ? ref.split('/').pop() : null;
  const input = name ? doc.components?.schemas?.[name] : post?.requestBody?.content?.['application/json']?.schema;
  if (!input) throw fail('fal gaf geen invoerschema voor dit model.', 502);
  return { input, output: null, description: doc.info?.description ?? '', url: `https://fal.ai/models/${model}` };
}

export async function modelPrice(provider, model) {
  if (provider === 'fal') {
    const j = await call('fal', `${base('fal', 'platform')}/v1/models/pricing?endpoint_id=${encodeURIComponent(model)}`);
    const p = (j.prices ?? [])[0];
    return p ? { amount: p.unit_price ?? null, unit: p.unit ?? null, currency: p.currency ?? 'USD', source: 'fal prijzen-API' } : null;
  }
  // Replicate en de taalmodellen bieden geen prijs-API: geen bedrag verzinnen.
  return null;
}

// ---------------- HTTP-afhandeling ----------------

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(fail('De opdracht is te groot (maximaal 30 MB).', 413));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(fail('Ongeldige JSON'));
      }
    });
    req.on('error', reject);
  });
}

function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.setHeader('x-content-type-options', 'nosniff');
  res.end(JSON.stringify(obj));
}

export async function handleAi(req, res) {
  const ctrl = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) ctrl.abort();
  });
  try {
    if (guard) {
      const denied = await guard(req);
      if (denied) throw fail(denied.message, denied.status);
    } else if (!isLocalRequest(req)) throw fail('Alleen beschikbaar voor Interior Studio op deze computer.', 403);
    // Eigen header: een andere website kan die niet zonder toestemming meesturen.
    if (req.headers['x-interior-studio'] !== '1') throw fail('Ontbrekende app-header.', 403);
    const url = new URL(req.url, 'http://local');
    const path = url.pathname.replace(/^\/__ai/, '') || '/';
    const q = url.searchParams;
    if (req.method === 'GET' && path === '/status') return send(res, 200, await keyStatus());
    if (req.method === 'POST' && path === '/key') {
      const b = await readJson(req);
      const where = await setKey(b.provider, b.key);
      return send(res, 200, { ok: true, storage: where, status: await keyStatus() });
    }
    if (req.method === 'DELETE' && path === '/key') {
      await deleteKey(q.get('provider'));
      return send(res, 200, { ok: true, status: await keyStatus() });
    }
    if (req.method === 'POST' && path === '/test') return send(res, 200, await testProvider((await readJson(req)).provider));
    if (req.method === 'GET' && path === '/models') return send(res, 200, { models: await listModels(q.get('provider')) });
    if (req.method === 'POST' && path === '/llm') return send(res, 200, await runLlm(await readJson(req), ctrl.signal));
    if (req.method === 'POST' && path === '/jobs') return send(res, 200, await createJob(await readJson(req), ctrl.signal));
    if (req.method === 'GET' && path === '/jobs/status') return send(res, 200, await jobStatus(q.get('id'), { statusUrl: q.get('statusUrl'), responseUrl: q.get('responseUrl'), cancelUrl: q.get('cancelUrl') }));
    if (req.method === 'POST' && path === '/jobs/cancel') {
      const b = await readJson(req);
      return send(res, 200, await cancelJob(b.id, b));
    }
    if (req.method === 'GET' && path === '/file') return await fetchOutput(q.get('provider'), q.get('url'), res);
    if (req.method === 'GET' && path === '/schema') return send(res, 200, await modelSchema(q.get('provider'), q.get('model')));
    if (req.method === 'GET' && path === '/price') return send(res, 200, { price: await modelPrice(q.get('provider'), q.get('model')) });
    if (req.method === 'GET' && path === '/usage') return send(res, 200, { entries: await readUsage(Number(q.get('limit')) || 500) });
    throw fail('Onbekende AI-opdracht', 404);
  } catch (e) {
    if (!res.headersSent) send(res, e.status && e.status < 600 ? e.status : 500, { error: e.message || 'Onbekende fout' });
    else res.end();
  }
}

export function aiPlugin() {
  const attach = (server) => {
    server.middlewares.use('/__ai', (req, res) => {
      req.url = `/__ai${req.url}`;
      void handleAi(req, res);
    });
  };
  return { name: 'interior-studio-ai', configureServer: attach, configurePreviewServer: attach };
}
