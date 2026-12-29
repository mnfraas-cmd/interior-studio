// @vitest-environment node
/**
 * Tests van de lokale AI-server zonder echte (betaalde) aanroepen. Een lokale testserver speelt
 * de gedocumenteerde antwoorden van OpenAI, Anthropic, Replicate en fal na, zodat we controleren:
 * welke verzoeken eruit gaan (adres, headers, body) en hoe antwoorden worden verwerkt.
 * Deze testserver zit niet in de app; de app praat altijd met de echte diensten.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

type Req = { method: string; url: string; headers: http.IncomingHttpHeaders; body: any };
const seen: Req[] = [];
let fake: http.Server;
let app: http.Server;
let fakeUrl = '';
let appUrl = '';
let ai: any;

beforeAll(async () => {
  fake = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
      const body = b ? JSON.parse(b) : null;
      seen.push({ method: req.method!, url: req.url!, headers: req.headers, body });
      const json = (o: unknown, s = 200) => {
        res.writeHead(s, { 'content-type': 'application/json' });
        res.end(JSON.stringify(o));
      };
      const u = req.url!;
      if (u.startsWith('/openai/v1/models')) return req.headers.authorization === 'Bearer sk-test-1234' ? json({ data: [{ id: 'model-a', created: 2 }, { id: 'model-b', created: 1 }] }) : json({ error: { message: 'Incorrect API key' } }, 401);
      if (u === '/openai/v1/responses')
        return json({
          model: body.model,
          output: [
            { type: 'message', content: [{ type: 'output_text', text: 'Hier is mijn voorstel.', annotations: [{ type: 'url_citation', url: 'https://example.com/p', title: 'P' }] }] },
            { type: 'function_call', name: 'product', arguments: '{"name":"Testbank","width_cm":220}' },
          ],
          usage: { input_tokens: 120, output_tokens: 30 },
        });
      if (u.startsWith('/anthropic/v1/models')) return json({ data: [{ id: 'claude-x', display_name: 'Claude X', created_at: '2026-01-01T00:00:00Z' }], has_more: false });
      if (u === '/anthropic/v1/messages') return json({ model: body.model, content: [{ type: 'text', text: 'Akkoord.' }, { type: 'tool_use', name: 'product', input: { name: 'Testbank' } }], usage: { input_tokens: 50, output_tokens: 10 }, stop_reason: 'tool_use' });
      if (u === '/replicate/v1/account') return json({ username: 'muriel' });
      if (u === '/replicate/v1/models/firtoz/trellis/predictions') return json({ id: 'abc123def', status: 'starting' });
      if (u === '/replicate/v1/predictions/abc123def') return json({ id: 'abc123def', status: 'succeeded', output: { model_file: `${fakeUrl}/replicate/files/model.glb` }, logs: 'stap 3/4\n75%' });
      if (u === '/replicate/v1/predictions/abc123def/cancel') return json({ id: 'abc123def', status: 'canceled' });
      if (u === '/replicate/files/model.glb') {
        res.writeHead(req.headers.authorization ? 200 : 401, { 'content-type': 'model/gltf-binary' });
        return res.end(Buffer.from('glTF-test'));
      }
      if (u === '/replicate/v1/models/firtoz/trellis') return json({ description: 'TRELLIS', latest_version: { openapi_schema: { components: { schemas: { Input: { properties: { image: { type: 'string' } } }, Output: {} } } } } });
      if (u.startsWith('/falplatform/v1/models/pricing')) return req.headers.authorization === 'Key fal-test-5678' ? json({ prices: [{ endpoint_id: 'fal-ai/trellis', unit_price: 0.02, unit: 'image', currency: 'USD' }] }) : json({ detail: 'Unauthorized' }, 401);
      if (u === '/falqueue/fal-ai/trellis') return json({ request_id: 'req-1', status_url: `${fakeUrl}/falqueue/fal-ai/trellis/requests/req-1/status`, response_url: `${fakeUrl}/falqueue/fal-ai/trellis/requests/req-1`, cancel_url: `${fakeUrl}/falqueue/fal-ai/trellis/requests/req-1/cancel` });
      if (u.startsWith('/falqueue/fal-ai/trellis/requests/req-1/status')) return json({ status: 'COMPLETED', metrics: { inference_time: 12 } });
      if (u === '/falqueue/fal-ai/trellis/requests/req-1') return json({ model_mesh: { url: 'https://v3.fal.media/files/x/model.glb' } });
      if (u === '/falqueue/fal-ai/trellis/requests/req-1/cancel') {
        res.writeHead(202);
        return res.end();
      }
      json({ error: 'onbekend' }, 404);
    });
  });
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', () => r()));
  fakeUrl = `http://127.0.0.1:${(fake.address() as any).port}`;
  process.env.INTERIOR_STUDIO_HOME = mkdtempSync(join(tmpdir(), 'is-ai-'));
  process.env.INTERIOR_STUDIO_NO_KEYCHAIN = '1';
  process.env.INTERIOR_STUDIO_AI_BASE_OPENAI = `${fakeUrl}/openai`;
  process.env.INTERIOR_STUDIO_AI_BASE_ANTHROPIC = `${fakeUrl}/anthropic`;
  process.env.INTERIOR_STUDIO_AI_BASE_REPLICATE = `${fakeUrl}/replicate`;
  process.env.INTERIOR_STUDIO_AI_BASE_FAL = `${fakeUrl}/falqueue`;
  process.env.INTERIOR_STUDIO_AI_BASE_FAL_PLATFORM = `${fakeUrl}/falplatform`;
  for (const k of ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'REPLICATE_API_TOKEN', 'FAL_KEY']) delete process.env[k];
  ai = await import('./ai.mjs');
  app = http.createServer((req, res) => void ai.handleAi(req, res));
  await new Promise<void>((r) => app.listen(0, '127.0.0.1', () => r()));
  appUrl = `http://localhost:${(app.address() as any).port}`;
});

afterAll(() => {
  fake.close();
  app.close();
});

const api = (path: string, init: RequestInit = {}) => fetch(`${appUrl}/__ai${path}`, { ...init, headers: { 'x-interior-studio': '1', 'content-type': 'application/json', ...(init.headers ?? {}) } });

describe('lokale AI-server', () => {
  it('weigert verzoeken zonder app-header of van een andere site', async () => {
    expect((await fetch(`${appUrl}/__ai/status`)).status).toBe(403);
    expect((await fetch(`${appUrl}/__ai/status`, { headers: { 'x-interior-studio': '1', origin: 'https://evil.example' } })).status).toBe(403);
  });

  it('meldt duidelijk dat een sleutel ontbreekt, zonder iets te versturen', async () => {
    const before = seen.length;
    const r = await api('/test', { method: 'POST', body: JSON.stringify({ provider: 'openai' }) });
    expect(r.status).toBe(412);
    expect((await r.json()).error).toContain('nog geen API-sleutel');
    expect(seen.length).toBe(before);
  });

  it('bewaart sleutels buiten de browser en toont alleen de laatste vier tekens', async () => {
    await api('/key', { method: 'POST', body: JSON.stringify({ provider: 'openai', key: 'sk-test-1234' }) });
    await api('/key', { method: 'POST', body: JSON.stringify({ provider: 'fal', key: 'fal-test-5678' }) });
    await api('/key', { method: 'POST', body: JSON.stringify({ provider: 'replicate', key: 'r8_test_9999' }) });
    await api('/key', { method: 'POST', body: JSON.stringify({ provider: 'anthropic', key: 'sk-ant-test-0000' }) });
    const s = await (await api('/status')).json();
    expect(s.providers.openai).toEqual({ configured: true, source: 'file', hint: '…1234' });
    expect(JSON.stringify(s)).not.toContain('sk-test-1234');
    const file = join(process.env.INTERIOR_STUDIO_HOME!, 'ai-keys.json');
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(file, 'utf8')).openai).toBe('sk-test-1234');
    expect((await api('/key', { method: 'POST', body: JSON.stringify({ provider: 'openai', key: 'met spatie' }) })).status).toBe(400);
  });

  it('test de verbinding kosteloos per dienst', async () => {
    expect(await (await api('/test', { method: 'POST', body: JSON.stringify({ provider: 'openai' }) })).json()).toMatchObject({ ok: true, detail: '2 modellen beschikbaar' });
    expect(await (await api('/test', { method: 'POST', body: JSON.stringify({ provider: 'replicate' }) })).json()).toMatchObject({ ok: true, detail: 'account muriel' });
    expect(await (await api('/test', { method: 'POST', body: JSON.stringify({ provider: 'fal' }) })).json()).toMatchObject({ ok: true });
    const last = seen.filter((r) => r.url.startsWith('/falplatform')).pop()!;
    expect(last.headers.authorization).toBe('Key fal-test-5678');
  });

  it('een geweigerde sleutel geeft een begrijpelijke melding', async () => {
    await api('/key', { method: 'POST', body: JSON.stringify({ provider: 'openai', key: 'sk-wrong-0000' }) });
    const r = await api('/test', { method: 'POST', body: JSON.stringify({ provider: 'openai' }) });
    expect(r.status).toBe(401);
    expect((await r.json()).error).toMatch(/OpenAI: de API-sleutel wordt geweigerd/);
    await api('/key', { method: 'POST', body: JSON.stringify({ provider: 'openai', key: 'sk-test-1234' }) });
  });

  it('OpenAI Responses: afbeelding als data-URL, gedwongen functie voor gestructureerde uitvoer', async () => {
    const out = await (
      await api('/llm', {
        method: 'POST',
        body: JSON.stringify({ provider: 'openai', model: 'model-a', system: 'Je bent een assistent.', messages: [{ role: 'user', content: [{ type: 'text', text: 'Wat is dit?' }, { type: 'image', mediaType: 'image/png', data: 'iVBORw0KGgo=' }] }], output: { name: 'product', schema: { type: 'object', properties: {} } } }),
      })
    ).json();
    const sent = seen.filter((r) => r.url === '/openai/v1/responses').pop()!;
    expect(sent.headers.authorization).toBe('Bearer sk-test-1234');
    expect(sent.body.instructions).toBe('Je bent een assistent.');
    expect(sent.body.input[0].content[1]).toEqual({ type: 'input_image', image_url: 'data:image/png;base64,iVBORw0KGgo=', detail: 'auto' });
    expect(sent.body.tool_choice).toEqual({ type: 'function', name: 'product' });
    expect(out.data).toEqual({ name: 'Testbank', width_cm: 220 });
    expect(out.sources).toEqual([{ url: 'https://example.com/p', title: 'P' }]);
    expect(out.usage).toEqual({ inputTokens: 120, outputTokens: 30 });
  });

  it('Anthropic Messages: x-api-key, versieheader, base64-afbeelding en tool_use', async () => {
    const out = await (
      await api('/llm', { method: 'POST', body: JSON.stringify({ provider: 'anthropic', model: 'claude-x', messages: [{ role: 'user', content: [{ type: 'image', mediaType: 'image/jpeg', data: '/9j/4AAQ' }, { type: 'text', text: 'Herken' }] }], output: { name: 'product', schema: { type: 'object' } } }) })
    ).json();
    const sent = seen.filter((r) => r.url === '/anthropic/v1/messages').pop()!;
    expect(sent.headers['x-api-key']).toBe('sk-ant-test-0000');
    expect(sent.headers['anthropic-version']).toBe(ai.ANTHROPIC_VERSION);
    expect(sent.body.messages[0].content[0]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: '/9j/4AAQ' } });
    expect(sent.body.tool_choice).toEqual({ type: 'tool', name: 'product' });
    expect(out.data).toEqual({ name: 'Testbank' });
  });

  it('Replicate: opdracht maken, voortgang, resultaat, annuleren en bestand met sleutel ophalen', async () => {
    const job = await (await api('/jobs', { method: 'POST', body: JSON.stringify({ provider: 'replicate', model: 'firtoz/trellis', input: { image: 'data:image/png;base64,AAA' }, task: 'foto-naar-3d' }) })).json();
    expect(job).toMatchObject({ id: 'replicate:abc123def', state: 'queued' });
    const st = await (await api(`/jobs/status?id=${encodeURIComponent(job.id)}`)).json();
    expect(st).toMatchObject({ state: 'succeeded', progress: 0.75 });
    const file = await api(`/file?provider=replicate&url=${encodeURIComponent(st.output.model_file)}`);
    expect(file.status).toBe(200);
    expect(await file.text()).toBe('glTF-test');
    expect(await (await api('/jobs/cancel', { method: 'POST', body: JSON.stringify({ id: job.id }) })).json()).toMatchObject({ state: 'canceled' });
    const schema = await (await api('/schema?provider=replicate&model=firtoz/trellis')).json();
    expect(schema.input.properties.image.type).toBe('string');
  });

  it('fal: wachtrij, status, resultaat, annuleren (202) en prijs uit de prijzen-API', async () => {
    const job = await (await api('/jobs', { method: 'POST', body: JSON.stringify({ provider: 'fal', model: 'fal-ai/trellis', input: { image_url: 'data:image/png;base64,AAA' } }) })).json();
    expect(job.id).toBe('fal:req-1');
    const st = await (await api(`/jobs/status?id=${encodeURIComponent(job.id)}`)).json();
    expect(st).toMatchObject({ state: 'succeeded', output: { model_mesh: { url: 'https://v3.fal.media/files/x/model.glb' } } });
    expect(await (await api('/jobs/cancel', { method: 'POST', body: JSON.stringify({ id: job.id }) })).json()).toMatchObject({ state: 'cancel-requested' });
    expect((await (await api('/price?provider=fal&model=fal-ai/trellis')).json()).price).toMatchObject({ amount: 0.02, unit: 'image', currency: 'USD' });
    expect((await (await api('/price?provider=replicate&model=firtoz/trellis')).json()).price).toBeNull();
  });

  it('haalt geen bestanden op van andere hosts en stuurt de sleutel niet mee naar fal-opslag', () => {
    expect(ai.allowedOutputUrl('replicate', 'https://evil.example/x.glb')).toBeNull();
    expect(ai.allowedOutputUrl('fal', 'https://v3b.fal.media/files/x.glb')).toMatchObject({ auth: false });
    expect(ai.allowedOutputUrl('fal', 'https://fal.media.evil.com/x.glb')).toBeNull();
    expect(ai.allowedOutputUrl('replicate', 'https://replicate.delivery/x.glb')).toMatchObject({ auth: true });
  });

  it('registreert het gebruik (tokens, opdrachten), zonder sleutels', async () => {
    const u = await (await api('/usage')).json();
    expect(u.entries.some((e: any) => e.kind === 'llm' && e.inputTokens === 120)).toBe(true);
    expect(u.entries.some((e: any) => e.kind === 'job' && e.status === 'ok')).toBe(true);
    expect(JSON.stringify(u)).not.toMatch(/sk-test|fal-test|r8_test/);
  });

  it('voortgang uit logregels', () => {
    expect(ai.parseProgress('bezig\n45%')).toBe(0.45);
    expect(ai.parseProgress('step 10/40')).toBe(0.25);
    expect(ai.parseProgress('niets')).toBeNull();
  });
});
