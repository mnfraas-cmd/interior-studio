# Technische documentatie fase 8

## Overzicht

```
Browser (React)                        Lokaal Node-proces (vite / serve.mjs)          Externe diensten
───────────────                        ─────────────────────────────────────          ────────────────
src/integrations/aiClient.ts  ──HTTP──▶ server/ai.mjs  /__ai/*                ──HTTPS──▶ OpenAI, Anthropic,
  (alleen localhost, header             server/keyStore.mjs (sleutelhanger                 fal, Replicate
   x-interior-studio: 1)                  of ~/.interior-studio, mode 600)
src/import/productLink.ts     ──HTTP──▶ server/productProxy.mjs /__product-proxy ─HTTPS──▶ webshops (publieke
                                          (SSRF-bescherming, groottelimiet)                 pagina's, feeds, 3D)
```

De browser kent geen sleutels en praat nooit rechtstreeks met een AI-dienst. De server praat alleen met vaste basisadressen. In tests kunnen die via `INTERIOR_STUDIO_AI_BASE_*` naar de nagebootste diensten wijzen (alleen voor tests; zie `tests/browser/LEESMIJ.md`).

## Server

| Bestand | Rol |
| --- | --- |
| `server/keyStore.mjs` | Sleutels opslaan, lezen, wissen: macOS-sleutelhanger (`/usr/bin/security`, dienst "Interior Studio AI"), anders `~/.interior-studio/ai-keys.json` (600). Omgevingsvariabelen gaan voor. Naar buiten alleen `configured`, `source`, `…laatste4`. |
| `server/ai.mjs` | Routes `/__ai/status`, `/key`, `/test`, `/models`, `/llm`, `/jobs`, `/jobs/status`, `/jobs/cancel`, `/file`, `/schema`, `/price`, `/usage`. Vertaalt één interne vorm naar de Responses-API van OpenAI en de Messages-API van Anthropic (gestructureerde uitvoer via function/tool calling, webzoeken), en naar de queue-API van fal en de predictions-API van Replicate (status genormaliseerd naar queued/running/succeeded/failed/canceled). Uitvoerbestanden alleen van bekende hosts (Replicate met sleutel, `*.fal.media` zonder). Foutmeldingen in het Nederlands. Gebruikslogboek `~/.interior-studio/ai-usage.jsonl`. |
| `server/productProxy.mjs` | Publieke pagina's (`kind=page`), feeds (`json`, 5 MB) en 3D-bestanden (`model`, 200 MB) ophalen met DNS-controle tegen interne adressen. |

## Productimport (8.1)

`src/import/productSources.ts`: universele volgorde JSON-LD/microdata → platformfeed (Shopify `/products/<handle>.js`) → specificatietabel met labels → Open Graph. Elk veld heeft een bron, een betrouwbaarheid ("zeker"/"controleren") en waar mogelijk het letterlijke citaat. Ongelabelde getallenreeksen zijn alleen een hint. Geen merkspecifieke regels.

`src/integrations/productAi.ts`: herkenning met strikte validatie (maat alleen met bewijs, altijd "controleren"); foto naar 3D via een recept (`recipes.ts`), live schema (`inputForSchema`) en prijs, toestemming, opdracht, wachten met backoff en annuleren, downloaden. `src/core/normalizeModel.ts` brengt het model naar de bevestigde maten (beide oriëntaties geprobeerd, per as geschaald, op de vloer) en meldt de afwijking.

Extra formaten in `src/import/modelImport.ts`: FBX, Collada, USDZ, 3MF, STL, PLY via de loaders van three.

## Material Studio (8.2)

| Bestand | Inhoud |
| --- | --- |
| `src/core/materialMaps.ts` | Lichtcorrectie (delen door sterk vervaagde helderheid), hoogtekaart (hoogdoorlaat), normal map (Sobel, omwikkelend), ruwheid en AO uit hoogte, detailscore. Puur en getest. |
| `src/core/floorProcess.ts` | (fase 6B) bijsnijden, nerf, perspectief, naadloos, plankvarianten; nieuw `pickDiverse` kiest de meest verschillende varianten. |
| `src/ui/material/pbrGenerate.ts` | Bewaart geschatte kaarten met `origin: 'geschat'` (max. 1024 px). |
| `src/import/materialLink.ts` | Materiaalgegevens en afbeeldingen van een link (rol, rapport, aansluiting, verspringing, plank, pakinhoud). |
| `src/integrations/materialAi.ts` | Optionele herkenning van soort en oppervlak; maat alleen als leesbaar met bron. |
| `src/ui/ai/MaterialStudioDialog.tsx` | Ingang voor vloer (vloerwizard), behang (behangwizard met link) en overige materialen. |

