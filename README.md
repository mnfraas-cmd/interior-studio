# Interior Studio

Een webapplicatie voor persoonlijk interieurontwerp: je eigen woning nauwkeurig nabouwen, inrichten en visualiseren.

Dit is **fase 9: zelfstandige online webapplicatie** (versie 0.9.0). Interior Studio draait nu ook als website met een vaste URL op Railway. Je logt in als enige eigenaar, je projecten en bestanden staan in een privé bucket, de app slaat automatisch op, er is versiegeschiedenis en je kunt op elk apparaat verder werken. Alle functies uit fase 1 tot 8 zijn gelijk gebleven. De lokale modus (artifact, `npm run dev`) werkt nog steeds.

**Online beheer:** `docs/ONLINE-BEHEER.md` (online zetten, beheer, updates), `docs/BACKUP-EN-HERSTEL.md`, `docs/KOSTEN-HOSTING.md`, `docs/VERDER-ONTWIKKELEN.md`, `docs/TESTRESULTATEN-FASE-9.md`, `docs/WIJZIGINGEN-FASE-9.md`.

```bash
npm ci && npm run build && npm start        # online modus; zie ONLINE-BEHEER.md voor de variabelen
```

## Fase 8 en eerder

Dit is **fase 8: AI-integratie, echte producten en fotorealistische visualisaties**. Nieuw: de **Product Studio** (product van een webshoplink, foto of 3D-bestand, met het originele 3D-model of een AI-model op echte maten), de **Material Studio** (vloer uit een staal, behang van een webshoplink, stoffen en andere materialen met reliëfkaarten), **path tracing** in de browser, **AI-visualisaties** vanuit een render, en **AI-hulp** (ontwerper, Personal Shopper, assistent) met controle vooraf en goedkeuring. AI is optioneel en werkt met je eigen sleutels; alles uit fase 1–7 werkt zonder AI, en projecten uit eerdere fasen openen gewoon.

Documentatie: `docs/GEBRUIKERSHANDLEIDING-FASE-8.md`, `docs/AI-KOPPELINGEN.md`, `docs/EXTERNE-KOSTEN.md`, `docs/TECHNISCH-FASE-8.md`, `docs/TESTRESULTATEN-FASE-8.md`.

## Lokaal starten

