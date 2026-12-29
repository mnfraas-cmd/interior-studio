# Back-up en herstel

## Wat automatisch gebeurt

| Bescherming | Hoe |
|---|---|
| **Automatisch opslaan** | Een paar seconden na elke wijziging, online in de bucket. |
| **Versiegeschiedenis** | Elke 10 minuten bewaart de app een versie. Dat gebeurt ook bij elke keuze na een conflict. Je houdt de laatste 40 versies, plus één per dag over de afgelopen 30 dagen. |
| **Prullenbak** | Een verwijderd project blijft 30 dagen terug te zetten. |
| **Bestanden** | 3D-modellen, texturen en renders worden nooit vanzelf verwijderd. **Opruimen** wist alleen bestanden die geen enkel project, geen versie, de prullenbak en de bibliotheek gebruikt, en die ouder zijn dan 7 dagen. |

Deze bescherming staat in dezelfde bucket als je projecten. Een eigen back-up buiten Railway beschermt je ook als je account of bucket verloren gaat.

## Zelf een back-up maken (advies: maandelijks en voor grote updates)

1. Klik rechtsboven op het persoonsicoon → **Back-up downloaden**.
2. Je browser downloadt `Interior Studio back-up <datum>.istudio-backup`.
3. Bewaar het bestand op een tweede plek, bijvoorbeeld OneDrive, Google Drive of een USB-stick.

De back-up bevat alle projecten met hun varianten, camera's, renders, moodboards en budgetten. Ook zitten erin: de productbibliotheek met 3D-modellen, de materialen met texturen, collecties, je app-instellingen en alle bestanden. Je wachtwoord, herstelcodes en AI-sleutels zitten er bewust **niet** in.

## Terugzetten

1. Klik op het persoonsicoon → **Back-up terugzetten** en kies het `.istudio-backup`-bestand.
2. De app zet eerst de bestanden terug, daarna de bibliotheek en tot slot de projecten. Je ziet hoe ver de app is.
3. Je krijgt een overzicht, bijvoorbeeld *Teruggezet: 3 project(en), 12 producten, 8 materialen, 2 collecties, 140 bestanden*.

Staat hetzelfde project al online? Dan bewaart de app eerst de huidige online versie in de versiegeschiedenis en overschrijft hij het project daarna. Er gaat niets verloren. In de lokale versie is er geen versiegeschiedenis: daar wordt hetzelfde project gewoon overschreven.

Een back-up terugzetten werkt ook in de lokale versie (artifact of computer). Zo kun je in beide richtingen overstappen.

## Eén project

- **Exporteren:** Project → **Exporteren (.istudio)**. Het bestand bevat het project met al zijn bestanden.
- **Importeren:** **Project importeren** en kies het `.istudio`-bestand.

## Noodherstel: alles opnieuw opbouwen

Is het Railway-project of de bucket weg? Dan zet je de app zo opnieuw op:

1. Volg *Eenmalig online zetten* in `ONLINE-BEHEER.md`: een nieuw project vanuit dezelfde GitHub-repository, met een nieuwe bucket en dezelfde variabelen.
2. Maak een account aan met je installatiecode.
3. Kies **Back-up terugzetten** met je laatste back-up.
4. Vul je AI-sleutels opnieuw in.

Gebruik je hetzelfde `APP_SECRET` en blijft de bucket bestaan? Dan blijven ook je AI-sleutels leesbaar.

## Controle

Zet een back-up af en toe terug in de lokale versie (de artifact) en open een project. Zie je je woning met materialen en meubels? Dan is de back-up bruikbaar.
