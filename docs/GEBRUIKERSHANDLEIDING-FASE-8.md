# Gebruikershandleiding fase 8: AI, echte producten en fotorealistische beelden

Alles uit fase 1 tot en met 7 werkt zoals je gewend bent. Fase 8 voegt vier dingen toe: producten en materialen toevoegen vanaf een link of foto, een fysiek berekende render, AI-visualisaties en AI-hulp bij het ontwerpen en zoeken. AI is optioneel; zie `AI-KOPPELINGEN.md` om het aan te zetten.

Het budget staat standaard niet meer in de navigatie. Je gegevens blijven bewaard; zet het terug via AI-instellingen → Privacy en weergave → "Budget tonen".

## 1. Product toevoegen (Product Studio)

**Producten → Product toevoegen.** Vier stappen:

1. **Link of foto.** Plak de link van een productpagina, ongeacht merk of winkel, en/of voeg foto's, een screenshot of een 3D-bestand toe. Klik **Gegevens ophalen**. De app leest gestructureerde productgegevens, de productfeed van de winkel, de specificatietabel en Open Graph, en haalt de productfoto's op.
2. **Controleren.** Je ziet per gegeven de waarde, de bron (bijvoorbeeld "specificaties op de pagina", met het letterlijke citaat) en of het zeker is. Afmetingen moet je altijd zelf bevestigen. Ontbreekt iets, dan blijft het leeg; met **Aanvullen met AI-herkenning** kan een AI helpen, maar wat de AI vindt is altijd "controleren", en een maat zonder bron wordt niet overgenomen. Toont de winkel een robotcontrole, dan zegt de app dat: maak dan een screenshot van de pagina en gebruik AI-herkenning.
3. **3D-model.** In deze volgorde:
   - **Origineel 3D-model van de winkel of fabrikant**, als de pagina er een aanbiedt. Je bevestigt dat je het mag gebruiken.
   - **Eigen 3D-bestand** (GLB, glTF, OBJ, FBX, USDZ, DAE, 3MF, STL, PLY).
   - **AI-model uit productfoto's**: kies de beste foto (schuin van voren), eventueel met een egale witte achtergrond, en klik **3D-model maken**. Je ziet de voortgang en kunt annuleren of opnieuw genereren. Het resultaat wordt automatisch naar de bevestigde maten gebracht en op de vloer gezet, en staat naast de productfoto's zodat je kunt vergelijken. Draai het met de kwartslagknoppen als de voorkant verkeerd staat, en keur het goed.
   - **Vereenvoudigde vorm** op de echte maten, of **alleen een blok**.
4. **Plaatsen.** Opslaan in de bibliotheek en direct in de woning plaatsen. Een AI-model heet in de bibliotheek altijd "AI-gegenereerd", met uitleg in de notities. Het wordt nooit als fabrikantmodel gepresenteerd.

## 2. Materiaal toevoegen (Material Studio)

**Materialen → Materiaal toevoegen.** Kies wat je toevoegt:

### Vloer
PVC, laminaat, parket, massief hout, tegels, natuursteen of tapijt. Upload een foto van het staal (recht van boven, gelijkmatig licht), kies het type, vul de plankmaat in millimeters in (en bij voorkeur de werkelijke breedte van het staal op de foto), kies het legpatroon en de vellingkant. In de controlestap:
- **Egale randen wegsnijden** en **nerf recht leggen** gebeuren automatisch.
- **Belichting gelijktrekken** haalt lichtval en schaduw uit de foto.
- **Reliëf, glansverschil en AO schatten** maakt technische kaarten uit het staal. Die zijn een schatting, geen fabrikantgegevens, en staan zo in de notities.
- De app snijdt twaalf plankvarianten uit het staal en kiest de vier die onderling het meest verschillen; per plank wordt bovendien willekeurig gespiegeld. Er wordt geen hout bijgemaakt.

Met **Opslaan en toepassen…** leg je de vloer direct in één of meer ruimtes.

### Behang
Plak de webshoplink en klik **Gegevens ophalen**. De app zoekt rolbreedte, rollengte, patroonrapport, aansluiting en verspringing in de specificaties en laat zien waar elk gegeven vandaan komt. Wat niet op de pagina staat, vul je zelf in. Kies de afbeelding die het motief recht van voren toont (geen sfeerfoto). Daarna kies je welk deel één rapport is; de app waarschuwt als de verhouding niet klopt met rolbreedte en rapport, en als de afbeelding te grof is voor ware grootte. Het motief wordt nooit met AI vervangen of aangevuld: is de afbeelding niet goed genoeg, upload dan een betere.

