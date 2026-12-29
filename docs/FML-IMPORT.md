# FML-import

## Wat er in het bestand staat (vastgesteld aan de hand van het eigen bestand)

`Plattegrond begane grond.fml` is JSON met deze structuur:

```
project
├─ name, settings { wallHeight: 258, useMetric: true }
└─ floors[1]  { name: "Begane grond", level: 0, height: 258 }
   └─ designs[1]
      ├─ walls[39]       a{x,y} → b{x,y}, thickness, balance, az/bz {z, h}, openings[]
      ├─ labels[9]       x, y, text (ruimtenamen)
      ├─ lines[2]        a, b, type "dashed_line"
      └─ areas, surfaces, items, dimensions, cameras, annotations: leeg
```

**Eenheid: centimeter.** Dat volgt uit `useMetric: true`, de wandhoogte van 258 (2,58 m) en de wanddiktes van 7 tot 47. In het importoverzicht kun je dit overschrijven.

**Openingen.** Ze hebben `type` (door, window, opening), `t`, `width`, `z`, `z_height` en `mirrored`. `t` is de plek van het **midden** van de opening als fractie van de muurlengte. Dat blijkt uit de drie dubbele tuindeuren in de achtergevel: met `t` als midden sluiten de vleugels exact op elkaar aan (101–160 en 160–219 cm, enzovoort). `z` is de borstwering, `z_height` de hoogte. Bij het hooggeplaatste badkamerraam is dat 130 en 85.

**Niet aanwezig in dit bestand:** ruimtes als vlakken, objecten, maatlijnen, oppervlakken. Ruimtes worden daarom **afgeleid uit de muren**: de gesloten vlakken die de hartlijnen vormen. De namen komen uit de labels die in die vlakken liggen. Eetkamer en keuken zijn één open ruimte en heten daarom samen "Eetkamer / Keuken".

## Omzetting

| FML | Interior Studio |
| --- | --- |
| x, y (cm) | x, z (m) = waarde × 0,01, exact; geen verschuiving |
| muur a → b, thickness | `wall` met dezelfde hartlijn en dikte |
| max(az.h, bz.h) | `wall.height` (schuin aflopende muren worden gemeld) |
| balance ≠ 0,5 | hartlijn verschoven + waarschuwing (komt in dit bestand niet voor) |
| opening t, width, z, z_height | `opening` met offset = t × lengte, breedte, borstwering, hoogte |
| mirrored [x, y] | `hingeAtEnd`, `opensToRight` (betekenis afgeleid; per deur om te draaien) |
| labels | namen van afgeleide ruimtes |
| lines | `guide` (hulplijn, gestippeld) |
| areas (indien aanwezig) | `area` uit `poly` (niet getest: zit niet in dit bestand) |
| items | niet geïmporteerd; gemeld in het overzicht |

## Controle

`src/import/fml.test.ts` gebruikt het eigen bestand als testbestand en controleert onder meer:

- 39 muren, 15 deuren, 9 ramen, 1 doorgang, alle muren 258 cm hoog;
- hart-op-hart buitenmaat 661,5 × 1549,5 cm;
- achtergevel 574,5 cm, eetkamergevel 625,5 cm;
- de posities van de zes tuindeuren (130,5 / 189,5 / 281 / 341 / 434 / 494 cm vanaf het beginpunt);
- raam 216,5 cm breed met borstwering 85 en hoogte 130, badkamerraam met borstwering 130 en hoogte 85;
- het netto oppervlak van het toilet: (676,5 − 13,5 − 558 − 5) × (1565,5 − 14 − 1396,5 − 5) = 1,50 m²;
- alle 39 muren sluiten aan (geen losse uiteinden).

Afgeleide netto vloeroppervlakken: woonkamer 29,73 m², eetkamer/keuken 29,35 m², entree 8,41 m², badkamer 7,44 m², hal 6,46 m², trap 1,96 m², toilet 1,50 m², kast wm/cv 1,48 m². Het netto oppervlak loopt tot de binnenkant van de muren. Er is niets afgetrokken voor uitsparingen die niet als muur in het bestand staan.
