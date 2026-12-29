# Technische documentatie fase 7: varianten, planning en presentatie

## Overzicht

| Laag | Bestanden | Rol |
| --- | --- | --- |
| Model | `model/variants.ts`, `model/planning.ts`, `model/moodboard.ts`, `model/collections.ts`, `model/types.ts` (schema 6), `model/validate.ts` | Datatypes, migratie en validatie |
| Rekenkern (puur, getest) | `core/planning.ts`, `core/palette.ts`, `core/planDrawing.ts`, `core/cutout.ts`, `core/boardLayout.ts`, `core/replace.ts` | Productregels, materiaalgebruik, budget, boodschappenlijst, kleurpaletten, plattegrondtekening, achtergrond verwijderen, moodboard-indeling, vervangen met botsingscontrole |
| Stores | `store/projectStore.ts` (variant-, planning- en moodboardacties), `store/collectionStore.ts`, `store/uiStore.ts` (werkgebied `project`, `projectPage`, `openBoardId`) | Staat en ongedaan maken |
| Opslag | `persistence/db.ts` (DB-versie 4, store `collections`) | Collecties los van projecten |
| 3D | `viewport/TreatmentMesh.tsx`, `viewport/RenderEngine.tsx` (`captureImage`), `viewport/loadTracker.ts` | Raambekleding, opnames zonder renderpaneel, wachten tot texturen en modellen geladen zijn |
| Interface | `ui/project/*` | Pagina's, moodboard-editor, dialogen, PDF |
| Fase 8 | `integrations/types.ts`, `integrations/registry.ts` | Contracten en lege registry |

## Varianten

**Opslag.** De actieve variant staat "live" in `project.elements`, `project.lights` en `project.cameras`, zoals in fase 6. Zo werkt alle bestaande code (3D, 2D, gereedschappen, calculators) ongewijzigd op de actieve variant. Elke variant in `project.variants` heeft `design: { elements, lights, cameras }`. Voor de actieve variant is dat een momentopname die bij het wisselen wordt bijgewerkt. `variantState(project, id)` geeft voor elke variant de werkelijke staat en is puur.

**Gedeelde plattegrond.** De bouwkundige elementtypen staan in `ARCHITECTURE_TYPES`: muur, opening, ruimte, ruimtevlak, maatlijn en hulplijn. De ontwerpvelden daarvan blijven per variant:

- `wall.faces` (afwerking per wandzijde);
- `area.finish` (vloer) en `area.ceiling`;
- `opening.treatment`.

`mergeArchitecture(source, target)` neemt de vorm uit de bron en de ontwerpvelden uit het doel. Een nieuw bouwkundig element krijgt in het doel de standaardafwerking. Een element dat in de bron niet meer bestaat, verdwijnt ook uit het doel.

**Wisselen.** `switchVariant(draft, id)` werkt in deze volgorde:

1. Het slaat de live-staat op in de uitgaande variant.
2. Als de uitgaande variant de plattegrond deelt, zet het die plattegrond door naar alle varianten die hem ook delen.
3. Het laadt de inkomende variant.

Het wisselen is één `commit`, dus ongedaan maken herstelt ook de vorige variant. `switchVariantSilently` doet hetzelfde zonder geschiedenis. Dat is alleen voor opnames (vergelijken en presentatie); daarna wordt altijd teruggezet.

**Kopiëren naar varianten.** `copyToVariants` kopieert meubels en lampen met nieuwe id's. Lampen die aan een meubel gekoppeld zijn, gaan mee. Een afwerking (vloer, wandzijde, raambekleding) gaat naar hetzelfde element-id in de doelvariant. Ontbreekt dat element daar (eigen plattegrond), dan wordt het overgeslagen en gemeld.

**Verwijderen.** `removeVariant` wisselt eerst als de actieve variant verwijderd wordt. Daarna ruimt het de renders, moodboards en eigen budgetposten van die variant op. De laatste variant kan niet weg.