### Ander materiaal
Fluweel, linnen, bouclé, leer, beton, stuc, natuursteen, metaal, vloerkleden, fineer, verf en meer. Upload een foto of plak een link, optioneel **Herkennen met AI** (soort, glans, kleur, reliëf en eventuele problemen met de foto, altijd als "AI-schatting"). Vul de werkelijke breedte van het stuk op de foto in; zonder die maat geen ware grootte. Lokaal verwerken: randen wegsnijden, belichting gelijktrekken, naadloos maken (randen laten overvloeien) en kaarten schatten. Je ziet hoe goed de naad sluit.

De originele foto wordt bij elk materiaal bewaard; de textuur is een bewerkte kopie.

## 3. Renderen

**Visualiseren → Afbeelding renderen…** Kies de methode:
- **Snel (raster):** zoals in fase 6 en 7.
- **Fysiek (path tracing):** indirect licht, zachte schaduwen, reflecties, glas en fluweel worden fysiek berekend. Stel het aantal lichtbounces in (5 is goed; 8 bij veel glas en spiegels), de ruisonderdrukking, en optioneel een eigen HDRI (.hdr) met hemelsterkte. Legpatronen, voegen en behangbanen worden exact meegenomen; het reliëf van patroonoppervlakken nog niet (dat staat bij het resultaat). Het duurt langer dan raster, de Mac blijft bruikbaar en je kunt altijd annuleren.

## 4. Fotorealistisch maken met AI

Na een render: **Fotorealistisch maken met AI…** (of bij een opgeslagen render in het paneel Visualiseren: **AI**). Kies een sfeer:
- **Strikt behoud** (alleen realisme), **Professionele interieurfotografie**, **Daglicht**, **Avondsfeer**, **Warm en sfeervol**, **Editorial**.
Optioneel een extra wens en, bij een model dat referenties gebruikt, maximaal drie productfoto's of materiaalstalen uit het project. De app vraagt het model het ontwerp exact te behouden.

Je krijgt een voor/na-schuifregelaar. **Render en AI-beeld opslaan in project** bewaart beide; het AI-beeld heet altijd "AI-bewerkt" en verwijst naar de render waarvan het komt. Het 3D-ontwerp verandert nooit. Controleer altijd of vorm, patroon en kleur nog kloppen: een AI-beeld is een interpretatie.

## 5. AI-hulp

Toverstaf rechtsboven.

### Ontwerper
Beschrijf wat je wilt ("leeshoek bij het raam, behoud de bank") en kies eventueel een ruimte of alleen favoriete producten. De AI doet een voorstel met producten en materialen uit je bibliotheek. Elke actie wordt gecontroleerd:
- staat het niet in een muur, een ander meubel, een raam of de draaicirkel van een deur, en binnen de ruimte;
- blijft er een doorloop van minimaal 60 cm (anders een waarschuwing);
- is het product of oppervlak niet vergrendeld, en bestaan product en materiaal echt.

Wat niet kan, zie je met de reden en wordt niet uitgevoerd. **Goedkeuren als nieuwe variant** maakt een nieuwe variant met de gekozen acties; je huidige ontwerp blijft ongewijzigd en alles is ongedaan te maken (⌘Z).

Muren, deuren en ramen past de AI nooit aan. Producten vergrendel je in de eigenschappen ("Vergrendeld voor AI"), oppervlakken bij hun materiaal ("Materiaal vergrendeld voor AI").

### Personal Shopper
Zoek een product met je wensen. De AI zoekt op internet; daarna haalt de app elke productpagina zelf op. Je ziet alleen producten waarvan de pagina echt bestaat en naam plus prijs of maten toont, met foto, merk, maten, materiaal, kleur, prijs, winkel en link. Links die niet te controleren zijn, staan apart. **Controleren en toevoegen** opent de Product Studio met die link; daar bevestig je de maten, maak je het 3D-model en voeg je het toe aan je bibliotheek of favorieten.

### Assistent
Stel vragen over je ontwerp. Vraag je om een wijziging, dan toont de assistent de acties met dezelfde controle; pas na **Toepassen in deze variant** gebeurt er iets, en het is ongedaan te maken.

## Vereenvoudigd of geavanceerd

Zonder technische kennis volg je steeds de stappen: product → link of foto → controleren → 3D → plaatsen; materiaal → foto → maten → toepassen; visualiseren → camera → fotorealistisch. In AI-instellingen zet je de geavanceerde modus aan voor eigen tarieven en extra modelinvoer.
