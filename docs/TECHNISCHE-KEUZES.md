# Technische keuzes

## Eén datamodel, twee weergaven

`src/model/types.ts` is de enige bron van waarheid. De 2D- en 3D-weergave renderen dezelfde scène uit dezelfde data. Alleen de camera en de besturing verschillen:

- 2D: `OrthographicCamera` recht van boven + `MapControls` zonder rotatie.
- 3D: `PerspectiveCamera` + `OrbitControls`, begrensd tot boven de vloer.

In 2D gebruiken we onverlichte materialen (`meshBasicMaterial`) voor een strakke plattegrond. In 3D gebruiken we `meshStandardMaterial`, de basis voor PBR-materialen later.

## Eenheden

Intern is alles in **meters** (hoeken in radialen). Omrekenen gebeurt alleen aan de rand: bij tonen (`formatLength`) en bij invoer (`parseLength`). Waarden worden afgerond op 0,1 mm, zodat er geen drijvende-kommaruis ontstaat. De invoer accepteert de Nederlandse notatie (komma als decimaalteken, punt als duizendtalscheiding) en een expliciete eenheid.

Assenstelsel: X = breedte, Y = hoogte, Z = diepte. Dit is de Three.js-conventie, zodat er nergens hoeft te worden omgerekend.

## State en undo/redo

- `projectStore` bevat het project en de geschiedenis. Elke ontwerpactie loopt via `commit(label, mutate)`. Die functie werkt op een kopie en legt de vorige toestand op de undo-stapel (maximaal 100 stappen). Wijzigingen die niets veranderen, leveren geen stap op.
- Slepen gebruikt `beginTransient` / `updateTransient` / `endTransient`. De weergave wordt live bijgewerkt, maar het levert één undo-stap op.
- Invoervelden voeren pas door bij Enter of bij het verlaten van het veld: één wijziging is één undo-stap.
- `uiStore` bevat alles wat niet in het project hoort: selectie, weergave, gereedschap, paneelstatus. Die staat valt buiten de undo-geschiedenis.
- De snapshotaanpak (`structuredClone`) is eenvoudig en robuust. Bij grote projecten met veel geïmporteerde modellen blijft de data klein, omdat modellen en texturen als losse assets in IndexedDB staan en het project er alleen naar verwijst.

## Opslag

IndexedDB via `idb` met twee stores:

