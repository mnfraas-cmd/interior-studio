# Maatwerk en meubelontwerp (fase 5)

## Datamodel

Een ontwerp (`model/custom.ts`) bestaat uit onderdelen in meubelcoördinaten, in meters: x = breedte (van voren gezien), y = hoogte vanaf de vloer, z = diepte met de voorkant naar +z. De achterkant van een kast ligt op de kleinste z, zodat hij tegen een muur kan staan.

Onderdeelvormen: blok, plaat, cilinder, afgerond blok en vrije vorm (een veelhoekig grondvlak dat verticaal wordt geëxtrudeerd). Ieder onderdeel heeft maten, positie (middelpunt), draaiing om de verticale as, spiegeling, materiaal, kleur, nerfrichting en eventueel een groep.

Een ontwerp is óf een **configurator** (parameters; de onderdelen worden telkens opnieuw berekend door `generateCabinet` / `generateShelves`, met vaste onderdeel-id's), óf **vrij** (de onderdelen zijn de bron). “Losmaken” zet een configurator om naar vrije onderdelen.

Een opgeslagen ontwerp is een product (`model.kind = 'custom'`) in de productbibliotheek. Ieder onderdeel is een materiaalslot, zodat een geplaatst exemplaar per onderdeel (of per rol) een ander materiaal kan krijgen zonder het ontwerp of andere exemplaren te wijzigen.

## Kastconfigurator

- Breedte = som van de modulebreedtes; de totale breedte wijzigen schaalt de modules naar verhouding.
- Korpushoogte = hoogte − sokkel/poten − bovenblad − kussen. Vakhoogtes worden naar verhouding in de beschikbare hoogte gepast; een ingevulde vakhoogte wordt vast en de andere vakken delen de rest.
- Iedere module heeft eigen zijwanden (zoals de meeste systeemkasten), bodem, bovenkant, tussenplanken, achterwand per vak (niet bij een doorkijk), legplanken en opliggende fronten met 3 mm naad.
- Module ‘doorgang’: geen korpus onder `bridgeBottom`; optioneel een kast erboven.
- Uitsparing onder een module (bijv. voor een radiator).
- Afwijkende diepte per module; de achterkanten blijven op één lijn.

## Rondom bestaande architectuur

`aroundOpeningConfig` (in `core/customPlacement.ts`) neemt de werkelijke wandzijde en opening: links en rechts van de opening (met speling) komen kastmodules van ten hoogste de ingestelde breedte; boven de opening een kast vanaf bovenkant kozijn + speling, eventueel minder diep. Te smalle restruimtes (< 15 cm) krijgen geen kast en worden gemeld. `placementOnFace` zet het meubel met de achterkant tegen het vlak.

`designConflicts` controleert per onderdeel: hoger dan de verdieping, in een muur, vóór een opening (binnen 60 cm voor het vlak en overlappend met het kozijn) en overlap met andere meubels. Gewone meubels krijgen dezelfde controle op openingen.

## Editor

- 3D (zelfde materialen en shader als de werkruimte), voor-, zij- (van rechts) en bovenaanzicht als SVG met maatlijnen en een maatketen van de modules.
- Selecteren in alle weergaven; Shift/⌘ voor meerdere. In vrije modus: toevoegen, dupliceren, kwartslag draaien, spiegelen, groeperen, uitlijnen, verplaatsen met exacte maten.
- Eigen ongedaan maken/opnieuw; de sneltoetsen van de werkruimte staan uit zolang de editor open is.
- Onderdelenlijst: gelijke onderdelen samengevoegd, maten op de millimeter, materiaal en nerf; als CSV te downloaden. Dit is een **ontwerpindicatie**, geen gecontroleerde productietekening: verbindingen, kantenband, beslag en zaagverlies zijn niet meegenomen.

## Exemplaren

- **Ontwerp bewerken (alle):** het product in de bibliotheek én alle geplaatste exemplaren worden bijgewerkt.
- **Alleen dit exemplaar:** er ontstaat een nieuw product (‘eigen variant’); alleen het bewerkte exemplaar verwijst ernaar.
- Materialen per exemplaar staan in `slotOverrides` en blijven los van het ontwerp.

## Beperkingen

- Geen boolean-bewerkingen (uitsnijden van vormen uit elkaar) en geen schuine of gebogen panelen behalve via vrije vormen en cilinders.
- Vrije vormen worden alleen verticaal geëxtrudeerd; ze worden niet gecontroleerd op zelfdoorsnijding.
- Draaien kan om de verticale as (staande cilinders, liggende platen kun je samenstellen met blokken).
- Deuren en lades zijn gesloten weergegeven; er is geen animatie of beslag.
- De botsingscontrole kijkt naar grondvlakken en hoogtes van onderdelen, niet naar de exacte 3D-vorm van gedraaide vrije vormen.
