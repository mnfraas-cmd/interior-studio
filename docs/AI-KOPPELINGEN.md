# AI-koppelingen instellen

Interior Studio werkt volledig zonder AI. Alle bestaande functies (tekenen, inrichten, materialen, renderen, plannen) blijven werken zonder abonnement of API-sleutel. AI is een optionele laag die je met je eigen accounts aanzet.

## Welke diensten

| Dienst | Waarvoor | Waar je een sleutel maakt |
| --- | --- | --- |
| OpenAI | Assistent, ontwerpvoorstellen, product- en materiaalherkenning, productzoeken (webzoeken) | platform.openai.com → API keys |
| Anthropic | Hetzelfde als OpenAI (kies er één van de twee) | console.anthropic.com → API Keys |
| fal | Foto naar 3D-model (TRELLIS.2, TRELLIS multi, Hunyuan3D v3), fotorealistische visualisatie (FLUX.1 Kontext [pro]) | fal.ai → Dashboard → Keys |
| Replicate | Foto naar 3D-model (TRELLIS, Hunyuan3D-2mv), visualisatie (FLUX.1 Kontext/Depth/Canny [pro]) | replicate.com → Account → API tokens |

Je hebt minimaal één assistentdienst (OpenAI óf Anthropic) en één beelddienst (fal óf Replicate) nodig om alle AI-functies te gebruiken. Elke dienst is los te gebruiken.

## Stap voor stap

1. Start de app zoals altijd met `Interior Studio starten.command` (of `npm run dev`). De sleutels worden bewaard door het lokale serverproces van de app, niet door de browser.
2. Klik rechtsboven op het **sterretje** (AI-instellingen).
3. Tabblad **Diensten en sleutels**: plak per dienst je sleutel en klik **Opslaan**. Klik daarna **Verbinding testen**. De test gebruikt een gratis controle (lijst met modellen of accountgegevens) en kost niets.
4. Tabblad **Modellen en kwaliteit**:
   - Kies de dienst voor de assistent en daarna het model uit de lijst. De lijst wordt live bij je account opgehaald; kies een model dat afbeeldingen begrijpt (voor foto's en screenshots) en webzoeken ondersteunt (voor de Personal Shopper).
   - Kies een recept voor **Foto naar 3D-model** en voor **Fotorealistische visualisatie**. Met **Model controleren (gratis)** haalt de app het actuele invoerschema op en, bij fal, de actuele prijs.
   - Kwaliteit: snel, normaal of hoog (bepaalt onder meer de textuurmaat van 3D-modellen).
5. Tabblad **Privacy en weergave**: per dienst kies je of de app elke keer om toestemming vraagt (standaard) of niet meer. Je kunt het meesturen van een projectsamenvatting uitzetten en de maximale afbeeldingsgrootte instellen. Hier zet je ook het budget weer zichtbaar.
6. Tabblad **Gebruik en kosten**: alle AI-aanroepen met tijdstip, dienst, model, taak, status en (waar bekend) tokens. Het logboek staat lokaal in `~/.interior-studio/ai-usage.jsonl`.

## Waar staan de sleutels

- Op een Mac in de **macOS-sleutelhanger** (dienst "Interior Studio AI"). Zie je ze daar niet, dan in `~/.interior-studio/ai-keys.json` met rechten 600 (alleen leesbaar voor jou).
- Je kunt ze ook als omgevingsvariabele meegeven: `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `FAL_KEY`, `REPLICATE_API_TOKEN`. Die gaan voor.
- De browser ziet een sleutel nooit; de interface toont alleen of er een sleutel is en de laatste vier tekens.
- Sleutels komen nooit in projectbestanden, exports (`.istudio`), interieurplannen of de gebouwde app. De acceptatietest controleert dat.
- De server accepteert alleen verzoeken van deze computer (localhost) met een vaste header, en praat alleen met de vaste adressen van de vier diensten.

## Wat er wordt verstuurd

Vóór elke externe aanroep toont de app een venster met precies wat er naar welke dienst gaat en, waar bekend, wat het kost. Niets wordt verstuurd zonder jouw klik op **Versturen**.

| Functie | Wat gaat er mee |
| --- | --- |
| Productherkenning | Paginatekst en/of screenshot en maximaal twee productfoto's, verkleind |
| Materiaalherkenning | Eén foto, verkleind |
| Foto naar 3D-model | Eén tot vier productfoto's, verkleind |
| Ontwerper en assistent | Tekstsamenvatting van het project (ruimtes, maten, muren, deuren, ramen, meubels, vergrendelingen) en namen, maten en prijzen uit je bibliotheek; geen bestanden |
| Personal Shopper | Je zoekopdracht en wensen; de dienst zoekt op internet |
| Visualisatie | De render (verkleind), optioneel een dieptekaart of randenkaart en maximaal drie referentiebeelden, plus de tekstopdracht |

## Nog uit te voeren met je eigen sleutels

Tijdens de ontwikkeling zijn er bewust geen kosten gemaakt (afspraak: "wel sleutels, geen testkosten") en had de ontwikkelomgeving geen internet. Alle koppelingen zijn getest tegen nagebootste diensten die de gedocumenteerde antwoordvormen van OpenAI, Anthropic, fal en Replicate teruggeven (zie `tests/browser/fase8/nagebootste_diensten.mjs` en `server/ai.test.ts`). Daarmee zijn toestemming, versturen, wachtrij, voortgang, annuleren, ophalen, valideren, normaliseren, labelen en opslaan getest, maar niet de echte antwoorden en beeldkwaliteit.

Doe daarom deze controles één keer zelf (kosten tussen haakjes, prijzen van december 2026):

1. **Verbinding testen** voor elke dienst (gratis).
2. **Productimport van een echte webshop**: open de Product Studio met de link van de WOOOD Batavier-bank. Verwacht: 320 × 176 × 74 cm, € 2.349, velvet, artikel 377655-VB (gratis; de app leest de pagina zelf). Probeer ook een winkel met een robotcontrole: de app meldt dat en stelt een screenshot met AI-herkenning voor.
3. **Productherkenning** met een screenshot (enkele centen aan tokens).
4. **Foto naar 3D-model** met TRELLIS.2 op fal of TRELLIS op Replicate (de actuele prijs staat in het toestemmingsvenster; reken op tientallen centen per model). Controleer dat het model naar de bevestigde maten wordt gebracht en als "AI-gegenereerd" in de bibliotheek staat.
5. **Material Studio** met je PVC-staal en de Eijffinger-link via HDS (gratis, lokaal; AI-herkenning optioneel: enkele centen).
6. **Ontwerpvoorstel** en **assistent** (enkele centen per vraag).
7. **Personal Shopper** (enkele centen plus de kosten van webzoeken bij je assistentdienst).
8. **Visualisatie** met FLUX.1 Kontext [pro] (€ 0,04 per beeld bij fal en Replicate volgens hun modelpagina's).

Gaat er iets mis, dan staat de foutmelding van de dienst in gewone taal in de app en in het gebruikslogboek.

## Uitbreiden

Nieuwe modellen voeg je toe in `src/integrations/recipes.ts` (een recept: dienst, modelnaam, verplichte velden en hoe de invoer wordt opgebouwd). De app haalt vóór elke opdracht het live invoerschema op en stuurt alleen velden mee die het model kent; ontbreekt een verplicht veld, dan stopt hij met een duidelijke melding. Met de geavanceerde modus kun je per recept extra invoer (JSON) meegeven.
