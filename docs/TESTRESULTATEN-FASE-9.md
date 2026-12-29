# Testresultaten fase 9

Datum: 29 december 2026. Getest met de gebouwde versie 0.9.0 en de echte server (`node server.mjs`). De browser was Chromium via Playwright, met WebGL2 via SwiftShader.

## Online acceptatietest (`tests/browser/fase9/fase9_online.py`)

De test is twee keer gedraaid: één keer met de mapopslag en één keer met S3-opslag via moto, die zich gedraagt als de Railway-bucket. **18 van 18 controles slaagden in beide runs.**

| # | Controle | Map | S3 |
|---|---|---|---|
| 1a | Zonder inloggen geen toegang tot projecten (401) | ✓ | ✓ |
| 1 | Account aangemaakt met installatiecode, ingelogd, 10 herstelcodes | ✓ | ✓ |
| — | AI-sleutels versleuteld op de server, niet in de browser of in localStorage | ✓ | ✓ |
| 2 | Bestaand woningproject (`.istudio`) geïmporteerd en online opgeslagen | ✓ | ✓ |
| 4 | Originele materialen en texturen behouden: 9 van 9 bestanden online | ✓ | ✓ |
| 3 | Eigen 3D-model (GLB) geüpload, byte voor byte gelijk (166.832 bytes) | ✓ | ✓ |
| 6 | Product in de woning geplaatst en automatisch opgeslagen | ✓ | ✓ |
| 5 | PVC-vloer uit een staal gemaakt en in de keuken gelegd | ✓ | ✓ |
| 7 | Behang op ware grootte (rol 52 cm, rapport 64 cm) op een wand gezet | ✓ | ✓ |
| 8 | Render gemaakt in de browser en online in het project bewaard | ✓ | ✓ |
| 9 | AI-ontwerper online: 5 voorstellen ontvangen en gecontroleerd, gebruik geregistreerd | ✓ | ✓ |
| 10 | Binnen ongeveer 2 seconden na een wijziging automatisch opgeslagen | ✓ | ✓ |
| 11 | Uitgelogd (daarna 401), opnieuw ingelogd, project opent weer | ✓ | ✓ |
| 12 | Andere computer (lege browser): inloggen, project en bestanden van de server geladen | ✓ | ✓ |
| — | Twee computers tegelijk: conflictkeuze getoond, de andere versie staat in de versiegeschiedenis | ✓ | ✓ |
| 13 | Export als `.istudio` en back-up zonder sleutels; project verwijderd en uit de back-up teruggezet op computer B | ✓ | ✓ |
| — | Wachtwoord hersteld met een herstelcode; andere sessies uitgelogd (401) | ✓ | ✓ |
| — | Geen paginafouten en geen CSP-meldingen | ✓ | ✓ |

AI werd getest met nagebootste diensten op de eigen machine. Er zijn geen kosten gemaakt. Screenshots en de ruwe resultaten staan in `docs/screenshots-fase9/`.

## Unittests (`npx vitest run`)

**266 van 266 geslaagd** (41 bestanden), inclusief:

- `server/cloud/cloud.test.ts`, 17 tests:
  - beveiligingsheaders, 401 zonder sessie, installatiecode en wachtwoordeisen, cookievlaggen
  - verzoeken van andere sites geweigerd, vervalste cookie geweigerd
  - conflict 409 en geforceerd opslaan met versie, prullenbak, ongeldige id's
  - bibliotheek, instellingenfilter, bestanden byte voor byte gelijk
  - inhoud van de back-up, opruimen als proef, versleutelde sleutels die niet in de back-up staan
  - herstelcode, limiet op verzoeken (429)
- `server/cloud/s3.test.ts`: S3-driver tegen moto, met een gestreamd bestand van 3 MB.

Typecontrole (`npx tsc -b`) is foutloos.

## Regressie in lokale modus

| Test | Resultaat |
|---|---|
| maatwerk_en_regressie | 11 / 11 |
| behang_visueel | 15 / 15 |
| fase6a_import | 15 / 15 |
| fase6_acceptatie | 22 / 22 |
| fase7_scenario | alle controles geslaagd |
| fase8_acceptatie | 16 / 16 |
| fase8a_productstudio, fase8b_materialen, fase8c_visualisatie | geen fouten |
| fase8d_ai_hulp | 13 / 13 |
| fase8c_pathtracing | raster 13 s, path tracing 64 samples, geen fouten |

### Gevonden en opgelost

- **Bovenbalk op 1440 px.** In fase7_scenario raakte de navigatie onder de variantkeuze door de extra knop. De navigatie houdt nu altijd zijn ruimte en de naam en variant worden smaller. Daarna slaagde fase7_scenario weer.

## Live op Railway (29 december 2026)

- Vaste URL: https://interior-studio-production-6e509bbe.up.railway.app
- `/healthz` geeft `{"ok":true,"version":"0.9.0"}`.
- De eigenaar heeft het account aangemaakt met de installatiecode en de app werkt online.
- Gevonden bij het online zetten en opgelost:
  - Railway installeerde geen ontwikkelgereedschap. Het bouwgereedschap is nu een gewone dependency en er is een aparte `build:online` zonder testtypes.
  - Met een te korte `APP_SECRET` weigert de server te starten (502). Dat is zo bedoeld; de waarde is verlengd.
