# Wijzigingen fase 8

## Nieuw
- **AI-instellingen** (sterretje rechtsboven): OpenAI, Anthropic, fal en Replicate met eigen sleutels (macOS-sleutelhanger of beveiligd bestand), verbinding testen, live modellijst, recepten met live schema- en prijscontrole, kwaliteit, toestemming per dienst, privacy, gebruikslogboek en eigen tarieven.
- **Product Studio**: universele import van een productpagina (JSON-LD, productfeed, specificaties, Open Graph) met bron per gegeven; foto's, screenshot en 3D-bestand; AI-herkenning als aanvulling; origineel 3D-model eerst; AI-3D-model uit foto's via fal of Replicate met voortgang, annuleren, opnieuw, goedkeuren en normaliseren naar de bevestigde maten; vereenvoudigde vorm. Nieuwe 3D-formaten: FBX, USDZ, DAE, 3MF, STL, PLY.
- **Material Studio**: één ingang voor vloer, behang en overige materialen. Lichtcorrectie, naadloos maken, geschatte normal/ruwheid/hoogte/AO-kaarten, AI-herkenning van soort en oppervlak, behang van een webshoplink met rol, rapport, aansluiting en verspringing, waarschuwing bij te grove afbeeldingen. Nieuwe categorieën: parket, laminaat, beton, stuc, fluweel, linnen, bouclé, leer, vloerkleden.
- **Betere plankvariatie**: twaalf kandidaten, de vier meest verschillende gekozen.
- **Path tracing** in de browser: GI, zachte schaduwen, reflecties, glas, fluweel, scherptediepte, HDRI, ruisonderdrukking; patronen exact gebakken.
- **AI-visualisatie** vanuit een render met zes sferen, voor/na-schuifregelaar, beide beelden bewaard, altijd gelabeld als AI-bewerkt.
- **AI-hulp**: ontwerper (gecontroleerde voorstellen als nieuwe variant), Personal Shopper (alleen gecontroleerde echte producten), assistent (wijzigingen pas na goedkeuring, ongedaan te maken).
- **Vergrendelen voor AI** van producten en oppervlakken.
- Opgeslagen renders in het paneel Visualiseren, met herkomst (render, path tracing, AI-bewerkt).

## Gewijzigd
- Budget staat standaard niet meer in de navigatie (gegevens blijven; aan te zetten in de AI-instellingen).
- "Materiaal toevoegen" en "Product toevoegen" openen de studio's; de editors blijven bereikbaar via "Handmatig".
- Categorie "Houten vloeren" heet nu "Massief hout"; "PVC en laminaat" is gesplitst.

## Opgelost
- **8.9**: 10 pakken van 2,2 m² à € 30/m² kostten € 300 in plaats van € 660. Boodschappenlijst en budget gebruiken nu één berekening (`materialPurchase`).

## Projectbestanden
Schema blijft 6; nieuwe velden zijn optioneel (`aiLocks`, `renders[].engine`, `renders[].ai`, `pbr.*.origin`). Projecten uit fase 1–7 openen gewoon.
