# Materialen op ware grootte (fase 4)

## Uitgangspunten

- **Alles in meters.** Wandvlakken hebben UV-coördinaten in meters (u langs de muur, v omhoog), vloeren en plafonds (x, −z). Een textuur wordt nooit over een vlak uitgerekt: een muur groter maken of een raam toevoegen verandert de patroonschaal en -positie niet.
- **Niets verzinnen.** Onbekende maten blijven leeg. Een textuur zonder werkelijke maat wordt niet getoond; de calculator meldt welke gegevens ontbreken.
- **Origineel bewaren.** De textuureditor maakt een nieuw bestand; de bronafbeelding blijft in het materiaal staan.
- **Eén rekenregel.** `core/wallpaper.ts` en `core/patterns.ts` zijn de referentie (getest). De shader (`viewport/surfaceShader.ts`) gebruikt dezelfde formules, net als de calculators.

## Behang

Een baan k begint op `stripStart + k × rolbreedte`. In baan k is de patroonpositie

```
u = (x − naad_k − offsetU) / textuurbreedte
v = (y − offsetV + verspringing_k) / textuurhoogte
```

met `verspringing_k = k × offset` bij een verspringende aanzet, 0 bij een rechte aanzet en een vaste pseudo-willekeurige waarde bij vrije aanzet. De verspringing hoort dus bij de baan, niet bij de muur. Openingen zijn gaten in dezelfde UV-ruimte: boven, onder en naast een raam loopt het patroon door.

**Doorlopend rondom hoeken:** een vlak met deze optie sluit aan op het vlak links ervan met hetzelfde materiaal (rechterrand valt samen met de linkerrand, tolerantie 2 cm). De aanzet wordt dan `aanzet vorige − lengte vorige`. Een gesloten rondgang begint waar de kring sluit.

De textuur is één herhaling: breedte meestal de rolbreedte (of de horizontale herhaling), hoogte het rapport. De editor helpt dat in te vullen, maar alleen op jouw klik.

## Tegels en planken

Een textuur of variant hoort bij één tegel of plank. Patronen: recht, halfsteens, wildverband (vaste willekeurige verschuiving per rij), visgraat (rooster met liggende en staande planken; lengte wordt afgerond op een veelvoud van breedte + voeg, met melding), Hongaarse punt en diagonaal. Variatie (kleur, textuurvariant, spiegeling van de nerf) gebruikt een hash met vaste seed: dezelfde vloer bij iedere weergave. Voegen hebben anti-aliasing, zodat een voeg van 3 mm van ver niet flikkert.

## Kleurruimten en PBR

Basiskleur en varianten worden als sRGB gelezen; normal, roughness (groen), metalness (blauw), AO (rood), hoogte en alpha lineair. Alle maps volgen dezelfde fysieke maat en patroonberekening. Textuurafgeleiden worden analytisch bepaald (`textureGrad`), zodat naden tussen banen of tegels geen mipmap-randen geven. Een hoogtekaart wordt als reliëf (bump) getoond; vlakke wanden worden niet geometrisch vervormd. Meubels hebben geen fysieke UV's: daar wordt per vlak vanuit het object geprojecteerd (box-projectie in meters).

## Verf

HEX en RGB zijn de weergavekleur; RAL- en NCS-codes zijn referenties die je zelf toevoegt (er wordt niets omgerekend). Structuren (kalkverf, stuc, beton, linnen) zijn gesimuleerd. Een digitale kleur is een benadering: licht, beeldscherm en glansgraad bepalen hoe het er in het echt uitziet.

## Calculators

- **Behang:** snijlengte = hoogte + bijsnijden (+ verspringing), naar boven afgerond op het rapport; banen worden met first-fit op rollen verdeeld. Patroonverlies en restlengte worden getoond. Optie: stukken boven/onder openingen apart.
- **Tegels en planken:** de vloercontour wordt bemonsterd op 1/8 van de kleinste maat; per tegel/plank: geheel of gesneden. Daarop het snijverlies.
- **Vloer zonder patroon:** netto oppervlak + verlies, pakken als de inhoud bekend is.
- **Verf:** netto oppervlak × lagen ÷ dekking + extra.
- **Kosten per ruimte:** alleen waar prijs en eenheid bekend zijn.

## Toepassen

