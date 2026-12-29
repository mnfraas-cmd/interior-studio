# Start hier: Interior Studio overdragen aan Claude of een ontwikkelaar

Dit pakket bevat alles om verder te werken aan Interior Studio: de volledige broncode, alle handleidingen en de tests.

## Wat er online draait (stand 29 december 2026)

| Onderdeel | Waar |
|---|---|
| App (versie 0.9.0) | https://interior-studio-production-6e509bbe.up.railway.app |
| Broncode | GitHub, privé repository `mnfraas-cmd/interior-studio`, branch `main` |
| Hosting | Railway, project `lively-wonder`, service `interior-studio`, gratis plan |
| Opslag | Railway-bucket `wrapped-eclair` (EU West, Amsterdam), gekoppeld via variabelen |
| Lokale versie | Claude-artifact "Interior Studio" (lokale modus, met back-up downloaden en terugzetten) |

Elke nieuwe versie op `main` zet Railway automatisch online.

Wachtwoorden, herstelcodes, installatiecode en `APP_SECRET` staan **niet** in dit pakket. Die bewaart de eigenaar zelf.

## Verder werken met Claude

Start een nieuwe chat, upload deze zip en plak dit bericht:

> Dit is mijn webapp Interior Studio (zip bijgevoegd). Hij staat ook in de GitHub-repository `mnfraas-cmd/interior-studio` en draait op Railway: elke nieuwe versie op `main` gaat automatisch online op https://interior-studio-production-6e509bbe.up.railway.app. Lees eerst `START-HIER.md`, `docs/VERDER-ONTWIKKELEN.md` en `docs/ONLINE-BEHEER.md`. Ik wil: [je wijziging].

Voor het online zetten van wijzigingen moet GitHub gekoppeld zijn in claude.ai: Instellingen → Connectors → GitHub. De Claude GitHub-app moet ook toegang hebben tot de repository `interior-studio`. Staat er op GitHub een nieuwere versie dan in deze zip? Dan geldt GitHub.

## Wat waar staat

| Bestand | Inhoud |
|---|---|
| `docs/GEBRUIKERSHANDLEIDING.md` | Hoe het programma werkt: alle onderdelen, sneltoetsen, problemen |
| `docs/ONLINE-BEHEER.md` | Online zetten, inloggen, beheer, updates, variabelen, problemen oplossen |
| `docs/BACKUP-EN-HERSTEL.md` | Back-ups, versiegeschiedenis, prullenbak, noodherstel |
| `docs/KOSTEN-HOSTING.md` | Kosten (€ 0 op het gratis plan) en limieten |
| `docs/VERDER-ONTWIKKELEN.md` | Architectuur, mappen, lokaal draaien, tests, regels |
| `docs/TESTRESULTATEN-FASE-9.md` | Alle testresultaten en de live controle |
| `docs/WIJZIGINGEN-FASE-9.md` | Wat er in fase 9 is veranderd |
| `docs/…-FASE-7.md`, `…-FASE-8.md` | Handleidingen en technische keuzes van eerdere fasen |
| `tests/browser/LEESMIJ.md` | Hoe je de browsertests draait |

## Fasen tot nu toe

1. Projectopzet, datamodel, 2D/3D-werkruimte
2. Wandgeometrie, ruimtedetectie, FML-import (Floorplanner), onderleggers, opslag
3. Producten: bibliotheek, toevoegen via link, foto of 3D-model, parametrische vormen
4. Materialen: PBR, behang op ware grootte, tegels, planken, calculators
5. Maatwerk en 3D-import (verbeteringen)
6. Vloer- en behangwizard, licht, daglicht, camera's, rondlopen, renderen
7. Varianten, moodboards, budget, bestelinfo, raambekleding, interieurplan als pdf
8. AI-koppelingen (optioneel, eigen sleutels): Product Studio, Material Studio, path tracing, AI-visualisatie, AI-ontwerper, Personal Shopper
9. Zelfstandige online webapplicatie: Railway, één eigenaar met login, online opslag, versiegeschiedenis, back-up en herstel
