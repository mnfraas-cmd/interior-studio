# Licht, camera's en renderen (fase 6C)

## Drie weergaven

| | Ontwerpen | Realistisch | Renderen |
| --- | --- | --- | --- |
| Doel | snel werken | licht beoordelen | afbeelding maken |
| Licht | vast, gelijkmatig | zon, hemel door ramen, lampen | als Realistisch |
| Schaduw | geen | zon en (max. 4) lampen | zachte zonnerand door accumulatie |
| Extra | — | omgevingsreflecties, ambient occlusion, ACES | anti-aliasing, scherptediepte, nabewerking |

Alles is **rasterweergave**. Er is geen padtracering: de vloer-, wand- en behangpatronen worden in
een eigen shader berekend (ware maat, banen, rapporten); padtracers kunnen die shaders niet
gebruiken zonder alles eerst naar texturen te ‘bakken’. Daarom is gekozen voor een betrouwbare
rasterweergave die altijd werkt, met eerlijk benoemde beperkingen:

- Licht kaatst niet echt van wand naar wand. Indirect licht wordt benaderd met zwak omgevingslicht.
- Hemellicht door een raam is een vlaklicht in de raamopening (zonder schaduw).
- Reflecties komen uit een algemene omgevingskaart, niet uit de kamer zelf.
- Lichtsterkte: lumen → candela × vaste schaal (`LUMEN_SCALE`). Verhoudingen tussen lampen kloppen;
  het is geen fotometrische lichtberekening (geen lux-waarden).

## Daglicht

Zonnestand uit datum, kloktijd (zomertijd automatisch), breedte- en lengtegraad (NL standaard) en
de noordrichting van de plattegrond (NOAA-benadering, ±0,5°; getest in `core/sun.test.ts`).
Zonlicht komt alleen door ramen en deuren binnen: een onzichtbaar dak werpt schaduw, muren en
plafonds ook. Bewolkt: geen directe zon, egaler en helderder hemellicht. Kleur: warm bij lage zon.
Met de noordpijl op 180° (zon achter de muur) verdwijnen de zonvlekken — zie acceptatietest 6.

## Kunstlicht

Hanglamp, plafondlamp, spot, wandlamp, vloerlamp, tafellamp, ledstrip en indirect licht. Per lamp:
plaats, hoogte, lumen, kleurtemperatuur (1800–6500 K, snelkeuze 2200/2700/3000/4000/5000) of eigen
kleur, stralingshoek, kanteling en draaiing, schaduw aan/uit en aan/uit. Een geplaatst product
(bijvoorbeeld een lamp uit je bibliotheek) krijgt via **Werkend licht toevoegen** een lichtbron die
meebeweegt. Puntlichtschaduw kost zes renders per lamp; daarom werpen maximaal 4 lampen tegelijk
schaduw (melding in het paneel).

## Camera's en rondlopen

Camerastandpunten: positie, kijkrichting, hoogte, brandpuntsafstand (kleinbeeld-equivalent),
beeldverhouding (met kader in beeld) en **verticale correctie** (camera horizontaal, beeld
verschoven zoals een shift-objectief). Opslaan, dupliceren, bijwerken, heropenen; worden met het
project bewaard en geëxporteerd.

Rondlopen: slepen = kijken, W A S D / pijltjes = lopen, Shift = sneller, Q/E = kijkhoek, Esc =
terug. Muren houden je tegen (deuren en doorgangen niet; meubels wel doorloopbaar). Start in de
geselecteerde ruimte.

## Renderen

Camera (huidige of opgeslagen), beeld (liggend 16:9, vierkant, staand 4:5), resolutie tot 3840 ×
2160, kwaliteit (16/64/256 samples), PNG of JPG. Progressieve accumulatie: per sample een andere
subpixelpositie, zonrichting binnen de zonneschijf en (met scherptediepte) lenspositie. Voortgang,
annuleren, voorbeeld en downloaden. Nabewerking: belichting, witbalans (automatisch: half
meegaand met het licht), contrast, toonweergave (ACES / Khronos Neutral / geen), verscherping en
gloed. Er wordt niets aan het ontwerp veranderd of toegevoegd.

## Prestaties (Mac)

Prestatiestand Zuinig / Normaal / Hoog: schaduwkaart 1024/2048/4096, pixelratio 1/1,5/2, AO uit/aan.
Het paneel Visualiseren toont de GPU en het aantal texturen, geometrieën en shaders. Renders gebruiken
eigen render targets die na afloop worden vrijgegeven. Een grote render (4K) vraagt ±500 MB
GPU-geheugen; op een oudere Mac kan een lagere resolutie nodig zijn.