Nieuwe categorieën: parket, laminaat, beton, stuc, fluweel, linnen, bouclé, leer, vloerkleden, met passende oppervlakte-instellingen (sheen voor stoffen).

## Renderen (8.3)

**Path tracing** (`src/viewport/pathTrace.ts`) gebruikt `three-gpu-pathtracer` 0.0.23 (MIT; de laatste versie die three r170 ondersteunt) met `three-mesh-bvh` 0.7.8. De BVH wordt in een webworker gebouwd. Onze patroonshader (planken, tegels, behangbanen) draait niet in de path tracer, daarom wordt elk patroonoppervlak vooraf met **dezelfde GLSL-code** in UV-ruimte naar een textuur gebakken (320 px/m, randen gedilateerd), zodat legpatroon, voegen, kleurvariatie en behangaansluiting gelijk blijven. Per frame wordt één tegel van het beeld berekend (2 × 2 tegels), zodat de interface reageert en annuleren direct werkt. Daarna optioneel de randbewarende ruisfilter van de bibliotheek, en dezelfde nabewerking als de rasterrender (belichting, witbalans, toonweergave, contrast). Hemel: eigen HDRI (RGBE) of een neutrale gradiënt. Bekende beperking: reliëfkaarten van gebakken patroonoppervlakken worden niet meegenomen. `WebGLPathTracer.dispose()` van 0.0.23 bevat een fout; we ruimen de onderdelen zelf op.

**Dieptekaart** voor AI: `RenderEngine` met `pass: 'depth'` (lineaire diepte tot 12 m, zwart = ver).

**AI-visualisatie** (`src/integrations/visualiseAi.ts`, `src/ui/ai/VisualiseDialog.tsx`): vaste Engelse opdracht per sfeer plus een behoudsinstructie; recepten voor Kontext (bewerkt de render), Kontext multi (met referenties), Depth en Canny. Renders hebben nu `engine` en, voor AI-beelden, `ai: { provider, model, mode, prompt, sourceRenderId }`.

## AI-ontwerper, assistent en shopper (8.4–8.6)

`src/core/designActions.ts` is de enige manier waarop AI het project verandert: `move`, `rotate`, `add_product`, `remove`, `replace_product`, `set_material`. Geen acties voor muren, deuren of ramen. `checkActions` voert de acties na elkaar uit op een kopie en controleert met `placementConflicts` (muren, meubels, openingen, ruimte, hoogte), de draaicirkel van deuren (`doorSwingPolygon`) en de doorloop vóór een meubel (minimaal 60 cm, waarschuwing). Vergrendelingen staan in `project.aiLocks` (producten en oppervlakken). `applyActions` past alleen geldige acties toe binnen één `commit` (één undo-stap). Een ontwerpvoorstel wordt eerst als variant gedupliceerd.

`src/integrations/designerAi.ts` maakt een feitelijke projectsamenvatting (meters, coördinaten, rotatieconventie, deuren en draairichting, meubels, vergrendelingen, bibliotheek) en vraagt gestructureerde uitvoer. De Personal Shopper gebruikt webzoeken; elke link wordt daarna door de app zelf opgehaald en gelezen met dezelfde extractor als de Product Studio. Alleen pagina's met naam en prijs of maten worden getoond.

## Rekenfout 8.9

`materialPurchase` in `src/core/planning.ts` is nu de enige berekening voor boodschappenlijst en budget. Met een pakinhoud en een prijs per m² of liter is de eenheid "verpakking" met stukprijs prijs × pakinhoud: 10 pakken van 2,2 m² à € 30/m² = € 660.

## Tests

- Unit: `npm test` (o.a. `server/ai.test.ts` tegen een lokale nep-HTTP-server, `materialMaps`, `floorProcess`, `designActions`, `planning`, `productSources`, `normalizeModel`).
- Browser fase 8: `tests/browser/fase8/` (zie `tests/browser/LEESMIJ.md`).
- `nagebootste_diensten.mjs` is uitsluitend testinfrastructuur en zit niet in de gebouwde app.