- `projects`: de projectdata.
- `assets`: binaire bestanden (plattegronden, productfoto's, texturen, modellen). Deze store is al aangemaakt, zodat latere fases geen databasemigratie nodig hebben.

Elk project heeft een `schemaVersion`. `migrateProject` controleert ingelezen data en zet oudere versies om. Zo blijven oude projecten en exportbestanden werken.

## Voorbereiding op volgende fases

| Functie | Waar het landt |
| --- | --- |
| Vrije muurvormen, schuine wanden, ramen en deuren | Nieuwe elementtypes (`wall`, `opening`) naast `room` in de `DesignElement`-union. `room` blijft bestaan als snelle rechthoek. |
| Plattegrond als onderlegger + kalibratie | Asset in `assets`, plus een `underlay`-element met schaal (meter per pixel) en positie, gekalibreerd op een bekende afstand. |
| Echte producten | `Product`-entiteit (link, winkel, prijs, foto's, afmetingen, `modelSource: 'original' \| 'ai' \| 'simplified'`). Een blok krijgt een optionele `productId`. |
| Materialen op fysieke schaal | `Material` met textuur-asset plus werkelijke textuurbreedte en -hoogte in meters. UV's worden berekend uit de werkelijke oppervlakmaat gedeeld door de textuurmaat, dus nooit uitgerekt. Voor behang komen daar rolbreedte, rapport, aanzet, offset en draairichting bij. |
| Verlichting, schaduwen, varianten | Aparte elementtypes en een `variants`-laag boven het basisontwerp. |

## Testen

`npm test` draait Vitest met jsdom en `fake-indexeddb`:

- eenheden: omrekenen, Nederlandse invoer, afronding, snapping;
- geometrie: wandposities, omhullende met rotatie;
- projectstore: undo/redo, één stap per sleepbeweging, opslagstatus;
- opslag: opslaan, teruglezen, verwijderen, ongeldige bestanden.

Daarnaast is de interface in een headless browser doorgeklikt: selecteren, maten wijzigen, slepen in 2D en 3D, eenheden wisselen, verdieping toevoegen, undo, opslaan en herladen.

## Bewust nog niet gedaan

- Slepen van maatpunten (grepen) om een kamer te vergroten. Afmetingen gaan in fase 1 via het eigenschappenpaneel.
- Meerdere elementen tegelijk selecteren.
- Andere verdiepingen tonen als referentie onder de actieve verdieping.


---

# Fase 2

## Datamodel (schema 2)

Nieuwe elementtypes naast `room` en `block`:

- `wall`: hartlijn a → b, dikte, hoogte en per zijde (`left`/`right`) een `SurfaceFinish` (materialId, offsetU/V, rotation) voor materialen later.
- `opening`: hoort bij een muur via `wallId`; soort, offset (midden vanaf a), breedte, hoogte, borstwering, scharnierkant, draaizijde.
- `area`: vloer met vrije contour (`points`) en een eigen `SurfaceFinish`.
- `dimension`: maatlijn tussen twee punten met een offset.
- `guide`: hulplijn.

Op projectniveau komen daar `underlays` (onderleggers) en `assets` (verwijzingen naar binaire bestanden) bij. Projecten met schema 1 worden bij het openen omgezet. De IndexedDB-structuur is niet veranderd: de store `assets` bestond al.

## Wandgeometrie (`core/walls.ts`)

- **Verstek.** Aan een knooppunt worden alle muren gesorteerd op hoek. De linkerrand van iedere muur wordt gesneden met de rechterrand van de buurman tegen de klok in. Bij drie of meer muren komt het knooppunt zelf in de contour, zodat er geen gaatje ontstaat. Bij zeer scherpe hoeken valt het verstek terug op een haakse kop.
- **T-aansluiting.** Een uiteinde op de hartlijn van een andere muur wordt afgekapt op het wandvlak van die muur aan de juiste kant.
- **Openingen.** Ze worden langs de muur als intervallen [u0, u1] × [borstwering, bovenkant] bijgehouden. Het bovenaanzicht wordt geknipt met halfvlakken. Een wandvlak wordt verdeeld in rechthoeken die om de openingen heen lopen. Dat is robuuster dan triangulatie met gaten die de rand raken, zoals bij deuren.
- **Wandvlakken.** Ieder vlak is een eigen mesh met UV-coördinaten in meters: u langs de muur, v omhoog. De rechterzijde is gespiegeld, zodat een patroon vanaf de kijker altijd van links naar rechts loopt. Een behang met een rapport van 64 cm krijgt straks `repeat = 1 / 0,64` en herhaalt zich dan exact iedere 64 cm, nooit uitgerekt. Vloeren krijgen ook UV's in meters (x, z).
- **Netto oppervlak** per wandvlak is direct beschikbaar (`faceInfo`). Dat is de basis voor het berekenen van rollen behang of liters verf.

## Ruimtedetectie (`core/rooms.ts`)

De hartlijnen vormen een vlakke graaf. De stappen: knooppunten samenvoegen (tolerantie 5 mm), muren splitsen op T-punten, losse uiteinden wegsnoeien en vlakken doorlopen met halve randen. Het buitenvlak heeft het tegengestelde teken. De netto vloer ontstaat door iedere zijde een halve wanddikte naar binnen te verschuiven, met per zijde de eigen dikte. Wordt gebruikt bij de FML-import en voor "Ruimtes maken uit muren".

## Bewerken met behoud van aansluitingen (`model/edit.ts`)

Een muurpunt verplaatsen betekent: alle muuruiteinden die op dat punt lagen verplaatsen. Een hele muur verslepen verplaatst beide punten, en de aangesloten muren rekken mee. Tijdens het slepen wordt steeds gerekend vanaf de toestand bij het begin van de beweging (`transientStart`). Zo stapelen afrondingen niet op en blijft het één undo-stap.

## Opslaan zonder verlies

`saveCurrentProject` onthoudt de revisie bij de start. `markSaved` markeert alleen die revisie als opgeslagen. Komt er tijdens het opslaan een wijziging binnen, dan blijft het project 'niet opgeslagen' en volgt direct een nieuwe ronde. Aanroepen tijdens een lopende opslag worden samengevoegd. Autosave wacht 1,2 seconde na de laatste wijziging en slaat niet op tijdens het slepen. Het project wordt als kopie weggeschreven (`structuredClone`).

## Validatie

`model/validate.ts` controleert ieder element: geldige punten, positieve maten, een bestaande verdieping, unieke id's en openingen met een bestaande muur. Ongeldige elementen worden overgeslagen en als waarschuwing gemeld. Alleen een project zonder id, naam of verdieping wordt geweigerd. Een project met een nieuwer schema wordt ook geweigerd, met een duidelijke melding.

## Onderleggers

Afbeeldingen worden als asset in IndexedDB bewaard. PDF-pagina's worden met pdf.js in de browser naar PNG gerenderd (maximaal 4096 px), zonder externe dienst. De schaal is `metersPerPixel`. Kalibreren met twee punten vermenigvuldigt die schaal met werkelijk ÷ gemeten, en het eerste punt blijft op zijn plek.

## 3D-interieur

In de modus **Doorkijk** worden muren laag weergegeven als ze aan de camerakant van het kijkpunt liggen en min of meer naar de camera kijken. Bij een bijna verticale blik wordt niets verborgen. Dit wordt opnieuw berekend bij iedere camerabeweging. Het datamodel verandert daarbij niet.

## Bewust nog niet gedaan

- Objecten (`items`) uit FML importeren. Ze zitten niet in dit bestand, en het formaat is daarom niet te controleren.
- Schuin aflopende muurtoppen en schuine plafonds. De hoogste hoogte wordt gebruikt en dit wordt gemeld.
- Muren splitsen of samenvoegen, en meerdere elementen tegelijk selecteren.
- Materialen zelf (fase Materialen). De wandvlakken en vloeren zijn erop voorbereid.


---

# Fase 3

## Datamodel (schema 3)

- `Project.products`: kopieën van geplaatste producten. `Project.materials`: voorbereid op fase 4.
- Nieuw elementtype `furniture`: verwijst naar een product en heeft positie, hoogte boven de vloer, rotatie, maten, `sizeLocked` en `slotOverrides`.
- Een `Product` (`model/product.ts`) heeft naam, categorie, merk, winkel, link, prijs (null als onbekend), maten (null als onbekend), kleur, materiaal, foto's met aanzicht, een model (bestand of parametrisch), de herkomst van het model, materiaalslots, favoriet en provenance (welke velden automatisch zijn gelezen).
- Projecten uit fase 1 en 2 worden bij het openen omgezet. De database gaat naar versie 2 (nieuwe store `library`); bestaande gegevens blijven staan.

## Bestanden

Alle binaire bestanden staan in één store `assets`, op id. Projecten en de bibliotheek verwijzen naar ids. `collectGarbage` verwijdert alleen bestanden waar geen opgeslagen project, geen bibliotheekproduct en niet het open project naar verwijst. `putAsset` overschrijft nooit een bestaand record.

## 3D-modellen

- **Laden:** `import/modelImport.ts` laadt met de Three.js-loaders (GLTF met Draco/meshopt, OBJ met MTL). Een `LoadingManager` met URL-modifier lost relatieve verwijzingen op naar de meegeleverde bestanden. Ontbrekende bestanden worden gemeld.
- **Opslag:** het originele bestand wordt bewaard, plus een transformatie (rotatie → schaal → centreren en op de vloer). Bij het openen wordt die opnieuw toegepast: altijd hetzelfde resultaat, en het origineel blijft intact.
- **Cache:** `viewport/modelCache.ts` laadt ieder model één keer per productversie. Exemplaren zijn klonen met gedeelde geometrie. Alleen bij een afwijkende slotkleur wordt het materiaal gekloond.

## Parametrische vormen

`model/parametric.ts` beschrijft vormen, parameters en slots (puur, zonder Three.js). `viewport/parametricBuilder.ts` bouwt de geometrie en schaalt het resultaat zo dat de omhullende **exact** de productmaten heeft, getest voor alle vormen. Ieder onderdeel krijgt `userData.slot`.

## Plaatsen (`core/furniture.ts`)

- **Rotatie:** volgens Three.js; de voorkant wijst lokaal naar +Z.
- **Snapping aan muren:** het dichtstbijzijnde wandvlak waar het product aan de binnenkant van staat, binnen bereik. De voorkeur gaat naar de achterkant tegen de muur.
- **Overlap:** Separating Axis Theorem op convexe grondvlakken, plus een controle op overlap in de hoogte. Een marge van 2 mm voorkomt meldingen bij precies tegen elkaar aan staan.
- **Vrije ruimte:** stralen vanaf het midden van iedere zijde tegen de randen van wandcontouren en andere meubels. Staat een product strak tegen de muur, dan geeft dat 0 cm.

## Productlinks

`import/productLink.ts` parseert JSON-LD en Open Graph met `DOMParser`. Maten zonder eenheid en vrije tekst worden niet gelezen. Ophalen probeert eerst de lokale proxy; die is herkenbaar aan de header `x-final-url`. Daarna wordt rechtstreeks opgehaald. Lukt geen van beide, dan wordt de reden gemeld en kun je de paginabron plakken.

## Fase 4: materialen

- **Shader-uitbreiding in plaats van eigen materiaal.** `MeshPhysicalMaterial` met `onBeforeCompile`: licht, schaduw, PBR en kleurbeheer van Three.js blijven, alleen de textuurcoördinaten worden per pixel uit fysieke UV's berekend (behangbanen, fotobehang, tegels/planken). Eén programma voor alle materialen (`customProgramCacheKey`); de modus is een uniform.
- **Referentie in TypeScript.** Dezelfde formules in `core/wallpaper.ts` en `core/patterns.ts` maken de acceptatietests mogelijk zonder WebGL; de hash is bitgelijk (32-bit) in JS en GLSL.
- **Wandaanzicht** gebruikt hetzelfde materiaal en dezelfde UV's als 3D, met een SVG-laag voor maten, banen en rapporten.
- **Textuurbewerking** in pure TypeScript (`core/textureProcess.ts`): homografie, bilineaire bemonstering, kwartslagen, kleur. Testbaar en zonder externe bibliotheek.
- **Bibliotheek en projectkopie** zoals bij producten; editen in de bibliotheek werkt de kopie in het open project bij.
- **Proxy** op `node:http(s)` met eigen `lookup`, zodat de adrescontrole bij het verbinden zelf plaatsvindt.

## Fase 5: maatwerk

- **Configurator als pure functie.** `generateCabinet(config)` levert altijd dezelfde onderdelen met vaste id's; daardoor blijven materiaalkeuzes per onderdeel en per exemplaar geldig na het wijzigen van maten.
- **Aanzichten in SVG.** Voor-, zij- en bovenaanzicht zijn projecties van de onderdelen (convexe omhullende), exact en snel, met klikbare onderdelen en maatlijnen. Alleen de 3D-weergave gebruikt WebGL.
- **Eén transformatieconventie.** Grondvlakken gebruiken dezelfde draairichting als `rotation.y` van Three.js en als de meubels uit fase 3, zodat botsingscontrole, plaatsing en weergave overeenkomen.
- **Visuele test in een echte browser.** `checks/p5v.py` (in de ontwikkelomgeving) meet in het wandaanzicht op pixels: rapport, verspringende aanzet, raam en doorlopende hoeken.

## Fase 6

- **3D-import:** de URL-modifier staat eigen bestanden, ingebedde `data:`-adressen, meegeleverde
  bestanden en door de loader zelf gemaakte lokale object-URL's toe; al het andere wordt geblokkeerd
  en gemeld. Zie `docs/3D-IMPORT.md`.
- **Vloerverwerking** (`core/floorProcess.ts`): pure TypeScript op pixelarrays, zonder canvas, zodat
  het met Vitest te testen is. Nerfrichting via de structuurtensor, uitsnede via de grootste
  ingeschreven rechthoek, perspectiefvoorstel uit het verschil in nerfhoek boven en onder.
- **Licht:** rasterweergave in plaats van padtracering (zie `docs/LICHT-EN-VISUALISATIE.md`).
  Schaduwkaarten, een onzichtbaar dak als schaduwwerper, RectAreaLights in raamopeningen,
  RoomEnvironment-PMREM voor reflecties, GTAO uit de Three.js-voorbeelden, ACES-toonweergave.
- **Renderen:** eigen accumulatie in een HalfFloat-render target met Halton-jitter; nabewerking in
  één shader (witbalans, contrast, ACES/Khronos Neutral, verscherping, gloed via mipniveaus).
- **Schema 5:** projecten hebben `lights`, `cameras` en `sun`. Oudere projecten krijgen standaardwaarden.
