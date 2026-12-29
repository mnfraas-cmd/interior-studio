# Producten (fase 3)

## Bibliotheek

De productbibliotheek staat los van projecten en wordt in de browser bewaard (IndexedDB, store `library`). Je vindt hem onder **Producten** (beheren) en onder **Inrichten** (plaatsen).

- **Categorieën:** banken en fauteuils, tafels, stoelen, kasten, tv-meubels, bedden, verlichting, vloerkleden, gordijnen, decoratie, keukens, sanitair en maatwerk.
- **Beheren:** zoeken (naam, merk, winkel, kleur, materiaal, notities), filteren op categorie en favorieten, dupliceren, bewerken en verwijderen.
- **In een project:** wordt een product geplaatst, dan krijgt het project een kopie. Een project staat daardoor op zichzelf bij exporteren en openen. Verandert het product later in de bibliotheek, dan verschijnt bij het geplaatste exemplaar de knop **Bijwerken uit bibliotheek**.
- **Gedeelde bestanden:** foto's en modellen kunnen door de bibliotheek en door projecten tegelijk worden gebruikt. Een bestand wordt pas verwijderd als niets er meer naar verwijst.

## Vier manieren om een product toe te voegen

1. **Productlink.** Er wordt alleen gestructureerde informatie gelezen die de webshop zelf publiceert: schema.org `Product` (JSON-LD) en Open Graph-metatags. Dat zijn naam, merk, winkel, prijs, kleur, materiaal, foto-adressen en maten, maar maten alleen als de eenheid erbij staat. Vrije tekst zoals "220 x 95 x 82" wordt bewust niet geïnterpreteerd, omdat dan niet vaststaat welke maat welke is. Wat niet wordt gevonden, blijft leeg. Automatisch gelezen velden krijgen het label *webshop*.
   - **Ophalen:** browsers mogen pagina's van andere sites niet zomaar lezen. Lokaal (`npm run dev`, `npm run preview` of de gebouwde versie met `serve.mjs`) loopt het ophalen daarom via een kleine proxy op je eigen computer (`server/productProxy.mjs`). Die haalt alleen openbare pagina's op, gebruikt geen betaalde dienst en bewaart niets.
   - **Als het ophalen niet lukt** (bijvoorbeeld omdat een webshop dit blokkeert), plak je de paginabron in het venster. Handmatig invullen kan altijd.
2. **Foto's.** PNG, JPG of WebP, per foto een aanzicht: voor, zij, achter, boven, perspectief of materiaaldetail. De foto's worden lokaal bewaard en zitten in het projectpakket.
3. **3D-model.** GLB, glTF (met .bin en texturen) of OBJ (met .mtl en texturen). Selecteer alle bestanden tegelijk; verwijzingen worden op bestandsnaam opgelost. Draco- en meshopt-compressie worden ondersteund, zonder internet.
4. **Handmatig.** Zelf naam, maten en eventueel een basisvorm invullen.

## Importvoorvertoning van 3D-modellen

- **Bekijken:** ronddraaien en zoomen, met een omhullende en de maten in beeld.
- **Eenheid:** glTF is volgens de standaard in meters. Bij OBJ wordt de eenheid voorgesteld op basis van de grootte, met de onderbouwing erbij. Je kunt hem altijd overschrijven.
- **Schaal:** standaard **proportioneel**, ook met de knoppen om breedte, diepte of hoogte gelijk te maken aan de productmaat. Niet-proportioneel schalen kan alleen na het aanvinken van "Niet-proportioneel schalen (vervormt het model)".
- **Oriëntatie:** in stappen van 90° om de X-, Y- en Z-as, met de voorkant naar +Z.
- **Onderkant op vloerniveau:** het midden wordt gecentreerd.
- **Materialen:** een lijst met kleur en het gebruik van een textuur. Ieder materiaal wordt een materiaalslot.
- **Controle:** maten van het model naast de productmaten, met een waarschuwing bij meer dan 3% verschil. Na **Model gebruiken** worden de productmaten die van het model.

## Vereenvoudigde modellen

Er zijn parametrische basisvormen voor een rechte bank, hoekbank, modulaire bank, fauteuil, tafel (rechthoekig of rond, met poten, middenpoot of schragen), stoel, kast (deuren, laden of open), vloerkleed, lamp (vloer-, tafel- of hanglamp, met verschillende kappen), bed en een blok voor maatwerk.

- **Maten:** de buitenmaten zijn altijd exact de productmaten (getest). Vormparameters bepalen de opbouw daarbinnen. Ieder onderdeel heeft een eigen kleur.
- **Herkomst:** iedere vorm heeft een duidelijke herkomst:

| Herkomst | Betekenis |
| --- | --- |
| Origineel 3D-model | Model van de fabrikant of webshop |
| Handmatig samengesteld | Eigen model of maatwerk naar eigen ontwerp |
| Vereenvoudigd model | Benadering op basis van maten en foto's; **geen exacte reconstructie** |
| AI-gegenereerd | Voorbereid voor later (image-to-3D); nu geen dienst gekoppeld |

## Plaatsen

- **Neerzetten:** gebruik de plaatsknop op de productkaart en klik daarna in de woning, of sleep de kaart naar de werkruimte.
- **Snapping aan muren:** in de buurt van een muur komt de achterkant strak tegen het wandvlak, met de voorkant de kamer in. Bij **Tegen muur** gebeurt dat met de dichtstbijzijnde muur.
- **Bewerken:** verplaatsen door te slepen (2D en 3D), draaien met de toetsen `]` en `[` (90°, met Shift 15°), dupliceren met ⌘D. Positie, rotatie en hoogte boven de vloer pas je exact aan. Hanglampen hangen standaard tegen het plafond.
- **Maten:** standaard vergrendeld op de productmaten. Afwijken kan alleen na **Afwijkende maten toestaan**.
- **Vrije ruimte:** de afstand vanaf iedere zijde tot de dichtstbijzijnde muur of het dichtstbijzijnde meubel, als lijnen in de werkruimte en in het paneel.
- **Overlap:** een rode omtrek en een melding bij overlap met muren of andere meubels, ook in de hoogte. Vloerkleden tellen niet mee. Je zet de waarschuwing aan of uit in de onderbalk.

## Voorbereiding op fase 4 (materialen)

- **Productonderdelen:** ieder product heeft **materiaalslots** (bijvoorbeeld bekleding, frame, poten). Een geplaatst exemplaar kan per slot een eigen kleur krijgen, en straks een eigen materiaal (`slotOverrides`).
- **Materiaaltypes:** `model/materials.ts` definieert verf, behang, vloeren, tegels en stoffen met echte fysieke maten. Voor behang zijn dat rolbreedte, rollengte, patroonrapport, horizontale herhaling, aanzet (recht, verspringend of vrij) en verspringing. Projecten hebben een lijst `materials`.
- **UV-coördinaten:** wandvlakken en vloeren hebben UV-coördinaten in meters (sinds fase 2).

## Image-to-3D (voorbereid)

`import/imageTo3d.ts` beschrijft hoe een toekomstige dienst foto's en maten krijgt en modelbestanden teruggeeft. Die gaan daarna door dezelfde importvoorvertoning en krijgen de herkomst "AI-gegenereerd". Er is bewust geen (betaalde) dienst gekoppeld.