**Migratie (schema 5 → 6).** Een project zonder varianten krijgt één variant, `variant-hoofdontwerp` ("Hoofdontwerp"). Verder geldt:

- de nieuwe velden krijgen lege standaardwaarden;
- een onbekende actieve variant of een ontbrekend `design` wordt hersteld;
- er blijft maximaal één definitieve variant.

`cleanElements` valideert live-elementen en variantelementen met dezelfde regels.

## Planning: producten, materialen, budget en bestellen (`core/planning.ts`)

**Productregels.** `placedProducts(project, variantId)` voegt meubels samen per product én uitvoering. De sleutel is `productLineKey = p:<productId>:<hash>`; de hash komt uit `executionSignature`: maten in mm plus de materiaalslot-aanpassingen. Dezelfde bank in twee stoffen geeft dus twee regels. Bestelgegevens (`project.orders`) staan op die sleutel, projectbreed: een besteld product blijft besteld als je van variant wisselt.

**Materiaalgebruik.** `materialUsage` loopt over vloeren, plafonds, wandzijden (met `effectiveFinishes`, dus doorlopend behang en overgeërfde afwerkingen), maatwerk, meubelslots en raambekleding. Het gebruikt de calculators van fase 4:

| Toepassing | Berekening |
| --- | --- |
| Behang | `wallpaperRolls`: banen op rapport, banen per rol |
| Verf | `paintLiters`: oppervlak × lagen ÷ dekking × 1,1 |
| Vloer zonder legpatroon | `floorByArea` |
| Planken in recht, halfsteens of wild verband | `floorUnits`: netto oppervlak × 1,07, afgerond op hele planken (reststukken worden hergebruikt) |
| Overige patronen en tegels | `floorUnits`: werkelijke telling op de contour (heel + gesneden), zonder er nog eens snijverlies bovenop te zetten |

De vloercalculator van fase 4 zelf is niet veranderd. Die toont een ruimere telling: gesneden stukken als hele stuks én 7–10 % marge.

Met een bekende pakinhoud wordt het aantal verpakkingen naar boven afgerond, en de kosten volgen de verpakkingen: je koopt hele pakken. De kosten worden naar verbruik over de ruimtes verdeeld.

Materialen op meubels, maatwerk en raambekleding zitten in de prijs van dat product (`includedInProduct`). Ze tellen alleen mee in het palet.

**Budget.** `computeBudget` werkt met deze regels:

- Een onbekende prijs is `null`. Die wordt nooit opgeteld en staat in `missingPrice`.
- Status `inbezit` en `optioneel` tellen niet mee in de verwachte kosten. Ze worden apart gerapporteerd.
- Onvoorzien is een percentage bovenop de verwachte kosten.
- *Al uitgegeven* is de som van de regels met status `besteld` of `geleverd`, plus eigen posten die als betaald zijn gemarkeerd.
- `priceStatus` (definitief of schatting) staat per regel. Calculatorbedragen en geschatte stofprijzen zijn schattingen.
- Eigen posten (`budget.items`) hebben een categorie, ruimte, variant en bedrag; een negatief bedrag is een korting.

**Boodschappenlijst.** `shoppingList` zet producten in stuks en materialen in rollen, verpakkingen of liters. Een prijs per m² of per liter met pakinhoud wordt een prijs per verpakking. Een handmatig aangepast aantal (`order.quantity`) gaat boven de berekening; de berekening blijft zichtbaar.

`shoppingCsv` schrijft een CSV met:

- puntkomma als scheidingsteken;
- komma als decimaalteken;
- een BOM, zodat Excel en Numbers de tekens goed lezen;
- velden tussen aanhalingstekens.

`moodboardOnlyProducts` geeft producten die wel op een moodboard staan maar niet in het ontwerp.

## Kleurpaletten (`core/palette.ts`)

