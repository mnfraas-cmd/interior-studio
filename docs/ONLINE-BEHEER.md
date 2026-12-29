# Interior Studio online: installatie, beheer en updates

Interior Studio draait als een website op Railway. Je opent hem in Chrome of Safari, logt in en werkt verder waar je gebleven was. Je hoeft niets te installeren, en Claude is niet nodig om de app te gebruiken.

## Wat er online draait

| Onderdeel | Wat het doet |
|---|---|
| **Service `interior-studio`** | Eén Node-server (`npm start` → `server.mjs`). Serveert de app, regelt het inloggen, bewaart projecten, haalt productpagina's op en verstuurt AI-opdrachten. |
| **Bucket (objectopslag)** | Privé S3-opslag van Railway, 10 GB. Hierin staan je projecten, versies, prullenbak, bibliotheek, instellingen, 3D-modellen, texturen, renders en de versleutelde AI-sleutels. |

Het zware 3D-werk, de path tracing en het renderen draaien in je eigen browser, op de grafische kaart van je eigen computer. De server rekent daar niet aan mee.

## Eenmalig online zetten

Dit doe je één keer. Het kost ongeveer een kwartier.

1. **Broncode op GitHub.** De code staat in een privé repository op je GitHub-account (bijvoorbeeld `interior-studio`).
2. **Railway-project maken.** Ga naar [railway.com](https://railway.com), log in met GitHub en kies **New Project → Deploy from GitHub repo**. Kies de repository `interior-studio`. Railway leest `railway.json` en bouwt de app zelf (`npm ci --include=dev && npm run build`, daarna `npm start`).
3. **Bucket toevoegen.** Kies in het project **+ Create → Bucket**. De naam maakt niet uit.
4. **Bucket koppelen aan de service.** Open de service → **Variables** → **Add reference** en kies de bucket. Zet deze vijf variabelen erin: `BUCKET`, `ENDPOINT`, `REGION`, `ACCESS_KEY_ID` en `SECRET_ACCESS_KEY`.
5. **Eigen geheimen toevoegen.** Zet bij dezelfde service ook deze variabelen:

   | Variabele | Waarde |
   |---|---|
   | `APP_SECRET` | Een lange willekeurige reeks van minstens 32 tekens. Hiermee worden sessies ondertekend en AI-sleutels versleuteld. **Bewaar hem in je wachtwoordbeheerder en verander hem niet:** met een nieuwe waarde zijn opgeslagen AI-sleutels niet meer leesbaar. |
   | `SETUP_TOKEN` | Je installatiecode, zelf te kiezen, minstens 12 tekens. Die heb je nodig bij de eerste keer inloggen en als je al je herstelcodes kwijt bent. |
   | `NODE_ENV` | `production` |

   Laat je wachtwoordbeheerder een willekeurig wachtwoord van 48 tekens maken voor `APP_SECRET`.
6. **Vast webadres maken.** Kies bij de service **Settings → Networking → Generate Domain**. Je krijgt een adres zoals `interior-studio-production.up.railway.app`. Dat is je vaste URL. Zet hem in je bladwijzers.
7. **Controleren.** Open `https://<jouw-adres>/healthz`. Je ziet `{"ok":true,"version":"0.9.0"}`.

## Eerste keer inloggen

1. Open je vaste URL. Omdat er nog geen account is, zie je **Account aanmaken**.
2. Vul je installatiecode (`SETUP_TOKEN`), je e-mailadres en een wachtwoord van minstens 12 tekens in.
3. Je krijgt **10 herstelcodes**. Download ze of kopieer ze naar je wachtwoordbeheerder. Elke code werkt één keer. Ze worden niet nog eens getoond.
4. Daarna opent de app. Een tweede account aanmaken kan niet: er is geen openbare registratie.

## Je oude projecten overzetten

1. Open je oude versie, de artifact of de versie op je computer.
2. Klik rechtsboven op het archiefpictogram (**Opslag en back-up**) → **Back-up downloaden**. Je krijgt een `.istudio-backup`-bestand met al je projecten, producten, materialen, collecties, instellingen en bestanden.
3. Open de online versie en log in.
4. Kies **Account, opslag en back-up → Back-up terugzetten** en selecteer het bestand.

Losse projecten kun je ook overzetten met **Project importeren** (`.istudio`).

AI-sleutels gaan nooit mee in een back-up of export. Vul ze online opnieuw in via **AI-instellingen**.

## Dagelijks gebruik

Website openen → inloggen → project openen → ontwerpen → de app slaat automatisch op → uitloggen → op een andere computer inloggen en verder werken.

- **Automatisch opslaan:** een paar seconden na elke wijziging. Rechtsboven zie je *Opgeslagen om …*.
- **Twee computers tegelijk:** sla je op terwijl het project ondertussen op een ander apparaat is gewijzigd, dan vraagt de app wat je wilt. Je kiest **Mijn versie bewaren** of **Andere versie openen**. De versie die je niet kiest, blijft bewaard in de versiegeschiedenis.
- **Sessie verlopen:** je logt opnieuw in in het venster dat verschijnt. Je werk blijft staan en wordt daarna opgeslagen.
- **Eerste keer laden na een pauze:** op het gratis plan valt de server na 5 tot 10 minuten zonder verkeer in slaap. Het eerste bezoek daarna duurt 10 tot 30 seconden. Daarna werkt alles op normale snelheid.

## Beheer in de app

Alles staat onder **Account, opslag en back-up** (het persoonsicoon rechtsboven).

| Taak | Waar |
|---|---|
| Wachtwoord wijzigen | Account → Wachtwoord wijzigen. Andere apparaten worden uitgelogd. |
| Nieuwe herstelcodes | Account → Nieuwe herstelcodes. De oude codes vervallen. |
| Overal uitloggen | Account → Overal uitloggen. |
| Wachtwoord vergeten | Inlogscherm → **Wachtwoord vergeten?** → e-mailadres + herstelcode + nieuw wachtwoord. |
| Herstelcodes ook kwijt | Inlogscherm → Wachtwoord vergeten? → **Geen herstelcodes meer? Gebruik de installatiecode.** |
| Eerdere versie terugzetten | Versiegeschiedenis. Er wordt elke 10 minuten een versie bewaard. Je houdt de laatste 40, plus één per dag over de afgelopen 30 dagen. |
| Verwijderd project terughalen | Prullenbak. Een verwijderd project blijft daar 30 dagen. |
| Opslag bekijken en opruimen | Opslag. Toont het gebruik van de 10 GB. **Opruimen** verwijdert alleen bestanden die nergens meer gebruikt worden en ouder zijn dan 7 dagen. |
| AI-sleutels | AI-instellingen. De sleutels worden versleuteld op de server bewaard, nooit in de browser. |

## Updates

Railway bouwt en publiceert automatisch zodra er een nieuwe versie op GitHub staat. Je projecten blijven in de bucket staan en gaan bij een update niet verloren.

- **Via Claude:** vraag in een chat (met GitHub gekoppeld) om een wijziging. Claude past de code aan, test die en zet hem op GitHub. Railway publiceert de nieuwe versie binnen een paar minuten.
- **Via github.com:** kleine tekstwijzigingen kun je zelf maken met de potloodknop op GitHub. Railway publiceert ze daarna vanzelf.
- **Terug naar een vorige versie:** kies in Railway **Deployments**, dan bij een eerdere deployment **Redeploy**.

Maak voor elke grote update een back-up.

## Omgevingsvariabelen

| Variabele | Verplicht | Standaard | Betekenis |
|---|---|---|---|
| `APP_SECRET` | ja | — | Ondertekent sessies en versleutelt AI-sleutels (minstens 32 tekens). |
| `SETUP_TOKEN` | ja | — | Installatiecode voor het eerste account en als laatste herstelmogelijkheid. |
| `NODE_ENV` | ja | — | `production`: alleen HTTPS, beveiligde cookies, HSTS. |
| `BUCKET`, `ENDPOINT`, `REGION`, `ACCESS_KEY_ID`, `SECRET_ACCESS_KEY` | ja | — | Koppeling met de Railway-bucket (via **Add reference**). |
| `S3_PATH_STYLE` | nee | `1` | `0` als je een andere S3-aanbieder met virtual-hosted adressen gebruikt. |
| `STORAGE_DIR` | nee | — | Opslag in een map in plaats van een bucket. Alleen bedoeld voor lokaal testen. |
| `MAX_UPLOAD_MB` | nee | `300` | Grootste bestand dat je kunt uploaden (3D-model, textuur). |
| `MAX_PROJECT_MB` | nee | `60` | Grootste projectbestand, zonder de losse bestanden. |
| `RATE_AUTH` | nee | `10` | Aantal inlogpogingen per IP-adres per 15 minuten. |
| `PORT` | nee | `8080` | Wordt door Railway gezet. |

## Beveiliging in het kort

- Alles loopt via HTTPS. Een http-adres wordt doorgestuurd.
- Er is één eigenaar en geen openbare registratie. Zonder inloggen geeft elk verzoek *401*.
- Wachtwoorden worden met scrypt gehasht. Herstelcodes zijn eenmalig en worden alleen als hash bewaard.
- De sessiecookie is HttpOnly, Secure en SameSite=Strict, ondertekend met `APP_SECRET`, en 30 dagen geldig. Na een wachtwoordwijziging of herstel vervallen alle oude sessies.
- Aanvragen van andere websites worden geweigerd: de server controleert Origin en Sec-Fetch-Site, en wijzigende verzoeken moeten een eigen header meesturen.
- Inloggen, de AI-routes en de productproxy hebben een limiet op het aantal verzoeken.
- AI-sleutels worden versleuteld met AES-256-GCM en staan niet in de frontend, de browseropslag, exports of back-ups.
- Geüploade bestanden worden altijd als download aangeboden (`application/octet-stream`), nooit als webpagina. De productproxy weigert interne adressen en controleert ook elke doorverwijzing.

## Problemen oplossen

| Wat je ziet | Wat je doet |
|---|---|
| De pagina laadt lang na een pauze | Wacht 30 seconden. De server werd wakker. |
| *Niet opgeslagen: log opnieuw in* | Log in via het venster dat verschijnt. Daarna wordt alsnog opgeslagen. |
| *Niet opgeslagen: geen verbinding* | Controleer je internet. Het project blijft open. Zodra de verbinding terug is, wordt bij de volgende wijziging opgeslagen. |
| De site werkt helemaal niet meer | Kijk in Railway of het maandtegoed op is (**Usage**). Op het gratis plan stopt de service tot de volgende maand. Je gegevens blijven bewaard. |
| Opgeslagen AI-sleutels werken niet meer | `APP_SECRET` is veranderd. Zet de oude waarde terug of vul de sleutels opnieuw in. |

## Onafhankelijk van Claude

De app, de code, de opslag en je gegevens staan op jouw eigen GitHub- en Railway-account. Zeg je je Claude-abonnement op of verwijder je deze chat, dan blijft alles werken. Je verliest alleen de hulp bij nieuwe wijzigingen. Iedere ontwikkelaar kan verder met de handleiding in `VERDER-ONTWIKKELEN.md`.
