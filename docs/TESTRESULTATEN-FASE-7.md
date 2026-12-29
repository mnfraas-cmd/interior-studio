# Testresultaten fase 7

Getest op 29 december 2026 met de gebouwde app (`npm run build`, `vite preview`) in Chromium met WebGL 2 via ANGLE/SwiftShader (headless), venster 1440 × 900.

| Onderdeel | Resultaat |
| --- | --- |
| TypeScript (`tsc -b`, strict) | geen fouten |
| Unittests (`npm test`) | **213 / 213** geslaagd, 34 bestanden |
| Browserscenario fase 7 (`tests/browser/fase7_scenario.py`) | **36 / 36** geslaagd |
| Regressie fase 6B/6C (`fase6_acceptatie.py`) | **22 / 22** geslaagd |
| Regressie fase 6A, 3D-import (`fase6a_import.py`) | **15 / 15** geslaagd |
| Regressie behang, fase 4–5 (`behang_visueel.py`) | **15 / 15** geslaagd |
| Regressie maatwerk, FML-import en productbibliotheek, fase 2–5 (`maatwerk_en_regressie.py`) | **11 / 11** geslaagd |
| Schone installatie (`npm ci` + `npm run build` in een lege map) | geslaagd |
| `npm audit --omit=dev` | 0 kwetsbaarheden |

## Het testscenario uit de opdracht

Het startproject (`tests/browser/testwoning_fase6_ingericht.istudio`) is gemaakt met de **code van fase 6** (schema 5). Het bevat een woonkamer en keuken, vier geplaatste producten (waarvan één zonder prijs), PVC, laminaat, behang en twee verven. Zo is stap 1 echt het openen van een project uit fase 6. Het script dat het bestand maakt, staat in `tests/browser/fase7/maakFase6Project.test.ts.txt`. Producten en foto's zijn duidelijk gemarkeerde testgegevens ("Testbank", "Testfoto").

| Stap | Controle | Resultaat |
| --- | --- | --- |
| 1 | Project uit fase 6 geopend, gemigreerd naar één variant "Hoofdontwerp" | OK |
| 2 | Gedupliceerd naar drie varianten | OK |
| 3 | Variant B: laminaat, saliegroene wand, bank vervangen door een alternatief van 240 cm (met passingscontrole). Variant C: behang aan de keukenkant, dressoir verwijderd, gordijnen | OK |
| 4 | Varianten onafhankelijk: meubels, vloeren, behang en kleuren per variant, en het Hoofdontwerp onaangeroerd | OK |
| 5 | Twee varianten vanuit dezelfde camera; de beelden verschillen; totale kosten naast elkaar; voor/na-schuifregelaar | OK |
| 6 | Moodboard uit de productbibliotheek en materialen, automatisch ingedeeld, export als PNG (3174 × 2246) | OK |
| 7 | Kleurpalet uit de beelden als stalen op het bord. Palet per variant met HEX/RGB uit de texturen; geen verzonnen RAL/NCS | OK |
| 8 | Productoverzicht en budget; het product zonder prijs staat apart en telt niet als € 0 | OK |
| 9 | Hoeveelheden: behang 3 rollen × € 39,95 = € 119,85. PVC in wild verband: 126 planken (25,74 m² + 7 %) = 13 verpakkingen × 2,2 m² × € 34,95 = € 999,57. Meubels: aantal × stukprijs | OK |
| 10 | Boodschappenlijst per leverancier; status, leverdatum en afvinken; CSV en PDF | OK |
| 11 | Interieurplan-PDF A4 liggend (842 × 595 pt) met alle gekozen onderdelen, uit echte gegevens | OK |
| 12 | Opgeslagen, geëxporteerd (`.istudio`) en opnieuw geopend | OK |
| 13 | Behouden: drie varianten met eigen vloeren en meubels, het moodboard met de bestanden, bestelgegevens, het budget, de render met bestand, de camera's per variant, de raambekleding alleen in C, schema 6. Geen JavaScript-fouten | OK |

De volledige uitvoer staat in `docs/screenshots-fase7/resultaten.json`. Het voorbeeld-interieurplan staat in `docs/Interieurplan voorbeeld Variant B A4 liggend.pdf`.

## Gevonden en opgelost tijdens het testen

- **Oneindige rendering bij de collectiefilter.** Een Zustand-selector gaf bij elke aanroep een nieuwe array terug (React-fout #185). Er wordt nu gefilterd na het selecteren.
- **Verouderde zonneschaduw na het wisselen van werkgebied.** De regressietest van fase 6 "zon achter de muur" faalde: helder 187 tegenover 166 in fase 6. Oorzaak: App abonneerde zich op het werkgebied, waardoor `<Canvas shadows={false}>` opnieuw renderde en de schaduwinstelling van de renderer terugzette. Opgelost door het abonnement naar kleine deelcomponenten te verplaatsen. De test slaagt weer met dezelfde waarden als in fase 6.
- **Wanden ontbraken bij camera-opnames in de vergelijkingsmodus.** De cutaway volgde de vrije camera. Opnames vanuit een camera gebruiken nu volle muren; een overzicht van boven gebruikt lage muren.
- **Plankentelling in het budget** telde gesneden planken als hele planken en zette daar nog eens snijverlies bovenop (+28 %). Dat is nu eerlijk gerekend (zie de technische documentatie), en de kosten volgen hele verpakkingen.
- **Overige vondsten:**
  - De bovenbalk liep over op 1440 px.
  - In de PDF-boodschappenlijst stonden naam en merk zonder scheiding.
  - Er stond "1 posten" waar "1 post" hoort.
  - Bij materialen met plankvariaties ontbrak de miniatuur.
  - De Esc-toets in de moodboard-editor bewaarde nog niet geplaatste afbeeldingen niet.

## Beperkingen

- De browsertests draaien met software-WebGL (SwiftShader). Op een Mac met GPU is renderen sneller; de beelden zijn hetzelfde.
- Het PDF-voorbeeld in de app gebruikt de ingebouwde PDF-viewer van de browser. Headless Chromium toont die niet, daarom is het voorbeeldvlak in screenshot 11 grijs; de PDF zelf is gecontroleerd met pypdf (tekst, paginaformaat) en als afbeeldingen bekeken.
- Achtergrond verwijderen werkt alleen bij een effen achtergrond. Bij een drukke achtergrond meldt de editor dat in plaats van een slechte uitsnede te geven.
- Een leverdatum toont het datumformaat van de browser: in de Engelstalige testbrowser mm/dd/jjjj, op een Nederlandse Mac dd-mm-jjjj.
