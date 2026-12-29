#!/usr/bin/env node
/**
 * Serveert de gebouwde Interior Studio (map dist/) lokaal, zonder extra pakketten.
 * Gebruik: node serve.mjs   (optioneel: PORT=8080 node serve.mjs)
 * Bevat ook de lokale proxy om productgegevens uit webshoplinks te lezen, en de lokale
 * AI-server (fase 8) die API-sleutels beheert en de AI-diensten aanroept.
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exec } from 'node:child_process';
import { handleProductProxy } from './server/productProxy.mjs';
import { handleAi } from './server/ai.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), 'dist');
const port = Number(process.env.PORT) || 4321;
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};

createServer(async (req, res) => {
  if (req.url.startsWith('/__product-proxy')) return handleProductProxy(req, res);
  if (req.url.startsWith('/__ai/')) return handleAi(req, res);
  try {
    let path = normalize(decodeURIComponent(new URL(req.url, 'http://local').pathname)).replace(/^([/\\])+/, '');
    if (path.includes('..')) throw new Error('ongeldig pad');
    let file = join(root, path || 'index.html');
    if ((await stat(file).catch(() => null))?.isDirectory()) file = join(file, 'index.html');
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Niet gevonden');
  }
}).listen(port, '127.0.0.1', () => {
  const url = `http://localhost:${port}`;
  console.log(`Interior Studio draait op ${url}  (stoppen: Ctrl+C)`);
  const open = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start ""' : 'xdg-open';
  if (!process.env.NO_OPEN) exec(`${open} ${url}`);
});
