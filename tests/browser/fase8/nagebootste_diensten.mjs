/**
 * NAGEBOOTSTE AI-DIENSTEN – alleen voor de browsertests van fase 8.
 *
 * Speelt de gedocumenteerde HTTP-antwoorden van OpenAI (Responses), Anthropic (Messages),
 * Replicate (Predictions) en fal (Queue) na, zodat de volledige flow in de app getest kan worden
 * zonder echte, betaalde aanroepen. De app zelf bevat geen nagebootste functies: deze server
 * wordt alleen gebruikt als de lokale server met INTERIOR_STUDIO_AI_BASE_* naar hem verwijst.
 *
 * Het "gegenereerde" 3D-model is een bestaand testbestand (src/test/fixtures/models/velvet-bank.glb)
 * en de "AI-visualisatie" is de ontvangen render met een zichtbaar testlabel erin; de test controleert
 * alleen de keten (versturen, voortgang, ophalen, normaliseren, labelen, opslaan), niet de AI-kwaliteit.
 *
 * Gebruik: node nagebootste_diensten.mjs [poort]   (standaard 4185)
 */
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const GLB = readFileSync(join(here, '../../../src/test/fixtures/models/velvet-bank.glb'));
const port = Number(process.argv[2]) || 4185;
const base = `http://127.0.0.1:${port}`;
const log = [];
const jobs = new Map();
let lastImage = null;

const json = (res, o, s = 200) => {
  res.writeHead(s, { 'content-type': 'application/json' });
  res.end(JSON.stringify(o));
};

/** Antwoord van het taalmodel: afhankelijk van de gevraagde uitvoer (tool/functie). */
function llmAnswer(body, provider) {
  const toolName = provider === 'openai' ? body.tools?.find((t) => t.type === 'function')?.name : body.tools?.find((t) => !t.type)?.name;
  const textOf = (msgs) => JSON.stringify(msgs ?? body.messages ?? body.input);
  let data = { name: null };
  if (toolName === 'product') {
    const t = textOf();
    // Herkent alleen wat letterlijk in de tekst staat (zoals een echt model hoort te doen).
    const m = t.match(/Breedte[^0-9]{0,20}(\d+)\s*cm.*?Diepte[^0-9]{0,20}(\d+)\s*cm.*?Hoogte[^0-9]{0,20}(\d+)\s*cm/i);
    data = {
      name: /Testbank Rondo/.test(t) ? 'Testbank Rondo 6-zits' : null,
      brand: /Testmerk/.test(t) ? 'Testmerk' : null,
      width_cm: m ? Number(m[1]) : null,
      depth_cm: m ? Number(m[2]) : null,
      height_cm: m ? Number(m[3]) : null,
      materials: /velvet/i.test(t) ? 'velvet' : null,
      evidence: m ? { width_cm: `Breedte: ${m[1]} cm`, depth_cm: `Diepte: ${m[2]} cm`, height_cm: `Hoogte: ${m[3]} cm`, name: 'Testbank Rondo 6-zits' } : { name: 'Testbank Rondo 6-zits' },
      uncertain: [],
    };
  } else if (toolName === 'materiaal') {
    data = { category: 'velvet', name: 'Bruin fluweel', color_hex: '#6b4a35', gloss: 'mat', metallic: false, relief: 'licht', sheen: true, grain_direction: 'geen', usable_as_texture: true, problems: ['Lichte schaduw linksonder'], readable_width_cm: 30, evidence: {} };
  } else if (toolName === 'design_proposal') {
    data = JSON.parse(readFileSync(join(here, 'voorstel.json'), 'utf8'));
  } else if (toolName === 'products') {
    data = { products: [{ name: 'Testbank Rondo', url: 'https://testwinkel.example/products/testbank-rondo', reason: 'Bruine velvet, ronde vorm' }, { name: 'Niet bestaand product', url: 'https://testwinkel.example/products/bestaat-niet', reason: 'Door het model genoemd, maar de pagina bestaat niet' }] };
  } else if (toolName === 'answer') {
    data = { answer: 'Kies een warm wit met een vleugje groen.', actions: [] };
  }
  if (provider === 'openai')
    return { model: body.model, output: [{ type: 'function_call', name: toolName, arguments: JSON.stringify(data) }], usage: { input_tokens: 900, output_tokens: 120 } };
  return { model: body.model, content: [{ type: 'tool_use', name: toolName, input: data }], usage: { input_tokens: 900, output_tokens: 120 }, stop_reason: 'tool_use' };
}

