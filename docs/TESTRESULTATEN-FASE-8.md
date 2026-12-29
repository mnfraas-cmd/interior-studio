# Testresultaten fase 8

Getest op 29 december 2026 met de gebouwde app (`npm run build`, `vite preview`) in Chromium met WebGL 2 via ANGLE/SwiftShader (headless, softwarematige GPU), venster 1440 × 900.

**Belangrijk:** er zijn geen echte AI-aanroepen gedaan (afspraak: geen testkosten; de ontwikkelomgeving heeft ook geen internet). Alle AI-functies zijn getest tegen nagebootste diensten met de gedocumenteerde antwoordvormen van OpenAI, Anthropic, fal en Replicate. Daarmee is de hele keten getest (instellingen, sleutelopslag, toestemming, versturen, wachtrij, voortgang, annuleren, ophalen, valideren, normaliseren, labelen, opslaan), maar niet de kwaliteit van echte AI-resultaten. Welke tests je zelf nog doet met je eigen sleutels staat in `AI-KOPPELINGEN.md`.

| Onderdeel | Resultaat |
| --- | --- |
| TypeScript (`tsc -b`, strict) | geen fouten |
| Unittests (`npm test`) | **248 / 248** geslaagd, 39 bestanden (35 nieuw in fase 8, o.a. 12 servertests tegen een lokale nep-HTTP-server) |
| Acceptatiescenario fase 8, 15 stappen (`fase8/fase8_acceptatie.py`) | **16 / 16** geslaagd |
| AI-hulp: ontwerper, vergrendeling, shopper, assistent (`fase8/fase8d_ai_hulp.py`) | **13 / 13** geslaagd |
| Product Studio met AI-3D-model (`fase8/fase8a_productstudio.py`) | geslaagd, geen fouten |
| Material Studio, behang van link, vloer met kaarten (`fase8/fase8b_materialen.py`) | geslaagd, geen fouten |
| AI-visualisatie, voor/na, beide opslaan (`fase8/fase8c_visualisatie.py`) | geslaagd, geen fouten |
| Path tracing naast raster, 1280 × 720 (`fase8/fase8c_pathtracing.py`) | geslaagd (32 samples in 409 s op de software-GPU; op een Mac met GPU een fractie daarvan) |
| Regressie fase 7 (`fase7_scenario.py`) | **36 / 36** geslaagd |
| Regressie fase 6B/6C (`fase6_acceptatie.py`) | **22 / 22** geslaagd |
| Regressie fase 6A, 3D-import (`fase6a_import.py`) | **15 / 15** geslaagd |
| Regressie behang, fase 4–5 (`behang_visueel.py`) | **15 / 15** geslaagd |
| Regressie maatwerk, FML-import en productbibliotheek, fase 2–5 (`maatwerk_en_regressie.py`) | **11 / 11** geslaagd |
| `npm audit --omit=dev` | 0 kwetsbaarheden |

In de regressiescripts zijn alleen de knoppen bijgewerkt die bewust zijn veranderd: "Materiaal toevoegen" en "Product toevoegen" openen nu de studio's, de editors heten "Handmatig" en "Producteditor (handmatig)". Het fase 7-scenario zet het budget eerst zichtbaar (staat nu standaard verborgen).

## Het acceptatiescenario (brief 8.10)

Uitgangspunt: het ingerichte testproject uit fase 6 (`testwoning_fase6_ingericht.istudio`). Producten en webshops zijn generieke testgegevens; het PVC-staal is `tests/browser/pvc-staal.jpg`.

