# Verder ontwikkelen

Voor een ontwikkelaar, of voor Claude in een nieuwe chat met GitHub gekoppeld. Lees eerst `TECHNISCH-FASE-8.md` voor de app zelf. Dit document beschrijft de online laag uit fase 9.

## Stack

React 18, TypeScript (strict), Vite 5, Three.js r170 met React Three Fiber, Zustand, IndexedDB (idb). De server draait op Node 22 zonder framework (`node:http`). Voor S3 gebruikt hij aws4fetch, voor zip-bestanden fflate.

## Twee manieren van draaien, één codebasis

| Modus | Wanneer | Opslag |
|---|---|---|
| **Lokaal** | Artifact, `npm run dev`, `vite preview`, de oude startfile | IndexedDB en localStorage in de browser, sleutels in de sleutelhanger of een lokaal bestand |
| **Online** | `npm start` (`server.mjs`), zoals op Railway | Bucket (S3) of `STORAGE_DIR`. IndexedDB dient alleen als cache voor bestanden. |

Bij het opstarten vraagt `src/main.tsx` naar `/api/auth/state`. Komt er JSON met `mode: 'cloud'`, dan schakelt de app naar online. Dan laat hij eerst het inlogscherm zien of haalt hij de instellingen op, en laadt daarna pas de `App`. Komt er geen JSON, dan draait de app lokaal, precies zoals in fase 8.

`src/persistence/db.ts` is het enige punt waar de app gegevens leest en schrijft. Elke functie kiest met `isCloud()` tussen IndexedDB en `src/persistence/cloud.ts`. De rest van de app weet niet in welke modus hij draait.

## Mappen

```
server.mjs                 start voor Railway (npm start)
server/cloud/app.mjs       alle routes: auth, projecten, versies, prullenbak, bibliotheek,
                           instellingen, bestanden, back-up, opruimen, proxy- en AI-bewaking
server/cloud/auth.mjs      één eigenaar, scrypt, herstelcodes, ondertekende sessiecookie, limieten
server/cloud/data.mjs      indeling in de bucket, versies, prullenbak, opruimen, sloten per sleutel
server/cloud/storage.mjs   opslagdrivers: S3 (aws4fetch) en map (fs), met streaming
server/cloud/secrets.mjs   AES-256-GCM-versleuteling van AI-sleutels, gebruikslog in de bucket
server/ai.mjs, keyStore.mjs, productProxy.mjs   AI en productimport uit fase 8, met backends die je kunt inprikken
src/persistence/cloud.ts   client voor de API (projecten, bibliotheek, bestanden, instellingen, conflicten)
src/persistence/backup.ts  .istudio-backup maken en terugzetten (beide modi)
src/ui/cloud/              inlogscherm, opnieuw inloggen, Account, opslag en back-up
railway.json               bouw- en startopdracht, healthcheck
```

## Indeling van de bucket

```
auth/user.json                       eigenaar (hash, herstelcodes als hash, sessionVersion)
projects/<id>/current.json, meta.json
versions/<id>/<tijdstempel>.json     laatste 40, plus één per dag over 30 dagen
trash/<id>/<tijdstempel>.json        30 dagen
library/products.json, materials.json, collections.json
settings/app.json                    alleen sleutels die beginnen met "interior-studio"
assets/<id>.bin, <id>.json           bestanden en metadata, één keer geschreven, daarna ongewijzigd
secrets/ai-keys.json                 versleuteld met een sleutel afgeleid van APP_SECRET (HKDF)
logs/ai-usage-<jjjj-mm>.json
```

## Lokaal draaien

```bash
npm ci
npm run dev                          # lokale modus op http://localhost:5173
npm run build
STORAGE_DIR=/tmp/is-data APP_SECRET=$(openssl rand -hex 24) SETUP_TOKEN=installatiecode-123 \
  PORT=4200 node server.mjs          # online modus op http://localhost:4200
```

Je kunt S3 nabootsen met moto: `pip install "moto[server]" && moto_server -p 5005`. Maak een bucket aan en start met `BUCKET=… ENDPOINT=http://127.0.0.1:5005 REGION=us-east-1 ACCESS_KEY_ID=test SECRET_ACCESS_KEY=test`.

## Tests

```bash
npx tsc -b                           # typecontrole (gebruik -b, niet -p)
npx vitest run                       # unittests; met S3_TEST_ENDPOINT draait ook de S3-test
python3 tests/browser/fase9/fase9_online.py     # online acceptatietest (server op 4200, zie LEESMIJ)
```

De browsertests uit fase 6 tot 8 draaien tegen `vite preview` (lokale modus). Hoe je ze start, staat in `tests/browser/LEESMIJ.md`.

## Een nieuwe API-route toevoegen

1. Voeg de route toe aan `server/cloud/app.mjs`, binnen het blok dat een sessie vereist. Wijzigende verzoeken krijgen vanzelf de controle op dezelfde site en de verplichte header `x-interior-studio`.
2. Gebruik `assertKey` en `ID_RE` voor elke id die in een opslagsleutel terechtkomt.
3. Roep de route in de client aan via `api()` in `src/persistence/cloud.ts`. Die stuurt de header mee en handelt 401 af.
4. Schrijf er een test voor in `server/cloud/cloud.test.ts`.

## Regels die moeten blijven gelden

- AI-sleutels komen nooit in de frontend, de browseropslag, exports, back-ups of logregels.
- Er is geen openbare registratie. Een tweede account is alleen mogelijk met een codewijziging.
- Elke route behalve `/healthz`, `/api/auth/state|setup|login|recover` en de statische app vraagt om een sessie.
- Bestanden uit de opslag gaan altijd als download (`application/octet-stream`, `attachment`).
- Alle functies blijven werken zonder AI-sleutel of abonnement.
- De lokale modus moet blijven werken: die is nodig om projecten van oudere versies over te zetten.

## Publiceren

Zet een nieuwe versie op GitHub (`main`). Railway bouwt en publiceert die automatisch. Het versienummer staat op twee plaatsen: in `package.json` en in `APP_VERSION` in `server/cloud/app.mjs`.