Een materiaal komt op een wandzijde, vloer, plafond, maatwerkobject (blok) of meubelonderdeel. Meubelonderdelen staan in `slotOverrides` van het geplaatste exemplaar: andere exemplaren van hetzelfde product veranderen niet. Behang en fotobehang alleen op wanden en plafonds. Iedere wijziging is één undo-stap; het verschuiven van een patroon in het wandaanzicht ook.

## Veiligheid (verbeterpunten fase 3)

- **Proxy:** alleen verzoeken van de app zelf; alleen http(s) op 80/443 zonder inloggegevens; DNS-controle bij het verbinden (private, lokale, link-local, gereserveerde IPv4/IPv6-adressen geblokkeerd, ook bij DNS-rebinding); doorverwijzingen handmatig, maximaal 5, iedere stap gecontroleerd; type HTML of afbeelding; downloads (ook na uitpakken) begrensd op 15 MB; tijdslimiet; antwoord met `nosniff` en sandbox-CSP.
- **Externe HTML** is data: DOMParser voert niets uit, alleen JSON-LD en metatags worden gelezen, alleen http(s)-afbeeldingen, maximaal 5 MB tekst.
- **3D-modellen** halen nooit ongemerkt iets van buiten op: verwijzingen naar externe adressen worden geblokkeerd en gemeld.
- **Productmaten:** decimalen in internationale notaties (`80,5 cm`, `80.5 cm`, `1.234,5 mm`, `1,234.5 mm`, `2 140 mm`). Bij drie cijfers achter één scheidingsteken wint de realistische lezing (5 mm – 20 m); onrealistische maten worden niet overgenomen en gemeld.

## Opslag en compatibiliteit

Schema 4. Projecten uit fase 1–3 openen gewoon; nieuwe afwerkingsvelden worden aangevuld. IndexedDB-versie 3 met een eigen store `materials`. Het `.istudio`-pakket bevat alle materiaalbestanden (bron, bewerkte textuur, PBR-maps, varianten). Verwijzingen naar ontbrekende materialen worden losgemaakt met een melding.

## Fase 6B: vloer uit een staal en behang-wizard

**Vloer uit staal** (Materialen → Vloer uit staal): foto van het staal → type (PVC, laminaat,
parket, massief hout, tegels, natuursteen, tapijt) → maten zoals de fabrikant ze opgeeft → patroon →
controleren. Automatisch: egale randen wegsnijden, nerfrichting herkennen (structuurtensor) en
rechtzetten, perspectiefvertekening signaleren (met optionele correctie), plank- of tegelvariaties
snijden met exact de plankverhouding, naadloos maken (tapijt). Kleuren blijven die van het staal;
het origineel wordt bewaard. Variaties zijn als **benadering** gemarkeerd. Zonder de werkelijke
breedte van het staal kloppen de plankmaten wel, maar is de grootte van de nerf een voorbeeldschaal
(dat staat erbij). Voorvertoning over 2–20 m² in bovenaanzicht en perspectief, bij daglicht of warm
licht, met schaalstok.

**Patronen:** recht, halfsteens, wildverband, visgraat, Hongaarse punt, diagonaal en (nieuw)
blokverband. Maten worden nooit stil aangepast: als visgraat of blokverband een andere verhouding
nodig heeft, staat er een waarschuwing met de maat die wordt gebruikt.

**Op ruimtes leggen:** één ruimte, meerdere ruimtes of de hele verdieping, met gemeenschappelijke
legrichting en startpunt (nulpunt, midden of hoek van een ruimte). Vloer-UV's zijn
wereldcoördinaten, dus het patroon loopt naadloos door onder deuren en wordt bij muren afgesneden.
Optioneel een overgangsprofiel in deuren waar twee verschillende vloeren samenkomen.

**Behang-wizard:** afbeelding → rolbreedte, rollengte, aansluiting (recht, verspringend, vrij),
rapport en herhalingen over de rol → voorstel voor de uitsnede van één rapport (automatische
herkenning van herhalingen in de afbeelding) of een andere keuze; waarschuwing bij vervorming of
ontbrekende gegevens → controle met voorvertoning. De geavanceerde editor blijft beschikbaar.

**Oppervlakte-eigenschappen:** naast ruwheid, metaal en reliëf nu ook stofglans (fluweel),
laklaag, brekingsindex (glas) en de **bron** van de waarden: opgave fabrikant, zelf ingesteld of
geschat (standaardwaarde voor de categorie).
