# Wijzigingen fase 9: zelfstandige online webapplicatie

Interior Studio werkt nu ook als website met een vaste URL. Je hebt geen installatie, startbestand of Terminal nodig. Bestaande functies, het ontwerp en de Nederlandse interface zijn gelijk gebleven. Er is geen nieuwe app gebouwd: de bestaande app heeft een online opslaglaag en een server gekregen.

## Nieuw

- **Online server** (`server.mjs`). Eén Node-proces dat de app serveert, met een eigen API voor inloggen, projecten, versies, prullenbak, bibliotheek, instellingen, bestanden en back-ups. Ook de productimport en de AI-koppelingen uit fase 8 lopen nu via deze server.
- **Inloggen voor één eigenaar.** Je maakt het account aan met een installatiecode en krijgt 10 eenmalige herstelcodes. Je kunt je wachtwoord herstellen zonder e-mailservice. Verder: wachtwoord wijzigen, nieuwe herstelcodes, overal uitloggen. Er is geen openbare registratie.
- **Online opslag** in een privé bucket (S3), met streaming voor grote 3D-modellen en back-ups.
- **Versiegeschiedenis en prullenbak** in de app.
- **Conflictkeuze bij twee apparaten.** De versie die je niet kiest, blijft bewaard.
- **Opnieuw inloggen zonder werk te verliezen** als je sessie verloopt.
- **App-instellingen synchroniseren** tussen apparaten. Het gaat alleen om instellingen van Interior Studio zelf.
- **Back-up van alles** (`.istudio-backup`): downloaden en terugzetten, zowel online als lokaal. Dit is ook de verhuisroute vanaf fase 1 tot 8.
- **Opslaggebruik en opruimen** van bestanden die nergens meer gebruikt worden.
- **Nieuwe knop rechtsboven:** online heet die **Account, opslag en back-up** (persoonsicoon), lokaal **Opslag en back-up** (archiefpictogram).

## Veranderd

- **AI-sleutels.** Online worden ze versleuteld (AES-256-GCM) in de bucket bewaard. AI-instellingen meldt dat ze op je eigen server staan en nooit in de browser.
- **AI-gebruikslog.** Online staat het in de bucket, met limieten per minuut.
- **Productproxy en AI-routes.** Online zijn ze alleen beschikbaar na inloggen en alleen voor je eigen site. Lokaal blijft de controle op localhost.
- **Bovenbalk.** De navigatie houdt nu altijd zijn ruimte. De projectnaam en de variant worden kleiner als het krap wordt, en onder 1500 px verdwijnt de tekst naast het opslagstatusje.
- **Versie 0.9.0.** Er is een `start`-script, `railway.json` en `.gitignore`.

## Niet veranderd

- De lokale modus (artifact, `npm run dev`) werkt zoals in fase 8.
- Het `.istudio`-formaat voor één project.
- Alle functies werken zonder AI-sleutel.

## Na oplevering (29 december 2026)

- **Material Studio, ander materiaal:** bij een foto met vrijwel geen detail bleef **Volgende** in stap 2 grijs, zonder uitleg. Nu staat de reden in stap 2 zelf, en met **Toch deze foto gebruiken** ga je verder. Een oude AI-melding verdwijnt zodra je naar een andere stap gaat.
