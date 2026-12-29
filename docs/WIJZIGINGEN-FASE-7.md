# Overzicht van wijzigingen: fase 7 (versie 0.7.0)

## Nieuw

**Werkgebied Project** (bovenbalk), met acht onderdelen: ontwerpvarianten, vergelijken, moodboards, materialen en kleuren, productoverzicht, budget, boodschappenlijst en interieurplan (PDF). Sneltoetsen ⌥1 … ⌥8.

**Ontwerpvarianten**
- Een variant maken als kopie of leeg, en varianten dupliceren, hernoemen, verwijderen, wisselen en als definitief markeren. Je kunt bij een variant een notitie zetten.
- Wisselen kan ook vanuit de keuzelijst in de bovenbalk.
- De plattegrond wordt gedeeld; per variant kun je een eigen plattegrond kiezen.
- Meubels, lampen en afwerkingen kopieer je gericht naar andere varianten (in het eigenschappenpaneel).
- De variantkaarten tonen een plattegrond of render, het aantal producten, de verwachte kosten en het aantal lampen en camera's.

**Vergelijkingsmodus**
- 2 tot 4 varianten naast elkaar in 2D, 3D, realistisch, opgeslagen renders, materiaalpaletten of totale kosten.
- Dezelfde camera voor alle varianten, of per variant een eigen camera. Het daglicht is altijd gelijk.
- Voor/na-weergave met een versleepbare scheidingslijn.

**Moodboard-editor**
- Bronnen: producten, materialen, verfkleuren, renders, eigen uploads, tekst, notities en kleurstalen.
- Slepen, schalen, draaien, bijsnijden, dekking, afronding en schaduw; uitlijnen, verdelen, hulplijnen, lagen, groeperen en vergrendelen.
- Achtergrond verwijderen (lokaal, bij een effen achtergrond); indelingsvoorstellen (raster, collage, redactioneel); kleurpalet uit de beelden.
- Ongedaan maken en opnieuw, en sneltoetsen.
- Export naar PNG, JPG en PDF.
- Meerdere moodboards per woning, ruimte en variant.

**Materialen en kleuren**
- Een palet per variant en per ruimte, met stalen, merk, artikelnummer, afmetingen, kleurcodes (alleen als ze bekend zijn), leverancier, link, prijs en waar elk materiaal gebruikt wordt.
- Kleuren gemeten uit de echte texturen en productfoto's (HEX en RGB).

**Productoverzicht**
- Producten met dezelfde uitvoering samengevoegd; foto, merk, artikelnummer, maten, uitvoering, aantal, ruimte, link, prijzen, status en opmerking.
- Filters en zoeken.
- Producten die alleen op een moodboard staan, worden apart getoond.

**Budget**
- Totaalbudget, onvoorzien en extra verlies.
- Overzicht: verwacht, resterend, uitgegeven, nog te besteden, zonder prijs, definitief tegenover schatting.
- Staafdiagrammen per categorie, ruimte en variant, en eigen posten.
- Ontbrekende prijzen tellen nooit als € 0.

**Boodschappenlijst**
- Duplicaten worden samengevoegd; materialen in rollen, verpakkingen en liters.
- Per regel: afvinken, aantal, status, leverdatum, alternatieven, opmerking en link.
- Groeperen per leverancier.
- Export naar CSV en PDF.

**Interieurplan als PDF**
- 16 onderdelen; je kiest zelf welke en in welke volgorde.
- A4 of A3, staand of liggend.
- Een rustige, redactionele vormgeving.
- Vectorplattegronden en -aanzichten.
- Alleen echte gegevens; lege onderdelen worden overgeslagen en gemeld.

**Collecties** in de product- en materialenbibliotheek, ook bruikbaar als filter in de moodboard-editor en bij het vervangen.

**Product vervangen door een alternatief**
- Het nieuwe product komt op zijn echte maten.
- Je kiest of de achterkant of het midden op dezelfde plek blijft, en of de draaiing behouden blijft.
- Je krijgt een waarschuwing bij botsingen of als het product niet past.

**Raambekleding**: gordijnen, vitrage, gordijnen met vitrage, rolgordijn, jaloezie, plissé en vouwgordijn, met stof, ophanging, overlap, plooifactor en prijs. Zichtbaar in 3D, en per variant.

**Renders bewaren** in het project (per variant), voor gebruik in moodboards, vergelijken en het interieurplan.

**Artikelnummer** bij producten (in de producteditor).

**Voorbereiding fase 8**: de map `src/integrations/` met contracten voor koppelingen en AI en een lege registry. Er is niets geactiveerd, er zijn geen nepfuncties en er wordt geen betaalde API gebruikt.

## Verbeterd en opgelost (7.11)

- **Materiaalslots** zijn uniek, ook als een model verschillende materialen met dezelfde naam heeft ("Hout", "Hout (2)"). Bestaande slotaanpassingen blijven werken.
- **Importoverzicht**:
  - Een textuur heet alleen "geladen" als er echt een afbeelding is.
  - Ontbrekende normal- en bump-maps worden gemeld, ook bij OBJ/MTL, met de bestandsnaam.
  - De controle geldt ook voor de textuurvelden van de extensies: clearcoat-ruwheid, volume, specular, iridescence, anisotropy en bump.
- **Ondersteunde glTF-extensies** zijn gecontroleerd tegen de loader:
  - `KHR_materials_pbrSpecularGlossiness` en `KHR_materials_variants` worden nu eerlijk als niet ondersteund gemeld.
  - `EXT_materials_bump` is toegevoegd.
- **Schaduw na het wisselen van werkgebied**: in fase 7 kon de realistische weergave na een zonwijziging een verouderde zonneschaduw tonen. Dat is opgelost. De regressietest van fase 6 controleert het.
- **Budget voor plankenvloeren**: rekent in recht, halfsteens of wild verband met het oppervlak plus 7 % snijverlies, met hergebruik van reststukken, in hele verpakkingen. Gesneden stukken tellen niet meer dubbel. De vloercalculator zelf is ongewijzigd.
- **Bovenbalk** past op een 13-inch Mac; de opslagstatus kort in als er weinig ruimte is.
- **Installatie**: `package-lock.json` bijgewerkt. `npm ci` installeert reproduceerbaar; 0 kwetsbaarheden in de productieafhankelijkheden.

## Gegevens en compatibiliteit

- Projectschema 6. Projecten uit fase 1–6 openen gewoon en krijgen één variant, *Hoofdontwerp*.
- Nieuwe projectvelden:
  - `variants` en `activeVariantId`;
  - `renders` en `moodboards`;
  - `budget` en `orders`;
  - `treatment` op openingen;
  - `sku` op producten.
- De IndexedDB-database gaat naar versie 4: de nieuwe store `collections`. Bestaande projecten en bibliotheken blijven staan.
- Projecten uit fase 7 openen niet in oudere versies.
- De vloer- en behangsystemen (wizards, patronen, calculators, weergave) zijn niet gewijzigd.

## Nieuwe afhankelijkheid

- `jspdf` 4.2.1, voor de PDF's (interieurplan, boodschappenlijst, moodboard). Het draait in de browser, zonder netwerk.