http
  .createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : null;
      const u = req.url;
      log.push({ method: req.method, url: u, auth: req.headers.authorization || req.headers['x-api-key'] || null, bytes: raw.length });
      if (u === '/__log') return json(res, log);
      if (u.startsWith('/openai/v1/models') || u.startsWith('/anthropic/v1/models')) return json(res, { data: [{ id: 'test-model', display_name: 'Testmodel', created: 1 }], has_more: false });
      if (u === '/openai/v1/responses') return json(res, llmAnswer(body, 'openai'));
      if (u === '/anthropic/v1/messages') return json(res, llmAnswer(body, 'anthropic'));
      if (u === '/replicate/v1/account') return json(res, { username: 'testaccount' });
      if (u.startsWith('/falplatform/v1/models/pricing')) return json(res, { prices: [{ endpoint_id: 'x', unit_price: 0.02, unit: 'request', currency: 'USD' }] });
      // fal OpenAPI-schema's (zoals fal.ai/api/openapi/queue/openapi.json?endpoint_id=…)
      if (u.startsWith('/falopenapi/api/openapi/queue/openapi.json')) {
        const id = decodeURIComponent(u.split('endpoint_id=')[1] || '');
        const props = id.includes('kontext') ? { prompt: { type: 'string' }, image_url: { type: 'string' }, image_urls: { type: 'array' }, seed: { type: 'integer' }, output_format: { type: 'string' }, guidance_scale: { type: 'number' } } : { image_url: { type: 'string' }, image_urls: { type: 'array' }, input_image_url: { type: 'string' }, seed: { type: 'integer' }, texture_size: { type: 'integer' } };
        return json(res, { info: { description: id }, paths: { [`/${id}`]: { post: { requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Input' } } } } } } }, components: { schemas: { Input: { properties: props, required: Object.keys(props).filter((k) => k === 'prompt') } } } });
      }
      // fal-wachtrij
      if (req.method === 'POST' && u.startsWith('/falqueue/')) {
        const id = `req-${jobs.size + 1}`;
        const model = u.replace('/falqueue/', '');
        const kontext = model.includes('kontext');
        if (kontext) lastImage = body.image_url || body.image_urls?.[0] || null;
        jobs.set(id, { polls: 0, kontext });
        const app = model.split('/').slice(0, 2).join('/');
        return json(res, { request_id: id, status_url: `${base}/falqueue/${app}/requests/${id}/status`, response_url: `${base}/falqueue/${app}/requests/${id}`, cancel_url: `${base}/falqueue/${app}/requests/${id}/cancel` });
      }
      const st = u.match(/^\/falqueue\/.+\/requests\/(req-\d+)\/status/);
      if (st) {
        const j = jobs.get(st[1]);
        j.polls += 1;
        if (j.canceled) return json(res, { status: 'COMPLETED', error: 'canceled' });
        if (j.polls < 2) return json(res, { status: 'IN_QUEUE', queue_position: 0 });
        if (j.polls < 4) return json(res, { status: 'IN_PROGRESS', logs: [{ message: `stap ${j.polls}/4` }] });
        return json(res, { status: 'COMPLETED', metrics: { inference_time: 3 } });
      }
      const cn = u.match(/^\/falqueue\/.+\/requests\/(req-\d+)\/cancel/);
      if (cn) {
        jobs.get(cn[1]).canceled = true;
        res.writeHead(202);
        return res.end();
      }
      const rs = u.match(/^\/falqueue\/.+\/requests\/(req-\d+)$/);
      if (rs) {
        const j = jobs.get(rs[1]);
        return json(res, j.kontext ? { images: [{ url: `${base}/falqueue/files/visualisatie.png`, content_type: 'image/png' }] } : { model_glb: { url: `${base}/falqueue/files/model.glb`, file_name: 'model.glb' } });
      }
      if (u === '/falqueue/files/model.glb') {
        res.writeHead(200, { 'content-type': 'model/gltf-binary' });
        return res.end(GLB);
      }
      if (u === '/falqueue/files/visualisatie.png') {
        // Geeft de ontvangen render terug (de test controleert de keten, niet de AI-kwaliteit).
        const m = String(lastImage || '').match(/^data:(image\/\w+);base64,(.+)$/);
        res.writeHead(200, { 'content-type': m ? m[1] : 'image/png' });
        return res.end(m ? Buffer.from(m[2], 'base64') : Buffer.alloc(0));
      }
      json(res, { error: 'onbekend' }, 404);
    });
  })
  .listen(port, '127.0.0.1', () => console.log(`Nagebootste AI-diensten op ${base} (alleen voor tests)`));