`extractPalette` doet een k-means in CIELAB op een verkleinde afbeelding (maximaal 256 px). De beginpunten worden gekozen met farthest-point. Met de optie `skipWhite` worden bijna witte pixels overgeslagen; dat is voor productfoto's op een witte achtergrond. `mergePalettes` voegt paletten samen: kleuren op minder dan ΔE 12 van een zwaardere kleur vallen weg.

Er worden geen fabrikantcodes afgeleid. RAL, NCS of een merkcode verschijnt alleen als die bij het materiaal is ingevuld.

## Plattegrondtekening (`core/planDrawing.ts`)

Eén tekenfunctie, `drawPlan(painter, opties)`, met twee `Painter`-implementaties: `CanvasPainter` voor schermvoorbeelden en de vergelijkingsmodus, en `PdfPainter` (in `ui/project/pdfKit.ts`) voor vectoren in de PDF. Er zijn drie soorten tekening:

| Soort | Inhoud |
| --- | --- |
| `architecture` | Muren, deuren met draaicirkel, ramen, ruimtenamen met oppervlak, wandlengtes in cm |
| `furnished` | Meubels genummerd, met een legenda (naam en maten); vloeren in hun materiaalkleur |
| `lighting` | Lampen als genummerd lampsymbool in hun lichtkleur; de legenda geeft lumen, Kelvin en hoogte |

De PDF krijgt een schaalstok van 1 m en de benaderde schaal.

## Moodboards

**Model** (`model/moodboard.ts`). Een `Moodboard` heeft:

- een variant en ruimte (beide optioneel);
- een formaat in px (A3 = 1587 × 1123 bij 96 dpi);
- een achtergrond, items en een opgeslagen palet.

Een `BoardItem` is een afbeelding, tekst, kleurstaal, notitie of vorm. Een item heeft:

- positie, maat, rotatie, dekking, afronding en schaduw;
- een vergrendeling en een groep;
- bij een afbeelding: een uitsnede (`crop`, relatief) en eventueel `cutoutAssetId` (een uitsnede zonder achtergrond);
- `source`: herkomst als product, materiaal, render of upload.

**Opslag.** Afbeeldingen zijn projectbestanden (`project.assets`, IndexedDB-cache). `saveMoodboard(board, assets)` voegt de nieuwe bestanden in dezelfde commit toe. Bij exporteren gaan ze mee in het `.istudio`-pakket.

**Editor** (`ui/project/MoodboardEditor.tsx`). De editor houdt zijn eigen geschiedenis voor ongedaan maken en opnieuw bij. Hij slaat automatisch op na 600 ms, als één stap in de projectgeschiedenis. Verder:

- Slepen, schalen en draaien gebeurt met pointer-events; schalen werkt op de gedraaide assen.
- Er zijn hulplijnen voor de randen en middens van het bord en van andere items.
- Lagen zijn de volgorde van `items`.
- De export tekent het bord opnieuw op een canvas (`boardCanvas.ts`, met dezelfde tekenregels als het scherm) op 2× resolutie. Een PDF krijgt A3 op de lange zijde.

**Achtergrond verwijderen** (`core/cutout.ts`). De functie vult vanaf de rand met de mediane randkleur als referentie, met een tolerantie in RGB-afstand en een zachte overgang. Is de rand niet egaal (`uniform: false`), dan stopt de functie en meldt dat. Er is bewust geen AI-segmentatie: die zou een extern model of een download van enkele tientallen MB vragen.

**Indeling voorstellen** (`core/boardLayout.ts`). Er zijn drie stijlen: raster, collage en redactioneel. Afbeeldingen behouden hun verhouding (`fit`). Tekst komt in een eigen kolom of band.

## Vergelijken en opnames

`captureVariants(requests)` (`ui/project/capture.ts`) werkt zo:

