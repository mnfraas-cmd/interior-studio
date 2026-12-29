# Browsertests (WebGL)

Deze tests draaien de gebouwde app in een echte Chromium met WebGL 2 (ook headless, via ANGLE/SwiftShader) en meten op pixels.

```
npm run build && npx vite preview --port 4173 &
pip install playwright pillow && playwright install chromium
python3 tests/browser/behang_visueel.py        # rapport, verspringende aanzet, raam, doorlopende hoeken
python3 tests/browser/maatwerk_en_regressie.py # maatwerkeditor, kast rondom deur, varianten, FML-import, productbibliotheek
python3 tests/browser/fase6a_import.py         # 3D-import: GLB met ingebedde texturen, fluweel, glas, Draco, Meshopt, OBJ+MTL, export/import
python3 tests/browser/maak_testwoning.py       # maakt testwoning.json (woonkamer + keuken, ramen op het zuiden, lampen, camera's)
python3 tests/browser/fase6_acceptatie.py      # vloerwizard, doorlopend PVC, behang-wizard, daglicht, avondlicht, camera's,
                                               # rondlopen, maatwerkkast in hout, gekoppelde lamp, 2560×1440-render, export/import
python3 tests/browser/fase7_scenario.py        # fase 7: het scenario van 13 stappen (varianten, vergelijken, moodboard, paletten,
                                               # productoverzicht, budget, hoeveelheden, boodschappenlijst, interieurplan-PDF,
                                               # opslaan en heropenen); start van testwoning_fase6_ingericht.istudio
```

`testwoning_fase6_ingericht.istudio` is gemaakt met de broncode van fase 6 (schema 5), zodat de test echt een project uit
fase 6 opent. Het maakscript staat in `fase7/maakFase6Project.test.ts.txt` (draai het als vitest-test in een kopie van de
broncode van fase 6); de testfoto's en texturen staan in `fase7/`.

Screenshots komen in deze map (`p5v_*.png`, `p5m_*.png`); fase 6 schrijft naar `uitvoer/`, fase 7 naar `uitvoer/fase7/`
(met `resultaten.json`, de geëxporteerde PDF's, CSV en het projectpakket).

## Fase 8 (AI, Product Studio, Material Studio, path tracing)

De AI-tests draaien tegen **nagebootste diensten** (`fase8/nagebootste_diensten.mjs`): een kleine lokale server die de
gedocumenteerde antwoordvormen van OpenAI, Anthropic, fal en Replicate teruggeeft. Dit is uitsluitend testinfrastructuur;
er gaat niets naar internet en er worden geen kosten gemaakt. Het "gegenereerde" 3D-model is een bestaand testmodel en de
"visualisatie" is de render zelf. De webshops zijn generieke testpagina's (`testwinkel_*.html`) via een onderschepte proxy.

```
npm run build
node tests/browser/fase8/nagebootste_diensten.mjs 4185 &
B=http://127.0.0.1:4185
INTERIOR_STUDIO_HOME=/tmp/ishome INTERIOR_STUDIO_NO_KEYCHAIN=1 \
INTERIOR_STUDIO_AI_BASE_OPENAI=$B/openai INTERIOR_STUDIO_AI_BASE_ANTHROPIC=$B/anthropic \
INTERIOR_STUDIO_AI_BASE_REPLICATE=$B/replicate INTERIOR_STUDIO_AI_BASE_FAL=$B/falqueue \
INTERIOR_STUDIO_AI_BASE_FAL_PLATFORM=$B/falplatform INTERIOR_STUDIO_AI_BASE_FAL_OPENAPI=$B/falopenapi \
npx vite preview --port 4180 --strictPort &

python3 tests/browser/fase8/fase8_acceptatie.py      # het scenario van 15 stappen uit de opdracht (BASE=http://localhost:4180)
python3 tests/browser/fase8/fase8a_productstudio.py  # AI-instellingen, Product Studio, AI-3D-model, plaatsen
python3 tests/browser/fase8/fase8b_materialen.py     # Material Studio (fluweel + AI-herkenning), behang van link, vloer uit staal
python3 tests/browser/fase8/fase8c_visualisatie.py   # render → AI-visualisatie → voor/na → beide opslaan
python3 tests/browser/fase8/fase8d_ai_hulp.py        # ontwerper (controle, nieuwe variant, vergrendeling), shopper, assistent
BASE=http://localhost:4173 python3 tests/browser/fase8/fase8c_pathtracing.py  # raster en path tracing van dezelfde camera
```

Poort 4190 en hoger kan Node's `fetch` weigeren ("bad port"); gebruik daarom 4185 voor de nagebootste diensten.

## Fase 9: online versie

```
npm run build
node tests/browser/fase8/nagebootste_diensten.mjs 4185 &
B=http://127.0.0.1:4185
rm -rf /tmp/is-cloud-data
STORAGE_DIR=/tmp/is-cloud-data APP_SECRET=$(printf 'a%.0s' {1..48}) SETUP_TOKEN=test-installatiecode-9876 PORT=4200 \
INTERIOR_STUDIO_AI_BASE_OPENAI=$B/openai INTERIOR_STUDIO_AI_BASE_ANTHROPIC=$B/anthropic \
INTERIOR_STUDIO_AI_BASE_REPLICATE=$B/replicate INTERIOR_STUDIO_AI_BASE_FAL=$B/falqueue \
INTERIOR_STUDIO_AI_BASE_FAL_PLATFORM=$B/falplatform INTERIOR_STUDIO_AI_BASE_FAL_OPENAPI=$B/falopenapi \
node server.mjs &
python3 tests/browser/fase9/fase9_online.py
```

Met S3 (moto): `moto_server -p 5005 &`, maak de bucket aan (`curl -X PUT http://127.0.0.1:5005/is-test`). Start de server dan met
`BUCKET=is-test ENDPOINT=http://127.0.0.1:5005 REGION=us-east-1 ACCESS_KEY_ID=test SECRET_ACCESS_KEY=test` in plaats van `STORAGE_DIR`,
en draai de test met `DATA=/bestaat-niet`.
