#!/usr/bin/env node
/**
 * Startpunt van de online versie (fase 9), bijvoorbeeld op Railway: `npm start`.
 * Instellingen via omgevingsvariabelen (zie docs/ONLINE-BEHEER.md):
 *   APP_SECRET   lang willekeurig geheim (sessies en versleuteling van AI-sleutels), verplicht
 *   SETUP_TOKEN  eenmalige installatiecode om het eigen account aan te maken (en noodherstel)
 *   BUCKET, ENDPOINT, REGION, ACCESS_KEY_ID, SECRET_ACCESS_KEY   objectopslag (Railway Bucket)
 *   STORAGE_DIR  alternatief: opslag in een map (ontwikkelen/testen)
 *   PORT         poort (Railway zet die zelf)
 */
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp, APP_VERSION } from './server/cloud/app.mjs';
import { storageFromEnv } from './server/cloud/storage.mjs';

const here = dirname(fileURLToPath(import.meta.url));
if (process.env.NODE_ENV === 'production' && (!process.env.APP_SECRET || process.env.APP_SECRET.length < 32)) {
  console.error('APP_SECRET ontbreekt of is te kort (minimaal 32 tekens). Stel hem in bij de variabelen van de service.');
  process.exit(1);
}
const storage = storageFromEnv();
const handler = createApp({ storage, distDir: join(here, 'dist') });
const port = Number(process.env.PORT) || 8080;
const server = createServer(handler);
server.requestTimeout = 0; // grote uploads en back-ups mogen lang duren
server.headersTimeout = 65_000;
server.keepAliveTimeout = 61_000;
server.listen(port, process.env.HOST || '0.0.0.0', () => {
  console.log(`Interior Studio ${APP_VERSION} online-server op poort ${port} (opslag: ${storage.kind})`);
});