| Stap | Controle | Resultaat |
| --- | --- | --- |
| 1 | Bestaand woningproject geopend | OK |
| 2 | Webshoplink geïmporteerd | OK |
| 3 | Productgegevens met bron en foto's opgehaald | OK |
| 4 | Origineel 3D-model gezocht (testpagina heeft er geen: eerlijk gemeld) | OK |
| 5 | AI-3D-model gemaakt via de (nagebootste) dienst en naar de echte maten gebracht | OK |
| 6 | Werkelijke afmetingen gecontroleerd en bevestigd (320 × 176 × 74 cm) | OK |
| 7 | Meubel in de woning geplaatst met exacte maten en AI-label | OK |
| 8 | Vloer vanuit PVC-staal: plankmaat exact, geschatte reliëfkaarten, in de keuken gelegd | OK |
| 9 | Behang geïmporteerd met rol 52 cm, rapport 64 cm, verspringend (32 cm) | OK |
| 10 | Alternatief ontwerp met AI als nieuwe variant; geweigerde acties niet uitgevoerd | OK |
| 11 | Indeling gecontroleerd en handmatig aangepast (fauteuil x = 5,20 m) | OK |
| 12 | Render met path tracing | OK |
| 13 | AI-visualisatie via de (nagebootste) dienst, gelabeld als AI-bewerkt | OK |
| 14 | Voor/na naast elkaar vergeleken; maat voor ontwerpbehoud berekend | OK |
| 15 | Alles opgeslagen en heropend: varianten, render + AI-beeld (gekoppeld), materialen; geen API-sleutels in het project | OK |
| – | Geen fouten in de pagina | OK |

Opmerkingen:
- Stap 4: de testpagina biedt geen 3D-model aan; de app meldt dat en gaat door naar stap 5. Het herkennen van een origineel model op de pagina of in de productfeed (GLB, USDZ, ZIP) is getest in de unittests van `productSources`; het importeren zelf gebruikt dezelfde 3D-import als fase 6A (regressie 15/15).
- Stap 12 gebruikt het snelle voorbeeld van path tracing (640 × 360, 16 samples) vanwege de software-GPU van de testomgeving. Voorbeelden in volle grootte staan in `docs/voorbeelden-renders/`.
- Stap 14: de nagebootste dienst geeft de render terug, dus de overeenkomst is hier per definitie hoog. Met een echt model meet dezelfde vergelijking hoeveel het beeld afwijkt.

## AI-hulp (fase8d_ai_hulp.py)

| Controle | Resultaat |
| --- | --- |
| Ontwerper: 5 acties ontvangen en gecontroleerd | OK |
| Ontwerper: dressoir in de draaicirkel van de deur geweigerd | OK |
| Ontwerper: muur verwijderen geweigerd | OK |
| Ontwerper: fauteuil verplaatsen en vloer wijzigen toegestaan | OK |
| Goedgekeurd voorstel is een nieuwe variant | OK |
| Nieuwe variant: fauteuil verplaatst, vloer is laminaat, bank (vergrendeld) en dressoir op hun plek | OK |
| Origineel “Hoofdontwerp” ongewijzigd | OK |
| Muur w-noord bestaat nog | OK |
| Shopper: alleen het bestaande product getoond (1 van 2) | OK |
| Shopper: niet-bestaande link apart gemeld | OK |
| Shopper → Product Studio opent met de link en haalt de gegevens op | OK |
| Assistent beantwoordt de vraag | OK |
| Geen fouten in de pagina | OK |

## Gevonden en opgelost tijdens het testen

- **Ruwheidskaart maakte vloeren glanzender.** De geschatte ruwheidskaart bevatte absolute waarden, maar three.js vermenigvuldigt de kaart met de ruwheid van het materiaal. Daardoor werd een PVC-vloer ongeveer 40 % glanzender en faalde de regressietest "zon achter de muur" (weerspiegeling van het raam in de vloer). De kaart is nu een factor tussen 0,8 en 1,0; test weer 22/22.
- **Nagebootste dienst op poort 4190 onbereikbaar.** Node's `fetch` weigert sommige poorten ("bad port"). Testpoort is nu 4185 (alleen testinfrastructuur).
- **Fout in three-gpu-pathtracer 0.0.23**: `dispose()` verwijst naar een niet-bestaand veld. Wij ruimen de onderdelen nu zelf op.
- **BVH bouwen** vroeg om een worker; die is toegevoegd, zodat de interface ook reageert tijdens het voorbereiden.
- **Dubbele productnaam** in de controlemeldingen van AI-acties verwijderd.
- **Bevestigingsvlag "AI-schatting"** stond dubbel in de herkenning; opgeschoond.

De volledige uitvoer staat in `docs/screenshots-fase8/resultaat_acceptatie.json` en `resultaat_8d.json`.