1. Het zet de 3D-weergave en de orbitnavigatie aan.
2. Het wisselt stil naar elke variant.
3. Het wacht tot alle texturen en modellen geladen zijn (`waitForIdle`).
4. Het maakt een opname met `captureImage`: dezelfde pijplijn als het renderpaneel, met een vaste camerastand (`pose`).
5. Daarna zet het de variant, de weergave, de navigatie en de muurweergave terug.

Tijdens een opname vanuit een camera staan de muren op volle hoogte. Een overzicht van boven gebruikt lage muren. Een cutaway kan niet: die volgt de vrije camera, niet de opnamestand.

De 2D-vergelijking gebruikt de vectortekening en heeft geen opname nodig. Het daglicht is een projectinstelling en dus voor alle varianten gelijk.

## Interieurplan (`ui/project/presentationPdf.ts`)

De PDF wordt gemaakt met jsPDF en de standaardletters Helvetica en Times. Er wordt geen lettertype ingesloten, dus het bestand blijft klein en de tekst kopieerbaar. Tekens buiten WinAnsi worden met `safe()` vervangen (★ wordt *, ≈ wordt ~) of weggelaten. De klasse `Doc` (`pdfKit.ts`) regelt:

- de paginaopmaak per formaat;
- een kop met een kleine label boven een serif-titel, en een voetregel met paginanummer;
- tabellen die over pagina's doorlopen met een herhaalde kop;
- tekstomloop;
- afbeeldingen, passend geschaald.

Per onderdeel komt de inhoud uit het model:

- **Wandaanzichten**: alleen wandzijden met een afwerking of met meubels ertegen. Elk aanzicht toont de wand op schaal, met openingen en de silhouetten van de meubels.
- **Maatwerk**: voor-, zij- en bovenaanzicht uit `placedParts`, plus de onderdelenlijst (`cutList`).
- **3D-overzicht**: een opname van schuin boven, met lage muren.
- **Overslaan**: onderdelen waarvoor de variant niets heeft (moodboards, renders, maatwerk, lampen, links) worden overgeslagen en aan de gebruiker gemeld. Er komt geen lege pagina.

## Raambekleding

`OpeningElement.treatment` is een `WindowTreatment` met:

- een soort;
- een stof (materiaal-id) of een kleur;
- de ophanging (in de dag of op de muur), de overlap, de plooifactor, hoe ver open en de hoogte;
- een prijs, prijsstatus, leverancier en link.

`TreatmentMesh` tekent elke soort apart:

| Soort | Weergave |
| --- | --- |
| Gordijnen | Golvende panelen; de plooiing volgt de plooifactor |
| Vitrage | Doorschijnend |
| Rolgordijn | Een doek met een cassette |
| Jaloezie | Lamellen |
| Plissé | Een zigzag |
| Vouwgordijn | Een doek met vouwen |

Zonder vaste prijs schat `treatments()` de kosten: (breedte + 2 × overlap) × plooifactor × de stofprijs per m of m². Dat bedrag is gemarkeerd als schatting.

## Product vervangen (`core/replace.ts`)

`replacedElement(f, product, { anchor, keepRotation })` gebruikt de echte maten van het nieuwe product. Zonder maten geeft het `null`. Met anker `back` blijft de achterkant op dezelfde plek staan, wat handig is tegen een muur. Materiaalslot-aanpassingen vervallen, omdat de slots van het nieuwe product anders zijn.

`placementConflicts` controleert:

- botsingen met muren (via de wandgeometrie), met andere meubels (gedraaide rechthoeken, SAT) en met deuropeningen;
- of het product hoger is dan de verdieping;
- of het buiten de ruimte steekt.

## Fase 7.11: verbeteringen uit fase 6

