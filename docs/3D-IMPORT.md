# 3D-modellen importeren (fase 6A)

## Waarom een GLB eerst wit werd

GLTFLoader maakt voor afbeeldingen die *in* een GLB zitten (bufferView-afbeeldingen) zelf een
`blob:`-adres aan. De beveiliging die externe verzoeken tegenhoudt, blokkeerde dat adres ook: alle
texturen vielen weg en het model werd wit getoond. De oplossing (`resolveModelUrl` in
`src/import/modelImport.ts`) laat vier soorten adressen toe, in deze volgorde, en blokkeert de rest:

1. bestanden die jij zelf hebt gekozen (eigen object-URL's);
2. `data:`-adressen die in het bestand zelf staan;
3. bestanden die je naast het model hebt toegevoegd (op naam: `.bin`, texturen, `.mtl`);
4. lokale object-URL's die de loader zelf aanmaakt (UUID-vorm, zelfde herkomst).

Alles daarbuiten (bijvoorbeeld `https://…`) wordt niet opgehaald en staat in het importoverzicht.
Eigen object-URL's worden na het laden vrijgegeven.

## Ondersteund

- GLB en glTF (ingebed, of met losse `.bin` en texturen — via **Bestanden toevoegen**)
- OBJ met MTL en texturen
- Meerdere meshes en meerdere materialen per mesh (materiaalslots)
- Draco- en Meshopt-compressie; KTX2/Basis-texturen (transcoder lokaal in `public/basis/`)
- Basiskleur, normal, roughness, metalness, AO, emissive, transparantie, UV's, texture transforms,
  vertexkleuren, `KHR_materials_sheen` (fluweel), `transmission`/`ior`/`volume` (glas), `clearcoat`
  en `specular`. Kleurtexturen in sRGB, technische texturen lineair.

## Importoverzicht

Meshes, driehoeken, vertexkleuren, materialen (met herkende eigenschappen), geladen en mislukte
texturen, ontbrekende en geblokkeerde bestanden, niet-ondersteunde eigenschappen, werkelijke maten,
schaal en oriëntatie. Status: *Volledig geladen*, *Geladen met opmerkingen* of *Deels geladen*.
Een mislukte textuur wordt nooit als geslaagd gemeld; het materiaal valt terug op de basiskleur.

## Materialen aanpassen

Per materiaalslot, per geplaatst exemplaar: kleur (als tint over de originele textuur of als
vervanging), glans en ruwheid, een materiaal uit de bibliotheek, en **Origineel herstellen**.
Andere exemplaren en andere slots veranderen niet mee.

## Getest

`src/import/modelUrls.test.ts` (adresregels) en `tests/browser/fase6a_import.py` (in de browser):
fluwelen bank met ingebedde texturen en sheen, Draco- en Meshopt-varianten, vitrinekast met glas,
hout (texture transform) en messing, glTF met losse bestanden (eerst ontbrekend, daarna toegevoegd),
externe textuur (geblokkeerd), OBJ+MTL met twee materialen, vertexkleuren; plaatsen, materiaal
aanpassen en herstellen, exporteren en opnieuw importeren.

Het echte WOOOD Batavier-bestand zat niet bij de opdracht. De test gebruikt een model met dezelfde
opbouw (GLB, wit basiskleurfactor × bruine ingebedde textuur, normal map, sheen). Test het eigen
bestand via **Producten → Product toevoegen → Bestaand 3D-model**.