Nodig: [Node.js](https://nodejs.org) 20 of nieuwer.

```bash
cd interior-studio
npm install
npm run dev
```

Open daarna het adres dat in de terminal verschijnt (meestal http://localhost:5173).

### Gebouwde versie direct starten

In `Interior-Studio-fase-8-app.zip` staat de gebouwde app. Pak het uit en dubbelklik op **Start Interior Studio.command** (Mac), of typ in die map `node serve.mjs`. De app opent op http://localhost:4321. Alleen Node.js is nodig; `npm install` niet.

> Let op: de browser bewaart projecten en de bibliotheek per adres. `npm run dev` (poort 5173) en de gebouwde versie (poort 4321) hebben elk hun eigen opslag. Gebruik **Exporteren** om een project mee te nemen.

| Commando | Wat het doet |
| --- | --- |
| `npm test` | Unittests (266 in 41 bestanden, incl. online server): geometrie, FML-import, opslag en migratie, producten, materialen en calculators, maatwerk, 3D-import, licht, varianten, budget en boodschappenlijst, kleurpaletten, plattegrondtekening, achtergrond verwijderen, moodboard-indeling, product vervangen, koppelingsregistry, AI-server (tegen een nep-HTTP-server), productimport, Material Studio, AI-ontwerpacties |
| `npm run serve` | Bouwt en serveert de app zoals in de gebouwde versie (met productproxy) |
| `npm run typecheck` | Controleert de TypeScript-typen |
| `npm run build` | Productieversie in `dist/` |
| `npm run preview` | Serveert de productieversie lokaal |

## Je woning importeren

1. Klik in de bovenbalk op **Floorplanner importeren** (of **Nieuw project → Floorplanner-bestand**).
2. Kies je `.fml`-bestand. Je ziet eerst een **importoverzicht**: eenheid (met onderbouwing), verdiepingen, muren, diktes, hoogtes, ramen en deuren, afgeleide ruimtes met oppervlakken, wat ontbreekt en wat niet wordt ondersteund.
3. Ontbreken er maten, dan kun je ze in het overzicht aanvullen. Onderaan staat een **controle van referentiematen**: bestand naast import.
4. Kies **Nieuw project** of **Toevoegen aan huidig** en klik op **Importeren**.

Het resultaat bestaat uit gewone, bewerkbare muren, openingen en vloeren. Geen afbeelding en geen statisch model.

## Wat werkt in fase 2

**Bouwen**
- **Muur** (W): klik punt na punt. Typ tijdens het tekenen een maat en druk op Enter voor een exacte lengte. Dubbelklik of Esc stopt.
- **Ruimte** (R): twee hoeken leveren vier muren plus een vloer op.
- **Deur** (D), **Raam**, **Doorgang**: klik op een muur. Ze snijden een echte opening in de muur, met dagkanten, borstwering en latei.
- **Vloer** (A): een vloer met een vrije contour.
- **Maatlijn** (M): klik twee punten.
- **Ruimtes maken uit muren**: maakt vloeren voor alle gesloten ruimtes die nog geen vloer hebben.
- **Aansluitingen**: muuruiteinden sluiten automatisch aan. Hoeken krijgen een verstek, T-aansluitingen worden afgekapt op het wandvlak.
- **Bewerken**: muurpunten, vloerpunten en maatlijnpunten kun je verslepen. Aangesloten muren rekken mee. Lengte, hoek, dikte, hoogte en coördinaten pas je exact aan in het eigenschappenpaneel.
- **Snapping**: op eindpunten, hoeken van wandcontouren, hartlijnen van muren, hoeken van 15° en het raster. Een rode markering toont waarop gesnapt wordt.
- **Wandvlakken**: iedere muur heeft twee wandvlakken. Je selecteert ze in 3D of in het eigenschappenpaneel. Je ziet de ruimte waar het vlak naar kijkt, de lengte en het bruto en netto oppervlak.

**Onderleggers**
- PNG, JPG of een pagina uit een PDF.
- Kalibreren: klik twee punten en vul de werkelijke afstand in.
- Instellingen voor transparantie, positie, rotatie, zichtbaarheid en vergrendeling.

**3D**
- Drie muurweergaven: **Volledig**, **Doorkijk** (muren tussen jou en het kijkpunt worden laag, zodat je het interieur ziet) en **Laag** (alle muren 90 cm).

**Opslag**
- Automatisch opslaan in de browser (IndexedDB), standaard aan. Je zet het aan of uit in de onderbalk.
- Wijzigingen die binnenkomen terwijl er wordt opgeslagen, gaan niet verloren: ze worden direct in een volgende opslagronde meegenomen.
- Exporteren als `.istudio`-pakket (ZIP met `project.json`, `manifest.json` en `assets/`), inclusief onderleggers. Straks komen daar ook texturen en 3D-modellen bij.
- Openen werkt met `.istudio` en met het `.istudio.json`-bestand uit fase 1. Projecten uit fase 1 worden automatisch omgezet.
- Een nieuw project begint standaard als lege woning. De testkamer is optioneel.

## Producten (fase 3)

- **Bibliotheek:** onder **Producten**, met zoeken, categorieën, favorieten, dupliceren, bewerken en verwijderen.
- **Toevoegen:** via een webshoplink (gegevens worden alleen uitgelezen als de webshop ze gestructureerd publiceert; er wordt niets verzonnen), foto's per aanzicht, een 3D-model (GLB, glTF of OBJ, met voorvertoning, eenheid, proportionele schaal, oriëntatie en materialen) of handmatig.
- **Vereenvoudigde modellen:** parametrische basisvormen op de exacte productmaten, duidelijk gelabeld als "Vereenvoudigd model".
- **Plaatsen:** met de plaatsknop of door te slepen. Snapping tegen muren, draaien, dupliceren, exacte positie, hoogte boven de vloer, vrije ruimte tot muren en meubels, en een overlapwaarschuwing.
- **Projectpakket:** het `.istudio`-pakket bevat alle productfoto's, 3D-modellen en texturen.

## Materialen (fase 4)

- **Bibliotheek:** onder **Materialen**, met grote stalen, zoeken (ook op RAL/NCS-code), categorie, favorieten, dupliceren, bewerken en verwijderen. Projecten bewaren een eigen kopie.
- **Toevoegen:** productlink, productafbeelding, materiaalstaal, naadloze textuur, eigen foto's, kleur (HEX, RGB, RAL/NCS als eigen referentie, pipet) of PBR-bestanden. Per afbeelding geef je aan of het een textuur, staal, productfoto, sfeerfoto of eigen foto is; alleen een textuur komt op het oppervlak.
- **Textuureditor:** uitsnede met perspectiefcorrectie, draaien, spiegelen, kalibreren op een bekende afstand, maten invoeren, 3 × 3-herhaling met naadcontrole en voorzichtige kleurcorrectie. Het origineel blijft bewaard. Zonder bekende maat wordt een textuur niet getoond.
- **Behang:** rolbreedte, rollengte, rapport, horizontale herhaling, rechte/verspringende/vrije aanzet, exacte verspringing, draairichting, startpositie eerste baan, patroonoffset, doorlopend rondom hoeken of per wand opnieuw. Herhalend patroon, één baan of niet-herhalend paneel.
- **Fotobehang:** totale maat, paneelbreedte, positie op de wand, proportionele schaal en paneelverdeling in het wandaanzicht.
- **Tegels en vloeren:** tegel-/plankmaat, voeg en voegkleur, recht, halfsteens, visgraat, Hongaarse punt, diagonaal, wildverband, legrichting, vellingkant, kleur- en textuurvariatie (reproduceerbaar).
- **Toepassen:** slepen op een wandzijde, vloer, plafond, maatwerkobject of meubelonderdeel, of met het penseel klikken. Meubelonderdelen gelden per exemplaar. Alles zit in undo/redo.
- **Wandaanzicht (4):** de wand recht van voren met maten, openingen, banen, rapporten, meubels ervoor, patroon verschuiven, schaalstok en vergelijken met een ander materiaal.
- **Calculator:** behangrollen met patroonverlies en baanverdeling, tegels en planken op de werkelijke verdeling, verf, kosten per ruimte; aannames aanpasbaar.

## Maatwerk (fase 5)

- **Configuratoren:** inbouwkast, kast rondom deur of doorgang, tv-meubel/cinewall, open vakkenkast, roomdivider, dressoir, wandplanken, zitbank met opbergruimte en een eenvoudig keukenmeubel.
- **Kastconfigurator:** breedte, hoogte, diepte, plaat- en frontdikte, modules (toevoegen, verwijderen, dupliceren, verschuiven, eigen breedte en diepte), vakken (open, legplanken, draaideur, glasdeur, schuifdeuren, lades, doorkijk), grepen of greeploos, sokkel of poten, achterwand, bovenblad, uitsparingen, doorgangen met een kast erboven, bovenkasten en zitkussen.
- **Rondom bestaande architectuur:** start vanuit een deur, raam of doorgang (“Kast rondom opening”) of vanuit een wandzijde. De kast wordt berekend op de werkelijke wandmaat, kan tot het plafond doorlopen, krijgt een (ondiepere) kast boven de opening en wordt strak tegen de wand geplaatst. Controle op botsingen met muren, ramen, deuren en meubels en op de plafondhoogte.
- **Vrije meubelbouw:** blokken, platen, cilinders, afgeronde blokken en geëxtrudeerde vrije vormen; groeperen, dupliceren, uitlijnen, draaien, spiegelen en exact positioneren. Een configurator kun je ‘losmaken’ om alle onderdelen vrij te bewerken.
- **Materialen:** per rol (korpus, fronten, blad …) of per onderdeel, uit je materialenbibliotheek, op ware textuurschaal, met nerfrichting per onderdeel.
- **Editor:** 3D, voor-, zij- en bovenaanzicht met maatlijnen, onderdelenlijst (CSV) en eigenschappen; eigen ongedaan maken/opnieuw.
- **Opslag:** ontwerpen worden producten in je bibliotheek. Bij een geplaatst exemplaar kies je: alle exemplaren bijwerken of alleen dit exemplaar (eigen variant).

## 3D-import, vloeren, licht en renderen (fase 6)

- **3D-import (6A):** GLB/glTF/OBJ+MTL met ingebedde of losse texturen, Draco, Meshopt, KTX2; fluweel (sheen), glas, laklaag, vertexkleuren; importoverzicht met mislukte, ontbrekende en geblokkeerde bestanden; materiaal per slot aanpassen en herstellen. Een GLB wordt niet meer wit.
- **Vloer uit staal (6B):** van een foto naar een vloer op ware grootte met automatische uitsnede, nerfrichting en plankvariaties; blokverband erbij; voorvertoning bij daglicht en warm licht; leggen in meerdere ruimtes met doorlopend patroon en overgangsprofielen.
- **Behang-wizard (6B):** rolbreedte, rapport en aansluiting, met een voorstel voor de uitsnede van één rapport.
- **Licht (6C):** zon op datum, tijd en noordrichting (alleen door ramen), bewolkt/zonnig, lampen in lumen en Kelvin, lampen uit je bibliotheek werkend maken.
- **Weergaven:** Ontwerpen / Realistisch / Renderen; camerastandpunten met brandpunt, beeldverhouding en verticale correctie; rondlopen met botsing tegen muren; renderen tot 4K als PNG of JPG.

Zie [docs/3D-IMPORT.md](docs/3D-IMPORT.md), [docs/LICHT-EN-VISUALISATIE.md](docs/LICHT-EN-VISUALISATIE.md),
[docs/MAATWERK.md](docs/MAATWERK.md), [docs/MATERIALEN.md](docs/MATERIALEN.md), [docs/PRODUCTEN.md](docs/PRODUCTEN.md), [docs/TECHNISCHE-KEUZES.md](docs/TECHNISCHE-KEUZES.md) en [docs/FML-IMPORT.md](docs/FML-IMPORT.md).

## Project: varianten, moodboards, budget en interieurplan (fase 7)

- **Ontwerpvarianten:** maken (kopie of leeg), dupliceren, hernoemen, verwijderen, wisselen (ook via de keuzelijst in de bovenbalk), als definitief markeren. Meubels, vloeren, behang, verf, raambekleding, lampen, maatwerk, camera's en renders horen bij een variant; de plattegrond wordt gedeeld, tenzij je een variant een eigen plattegrond geeft. Meubels en afwerkingen kopieer je gericht naar andere varianten.
- **Vergelijken:** 2–4 varianten naast elkaar in 2D, 3D, realistisch, opgeslagen renders, materiaalpaletten of totale kosten, vanuit dezelfde camera (of per variant een eigen camera), met een voor/na-schuifregelaar.
- **Moodboards:** vrije editor met productfoto's, materiaalstalen, verfkleuren, renders, eigen uploads, tekst en notities; slepen, schalen, draaien, bijsnijden, achtergrond weghalen (lokaal), uitlijnen, lagen, groeperen, indelingsvoorstellen, kleurpalet uit de beelden, ongedaan maken; export als PNG, JPG en PDF.
- **Materialen en kleuren:** palet per variant en ruimte, met stalen en de gegevens die bekend zijn; kleuren gemeten uit de echte texturen en productfoto's. Geen verzonnen fabrikantcodes.
- **Productoverzicht, budget en boodschappenlijst:** hoeveelheden uit de calculators (snijverlies, rollen, verpakkingen), prijzen uit de bibliotheken, bestelstatus, leverdatum, alternatieven, afvinken, groeperen per leverancier, export naar CSV en PDF. Ontbrekende prijzen tellen nooit als € 0.
- **Interieurplan als PDF:** kies zelf de onderdelen en de volgorde, A4 of A3, staand of liggend.
- **Collecties en vervangen:** eigen collecties in beide bibliotheken; een geplaatst meubel vervangen door een alternatief op zijn echte maten, met controle op botsingen en passen.

Zie [docs/GEBRUIKERSHANDLEIDING-FASE-7.md](docs/GEBRUIKERSHANDLEIDING-FASE-7.md), [docs/PROJECT-EN-PLANNING.md](docs/PROJECT-EN-PLANNING.md) (techniek), [docs/WIJZIGINGEN-FASE-7.md](docs/WIJZIGINGEN-FASE-7.md) en [docs/TESTRESULTATEN-FASE-7.md](docs/TESTRESULTATEN-FASE-7.md).

## Sneltoetsen

| Toets | Actie |
| --- | --- |
| ⌘Z / ⇧⌘Z | Ongedaan maken / opnieuw |
| ⌘S | Opslaan |
| ⌘D | Dupliceren |
| ⌫ | Verwijderen |
| V / H | Selecteren / pannen |
| W / R / D / A / M | Muur / ruimte / deur / vloer / maatlijn |
| Cijfers + Enter | Exacte lengte tijdens het tekenen |
| Esc | Tekenen stoppen, gereedschap (ook penseel) sluiten, wandaanzicht sluiten, deselecteren |
| F | Passend weergeven |
| 2 / 3 / 4 | 2D / 3D / wandaanzicht van de geselecteerde wandzijde |
| ] / [ | Geselecteerd product 90° draaien (Shift: 15°) |
| W A S D / pijltjes | Rondlopen (alleen tijdens rondlopen); Shift = sneller, Q/E = kijkhoek, Esc = stoppen |
| ⌥1 … ⌥8 | Project: varianten, vergelijken, moodboards, materialen en kleuren, producten, budget, boodschappenlijst, interieurplan |
| In de moodboard-editor | ⌘Z / ⇧⌘Z, ⌘A alles, ⌘D dupliceren, ⌘G groeperen (⇧⌘G opheffen), ⌫ verwijderen, pijltjes 1 px (Shift 10 px), Esc sluiten |

## Mappenstructuur

```
src/
  core/          Pure rekenlogica: eenheden, vectoren, polygonen, wandgeometrie,
                 ruimtedetectie, snapping, onderleggers (getest)
  import/        FML-import en het inlezen van afbeeldingen/PDF's
  model/         Datamodel, fabrieksfuncties, validatie/migratie, bewerkingen
  store/         Zustand-stores: project + undo/redo, interface, tekenen, acties, autosave
  persistence/   IndexedDB, bestandscache, projectpakketten
  viewport/      Three.js / React Three Fiber: geometrie, meshes, gereedschappen, camera
  ui/            Interface en dialogen (ui/product: producten; ui/material: materialen,
                 textuureditor, calculator; ui/project: varianten, vergelijken, moodboards,
                 paletten, producten, budget, boodschappenlijst, interieurplan-PDF)
  integrations/  Contracten en lege registry voor koppelingen en AI (fase 8); geen implementaties
server/          Lokale productproxy (dev, preview en serve.mjs)
serve.mjs        Serveert de gebouwde app zonder extra pakketten
docs/
```