- **Unieke materiaalslots.** `assignSlotNames()` draait direct na het laden van elk model, zowel bij het importeren als bij het opnieuw openen. Verschillende materialen met dezelfde naam worden "Naam", "Naam (2)", enzovoort. Het eerste materiaal houdt de oorspronkelijke naam, zodat bestaande slotaanpassingen blijven werken. Naamloze materialen worden "Materiaal N". De toewijzing is deterministisch.
- **Texturen.** `textureLoaded()` meldt een textuur alleen als geladen bij een afbeelding met afmetingen, of bij een data- of gecomprimeerde textuur. Voor glTF wordt dit gecontroleerd voor de basistexturen en voor alle textuurvelden van de extensies: sheen, transmissie, clearcoat (ook de ruwheid), volume-dikte, specular, iridescence, anisotropy en `EXT_materials_bump`. Voor OBJ leest `parseMtlMaps()` welke maps het `.mtl`-bestand vraagt (`map_Kd`, `bump`/`map_Bump`, `norm`, `map_Pr`, `map_d`) en meldt een ontbrekende normal- of bump-map met de bestandsnaam.
- **Ondersteunde extensies.** `SUPPORTED_GLTF_EXTENSIONS` is gecontroleerd tegen de `EXTENSIONS`-tabel van de meegeleverde GLTFLoader (r170); een unittest leest die tabel uit. `KHR_materials_pbrSpecularGlossiness` (uit Three.js verwijderd) en `KHR_materials_variants` (geen ingebouwde ondersteuning) staan er niet meer in en worden nu als niet ondersteund gemeld. `EXT_materials_bump` is toegevoegd.
- **Installatie.** `package.json` en `package-lock.json` zijn bijgewerkt (jsPDF 4.2.1, fflate via `npm audit fix`). `npm ci` op een schone map installeert en bouwt; `npm audit --omit=dev` geeft 0 kwetsbaarheden.
- **Vloer- en behangsystemen** zijn niet gewijzigd. Alleen het budget gebruikt de eerlijkere plankentelling (zie hierboven).
- **Eerlijke schaduwweergave.** Het wisselen van werkgebied rendert de 3D-canvas niet meer opnieuw. Een nieuwe render van `<Canvas shadows={false}>` zette `renderer.shadowMap.enabled` terug, waardoor de realistische weergave na een zonwijziging een verouderde schaduw kon tonen. De regressietest van fase 6 (zon achter de muur) dekt dit.

## Fase 8: uitbreidingspunten (`integrations/`)

`types.ts` legt contracten vast voor zes soorten koppelingen:

| Soort | Contract |
| --- | --- |
| Productgegevens uit een webshoplink | `ProductDataProvider` |
| 3D uit foto's | `PhotoTo3DProvider`; levert een GLB voor de bestaande importflow |
| AI-interieurvoorstel | `DesignProposalProvider`; plaatst alleen bestaande producten, in een nieuwe variant |
| Fotorealistische visualisatie | `VisualisationProvider` |
| Alternatieven | `AlternativesProvider` |
| Advies | `AdviceProvider` |

Elke provider meldt drie dingen:

- of hij lokaal draait (`runsLocally`);
- of hij geld kost (`paid`);
- welke gegevens hij verstuurt (`dataSent`).

Elk resultaat draagt `provenance`: bron, tijdstip en welke velden uit de bron komen. Ontbrekende gegevens zijn `null`, nooit verzonnen.

`registry.ts` is in fase 7 leeg. `available(kind)` geeft dus `[]`, en de interface biedt geen functies aan die er niet zijn. Er is geen nep-provider en geen betaalde API. Een unittest bewaakt dat de registry leeg start.

Waar fase 8 aanhaakt:

- **Varianten** zijn de plek voor een AI-voorstel: `createVariant(..., 'empty')` gevolgd door plaatsingen.
- **Budget en paletten** zijn de invoer voor advies: `computeBudget` en `designPalette`.
- **Product vervangen** ontvangt alternatieven: `replacedElement` en `placementConflicts`.
- **Productoverzicht en collecties** zijn de kandidaatlijsten.
