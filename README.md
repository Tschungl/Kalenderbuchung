# Kalenderbuchung

Terminbuchungs-Plattform für Firmen. Sie ist an Google Kalender und Outlook angebunden, unterstützt Teams und verhandelt Termine mit KI-Unterstützung.
Mandantenfähig: Jede Firma ist eine eigene Organisation mit eigenen Mitgliedern, Meeting-Typen, Buchungsseite und optional eigener Domain.

## Funktionen

**Buchen**
- Öffentliche Buchungsseite `/<organisation>/<meeting-typ>` mit Monatskalender, Zeitzone des Kunden (umstellbar). Die freien Zeiten kommen schon mit dem Seitenaufruf, der nächste Monat wird vorgeladen.
- Vor dem Buchen wird der Slot erneut geprüft, dann landet der Termin im Kalender des Gastgebers: Google mit Meet-Link oder Outlook mit Teams-Link. Die Einladungen verschickt der Kalender.
- **Firma** ist bei jeder Buchung ein freiwilliges Feld, auch im Chat mit dem Assistenten. Sie steht im Kalender, in der Mail an den Gastgeber, in Übersicht, Suche, Webhook und Export. Im Betreff des Termins stehen beide Firmen und die Sprache der Buchung, die eigene lässt sich in den Einstellungen festlegen.
- **Eigene Fragen** im Buchungsformular pro Meeting-Typ: Text, Telefonnummer, Auswahl, Häkchen oder eine weitere Person, Pflicht oder freiwillig. Die Antworten stehen im Kalender, in der Mail an den Gastgeber, in der Übersicht, im Webhook und im Export.
- Bestätigungsmail mit Link zum Verschieben oder Absagen, auf Wunsch nur bis zu einer Frist vor dem Termin; Erinnerungsmails vorher (Zeitpunkte wählbar)
- **Mit Bestätigung** (pro Meeting-Typ): Kunden stellen eine Anfrage, die Zeit ist sofort reserviert, und der Termin steht mit der Zusage. Gastgeber antworten im Dashboard oder über den Link in der Mail, ohne Antwort verfällt die Anfrage. Beim Verschieben gilt der alte Termin, bis die neue Zeit bestätigt ist.
- Nach der Buchung mit einem Klick in den eigenen Kalender: Google, Outlook, Apple und andere
- **Hinweise zum Termin** pro Meeting-Typ, zum Beispiel Anfahrt oder Türcode. Sie stehen erst nach der Buchung auf der Seite, in Bestätigung und Erinnerung und im Kalendereintrag. Auf Wunsch geht es danach auf der eigenen Webseite weiter.
- **Nachricht nach dem Termin** mit eigenem Text und Knopf, von einer Stunde bis zu einer Woche danach. Kunden stimmen beim Buchen ausdrücklich zu und können es sich jederzeit anders überlegen.
- Gastgeber bekommen eine Mail bei neuen, verschobenen und abgesagten Terminen (abschaltbar), auf Wunsch mit Grund der Absage
- **Im Kalender geändert:** Verschiebt ein Gastgeber einen Termin direkt bei Google oder Outlook, gilt die neue Zeit und alle Beteiligten bekommen sie per Mail. Löscht er ihn dort, fragt die App nach, ob der Termin ausfällt.
- Buchende können Kollegen mit einladen (Name optional, Anzahl pro Meeting-Typ einstellbar). Diese bekommen die Kalendereinladung, eine eigene Mail und die Erinnerungen.
- Ist ein Kalender nicht erreichbar, gibt es keine freien Zeiten, damit nichts doppelt gebucht wird. Die Person bekommt eine Mail und sieht im Dashboard, was zu tun ist. Gleichzeitige Buchungen derselben Zeit verhindert eine Sperre pro Gastgeber.

**Meeting-Typen und Teams**
- Pro Meeting-Typ einstellbar: Dauer, Puffer, Vorlauf, Zeitraster, Ort, Gäste und höchstens so viele Termine pro Tag und Woche
- **Kunden wählen die Dauer:** auf Wunsch stehen bis zu acht Längen zur Wahl. Zu jeder erscheinen sofort die passenden Zeiten, ein Link kann eine davon vorauswählen.
- **Gruppentermine:** Mehrere Kunden buchen denselben Termin, zum Beispiel einen Kurs mit zehn Plätzen. Freie Plätze stehen auf Wunsch bei jeder Zeit. Im Kalender gibt es dafür einen Eintrag, und Kunden erfahren nicht, wer noch kommt. Die Teilnehmerliste zeigt alle auf einen Blick, von dort lässt sich allen schreiben oder der Termin für alle verschieben, übergeben und absagen.
- **Nur zu bestimmten Zeiten:** eigene Wochentage und Uhrzeiten pro Meeting-Typ, auf Wunsch auch außerhalb der Arbeitszeit der Gastgeber. Laufend buchbar oder nur in einem festen Zeitraum, zum Beispiel für eine Messe.
- Öffentlich, nur über den Link erreichbar oder pausiert
- Videokonferenz pro Meeting-Typ: Google Meet, Microsoft Teams oder Zoom, Link wird automatisch erzeugt
- Gastgeber-Modi: einzeln, kollektiv (alle Pflicht-Gastgeber müssen frei sein, optionale nicht), Round Robin mit Gewichtung
- **Selbst eintragen:** Ruft ein Kunde an oder kommt vorbei, trägt das Team den Termin in wenigen Sekunden ein, auch ohne E-Mail-Adresse und zu jeder freien Uhrzeit. Vorlauf, Limits und Buchungszeitraum gelten nur für Kunden. Genauso lässt sich ein Termin verschieben.
- **Serientermine:** Stammkunden für bis zu 26 Termine auf einmal eintragen, zum Beispiel zehnmal dienstags um 10 Uhr. Belegte Tage fallen weg, Feiertage und Urlaub sind schon abgewählt. Der Kunde bekommt eine einzige Mail mit allen Terminen und kann jeden davon einzeln verschieben oder absagen. Das Team sagt auf Wunsch alle übrigen in einem Schritt ab.
- **Im Team übergeben:** Ist jemand krank, übernimmt eine andere Person den Termin. Die App zeigt, wer zu dieser Zeit frei ist, trägt ihn dort in den Kalender ein und schreibt dem Kunden, wer jetzt für ihn da ist. Zeit und Link des Kunden bleiben gleich.
- **Urlaub und Krankheit:** Alle Termine einer Person in einem Zeitraum auf einmal regeln. Die App schlägt zu jedem Termin eine freie Vertretung vor, die Vorschläge lassen sich einzeln ändern, und was niemand übernehmen kann, wird mit einer Nachricht abgesagt. Neue Buchungen sind in dieser Zeit gesperrt. Mitglieder regeln das für sich, Inhaber und Admins für alle.
- **Wochenansicht:** Das ganze Team auf einen Blick oder eine Person als Stundenplan mit Arbeitszeiten, Feiertagen und belegten Zeiten aus ihrem Kalender. Ein Klick auf eine freie Stelle trägt dort einen Termin ein, ein Klick auf einen Termin öffnet seine Seite mit allen Angaben.
- Mitglieder per E-Mail einladen, Rollen Inhaber / Admin / Mitglied, mehrere Organisationen pro Person
- Verfügbarkeit pro Wochentag mit mehreren Zeitfenstern (z.B. Mittagspause), Urlaub und Ausnahmetage, Zeitzone, eigenes Tageslimit
- **Gesetzliche Feiertage** sind von selbst frei: bundesweit, nach Bundesland oder für Österreich, die USA, Indien und die Vereinigten Arabischen Emirate
- **Mehrere Kalender pro Person:** Konten bei Google und Outlook gemischt, pro Kalender ankreuzen, ob er als belegt zählt, und auswählen, wohin neue Termine kommen
- Zentrale Buchungsübersicht mit Suche und Export als Tabelle (CSV für Excel), Statistik
- **Nicht erschienen:** Mit einem Klick vermerken, wer nicht gekommen ist. Das zählt in der Statistik, steht beim Kunden und verhindert die Nachricht nach dem Termin.
- **Kundenverzeichnis:** alle Termine einer Person auf einen Blick, mit Telefonnummer zum Antippen und Folgetermin mit einem Klick
- **Protokoll:** Inhaber und Admins sehen ein Jahr lang, wer im Team was geändert hat, zum Beispiel an einem Meeting-Typ oder den Einstellungen. Beim einzelnen Termin steht, wer ihn verschoben, übergeben oder abgesagt hat. Kommt ein Schlüssel für ein fremdes Programm, ein Webhook oder ein weiterer Admin dazu, bekommen alle Inhaber eine Mail.

**Datenschutz**
- Auskunft über eine Person herunterladen und ihre Daten löschen, beides mit einem Klick
- Kundendaten auf Wunsch nach einer festen Frist automatisch löschen, die Statistik bleibt
- Mitglieder sehen auf Wunsch nur ihre eigenen Termine und Kunden
- Eigenen Zugang und ganze Organisation selbst löschen, vergessene Geräte abmelden

**KI-Terminverhandlung** (Claude API)
- Passt keine angebotene Zeit, schreibt der Kunde frei, wann er kann. Dass eine KI antwortet, steht von Anfang an dabei.
- Der Assistent prüft Zeiten und schlägt sie vor, bucht direkt oder fragt beim Gastgeber nach. Er handelt nur über Werkzeuge, die serverseitig gegen die Regeln prüfen.
- Pro Meeting-Typ einstellbar: zusätzliche Uhrzeiten je Wochentag (auch mehrere, z.B. mit Mittagspause), kürzerer Vorlauf, Hinweise und die Freigabe: jeder Termin, nur zusätzliche Zeiten oder nichts. Muss der Gastgeber zustimmen, steht das von Anfang an im Chat. Kunden können dann auf Wunsch bis zu drei Zeiten vorschlagen, der Gastgeber sucht sich eine aus.
- **Fragen im Gespräch:** Statt im Formular klärt auf Wunsch der Assistent die eigenen Fragen im Chat. Er lädt genannte Personen mit ein und bucht erst, wenn alle Pflichtfragen beantwortet sind (prüft der Server).

**Gestaltung und Ausbau**
- Gestaltung der Buchungsseite mit Live-Vorschau: Farbe, Logo (Datei auswählen genügt), Texte, Schrift, Buttons, Hintergrund (hell, getönt, dunkel)
- **Pflichtangaben:** Impressum und Datenschutz sind auf jeder Buchungsseite und in jeder Mail an Kunden verlinkt. Dort steht auf Wunsch auch, was eine GmbH auf Geschäftsbriefen angeben muss.
- Dashboard für Computer und Handy, hell oder dunkel je nach Einstellung des Geräts. **Als App** kommt es mit eigenem Symbol auf den Startbildschirm.
- **Deutsch und Englisch für Kunden:** Buchungsseite, KI-Chat, Mails, Kalendereintrag und Fehlermeldungen. Die Sprache steht fest oder richtet sich nach dem Browser, pro Organisation und pro Meeting-Typ. Auf Deutsch mit Sie (Standard) oder Du.
- **Eigene Texte übersetzt:** Titel, Beschreibung, Fragen mit ihren Auswahlmöglichkeiten, Hinweise und die Nachricht nach dem Termin übersetzt die KI beim Speichern in die andere Sprache. Jede Übersetzung lässt sich im Meeting-Typ ändern. Antworten kommen beim Gastgeber mit seinen eigenen Fragen an.
- **Deutsch und Englisch für das Team:** Dashboard, Einstellungen, Anmeldung, Mails an Gastgeber und Einladungen. Jede Person wählt ihre Sprache unter „Mein Konto“, am Anfang gilt die des Browsers. Startseite und Anmeldung haben einen Umschalter (`?lang=en`).
- Eigene Domain pro Organisation (z.B. `termine.firma.de`) mit automatischem HTTPS
- Einbettung auf Firmenwebseiten (Skript, Popup-Button oder iframe)
- Webhooks und REST-API mit API-Schlüsseln, dazu eine Anleitung mit fertigen Befehlen für n8n und eine OpenAPI-Beschreibung

## Schnellstart lokal

```bash
cp .env.example .env          # mindestens AUTH_SECRET und Google-Zugang eintragen
docker run -d --name kalender-db -p 127.0.0.1:5432:5432 \
  -e POSTGRES_USER=kalender -e POSTGRES_PASSWORD=kalender -e POSTGRES_DB=kalender postgres:16-alpine
npm install
npx prisma migrate dev
npm run dev                   # http://localhost:3000
```

Getestet wird mit `npm test`. Steht `DATABASE_URL` in der Umgebung, laufen auch die Tests mit Datenbank:

```bash
DATABASE_URL=postgresql://kalender:kalender@localhost:5432/kalender npm test
```

Eine Belastungsprobe (`src/lib/stress.test.ts`) lässt Kunden und Team zufällig und gleichzeitig buchen, verschieben, übergeben und absagen, mit einem Kalender, der ab und zu nicht antwortet, und einer App, die mittendrin abstürzt. Danach darf niemand doppelt belegt und kein Kurs überfüllt sein, und in den Kalendern muss genau das stehen, was gebucht ist. Sie läuft kurz bei jedem Testlauf mit. Länger und mit anderen Zufallszahlen:

```bash
STRESS_STEPS=3000 STRESS_SEED=7 npx vitest run --silent=false src/lib/stress.test.ts
```

Freie Zeiten rechnen die Tests zweimal aus, einmal wie die App und einmal so einfach wie möglich, mit zufälligen Arbeitszeiten, Puffern, Limits und Zeitzonen und auch über Zeitumstellungen hinweg. Beide Ergebnisse müssen gleich sein, und was die Buchungsseite anzeigt, muss sich auch buchen lassen. Mit mehr Fällen:

```bash
RANDOM_CASES=6000 RANDOM_SEED=7 npx vitest run --testTimeout=120000 src/lib/availability.random.test.ts
```

Browser-Tests klicken die fertige App auf Computer und Handy durch und prüfen jede Seite auf Barrierefreiheit (WCAG 2.2 AA). Google, Microsoft, der KI-Assistent und der Mailserver sind dabei simuliert, die Datenbank ist echt:

```bash
npx playwright install chromium   # einmalig
npm run build && npm run test:e2e
```

Zum Ausprobieren ohne Google-Zugang: `DEMO_CALENDAR=1` setzen. Dann gibt es simulierte belegte Zeiten, und Buchungen bekommen einen Beispiel-Videolink. Nicht im echten Betrieb verwenden.

## Betrieb auf einem Server

Voraussetzungen: ein Server mit Docker und eine Domain (z.B. `termine.example.com`), deren DNS auf den Server zeigt.

```bash
git clone https://github.com/Tschungl/Kalenderbuchung.git && cd Kalenderbuchung
./einrichten.sh                                # fragt Adresse, Google-Zugang und Mailserver ab und schreibt .env
docker compose up -d                           # lädt das fertige Image und startet alles
docker compose exec app node pruefen.mjs       # prüft, ob alles funktioniert
```

**Einrichten:** `./einrichten.sh` erzeugt Schlüssel und Passwörter, zeigt die Weiterleitungs-URIs für Google und Microsoft und lässt sich wiederholen, bis alles eingetragen ist. Alle Einstellungen mit Erklärung stehen in `.env.example`. Nach einer Änderung an `.env` übernimmt `docker compose up -d` die neuen Werte.

**Prüfen:** `pruefen.mjs` probiert Datenbank, öffentliche Adresse, Zertifikat, die Zugangsdaten von Google, Microsoft und Zoom, Mailserver, KI-Assistent, Datensicherung und Hintergrundarbeit wirklich aus und sagt zu jedem offenen Punkt, was zu tun ist. Mit `--mail ich@firma.de` verschickt es dabei eine Test-Mail. Das Einzige, was etwas kostet, ist eine Anfrage an die KI (weniger als ein Hundertstel Cent).

**HTTPS:** Auf Wunsch startet der mitgelieferte Reverse Proxy Caddy mit und holt die Zertifikate von selbst, auch für die eigenen Domains der Kunden (nur für geprüfte Domains). Läuft auf dem Server schon ein anderer (Traefik, nginx, Pangolin, Cloudflare Tunnel), soll er auf Port 3000 zeigen und `X-Forwarded-For` und `X-Forwarded-Proto` setzen. Eine Anmeldung davor darf er nicht verlangen, sonst kommen Kunden nicht auf die Buchungsseiten.

**Wer hineinkommt:** Ohne weitere Angabe kann jede Person, die sich anmeldet, eine eigene Organisation anlegen. Mit `SIGNUP_ALLOWED=firma.de,kim@partner.de` dürfen das nur diese Domains und Adressen, alle anderen brauchen eine Einladung. Das begrenzt auch, wer auf Kosten des Betreibers den KI-Assistenten benutzt. Adressen aus Microsoft-Konten zählen dabei nur, wenn `AUTH_MICROSOFT_ENTRA_ID_ISSUER` auf die eigene Mandanten-ID festgelegt ist.

**Im Blick behalten:** Wer mit seiner E-Mail-Adresse in `OPERATOR_EMAILS` steht, findet im Dashboard die Seite „Betrieb“. Sie zeigt dieselben Prüfungen wie `pruefen.mjs`, verschickt auf Knopfdruck eine Test-Mail und listet auf, welche Organisationen die App wie stark nutzen. Daten von deren Kunden zeigt sie nicht. Für Microsoft-Konten gilt dasselbe wie eben.

**Aktualisieren:** `git pull && docker compose pull && docker compose up -d`. Umstellungen der Datenbank laufen beim Start der App. Welcher Stand läuft, steht auf der Seite „Betrieb“. Wer den Code geändert hat, baut selbst: `docker compose up -d --build`.

**Überwachen:** `/api/health` antwortet mit 200, solange App und Datenbank laufen. Beim Start schreibt die App Hinweise ins Protokoll (`docker compose logs app`), falls eine wichtige Einstellung fehlt oder unsicher ist.

### Datensicherung

Der Container `backup` sichert die Datenbank einmal am Tag in den Ordner `backups` und behält die letzten 14 Sicherungen (`BACKUP_KEEP`). Den Ordner regelmäßig auf einen anderen Rechner kopieren, zusammen mit einer Kopie von `.env`: Ohne `AUTH_SECRET` und `ENCRYPTION_KEY` müssen sich nach dem Zurückspielen alle neu anmelden.

```bash
docker compose exec backup sichern             # sofort sichern, z.B. vor einem Update

# Zurückspielen:
docker compose stop app
docker compose exec backup sichern zurueck kalender-2027-01-13_03-00-00.dump
docker compose start app
```

Beim Zurückspielen entsteht zuerst eine neue Datenbank, erst danach wird getauscht. Eine beschädigte Datei richtet deshalb keinen Schaden an, und die Daten davor bleiben als Datenbank `kalender_vorher` liegen, bis wieder etwas zurückgespielt wird.

## Sicherheit

- **Zugänge verschlüsselt:** Kalender- und Zoom-Zugänge sowie Webhook-Geheimnisse liegen mit AES-256-GCM verschlüsselt in der Datenbank, von Anmeldungen nur Prüfsummen. Bestehende Daten stellt die App beim Start selbst um. Wer danach zu einer Version vor dieser Umstellung zurückgeht, muss sich neu anmelden und Zoom neu verbinden.
- **Schutz vor Massenanfragen:** Buchen, Absagen, KI-Gespräche, freie Zeiten und REST-API sind pro Anschluss oder Organisation begrenzt (`src/lib/security/rateLimit.ts`). Damit die Adresse der Besucher stimmt, muss `TRUSTED_PROXIES` zur Zahl der Reverse Proxys passen.
- **Unsichtbare Bot-Prüfung:** Vor jeder Buchung und jedem KI-Gespräch löst der Browser im Hintergrund eine Rechenaufgabe, während der Kunde das Formular ausfüllt (`src/lib/security/botCheck.ts`). Es gibt keine Bilderrätsel, keinen fremden Dienst und keine Cookies. Das hält einfache Bots ab und macht Massenbuchungen teuer. Ein Bot, der einen echten Browser steuert, kommt hindurch, für ihn gelten die Grenzen pro Anschluss und Adresse.
- **Obergrenze je Kunde:** Eine E-Mail-Adresse kann höchstens 5 offene Termine gleichzeitig buchen, einstellbar unter „Einstellungen“ (`src/lib/customerLimit.ts`). Für Termine, die das Team einträgt, und für die REST-API gilt sie nicht.
- **Kopfzeilen:** Jede Seite läuft mit strenger Content Security Policy: Nur Skripte der App mit Einmal-Kennung werden ausgeführt. Nur `/embed/…` darf in fremde Webseiten eingebettet werden.
- **Webhooks** erreichen nur öffentliche https-Adressen. Geprüft wird die tatsächlich benutzte IP-Adresse.
- **Keine Werbung über Buchungen:** Google und Microsoft schicken die Einladung im Namen des Gastgebers an jede Adresse, die jemand ins Formular schreibt. Namen dürfen deshalb keine Internetadresse enthalten, und Links aus Nachricht und Antworten stehen nicht im Kalender, sondern nur im Dashboard und in der Mail an den Gastgeber.
- **Berechtigungen** prüfen zwei Tests für jede Aktion und jede Seite des Dashboards, jeweils ohne Anmeldung, als Inhaber einer anderen Organisation und als Mitglied (`src/app/permissions.test.ts`, `e2e/sicherheit.spec.ts`). Neue Aktionen und Seiten sind von selbst dabei.
- **Einladungen** nimmt die App nur dann von selbst an, wenn die E-Mail-Adresse bewiesen ist. Das ist sie bei Google, bei Microsoft nur mit fester Mandanten-ID in `AUTH_MICROSOFT_ENTRA_ID_ISSUER`. Sonst zählt der Link aus der Einladungsmail.

## Datenschutz

Betreiber und Firmen finden hier, was sie für Datenschutzerklärung und Verzeichnis der Verarbeitungen brauchen. Eine Rechtsberatung ersetzt das nicht.

- **Gespeichert** werden von Kunden Name, Firma, E-Mail-Adresse, Telefonnummer, Zeitzone, Nachricht und Antworten, dazu Name und Adresse eingeladener Personen und Gespräche mit dem KI-Assistenten. Von Teammitgliedern Name, Adresse, Verfügbarkeit und die verschlüsselten Kalenderzugänge. Belegte Zeiten aus den Kalendern liegen höchstens drei Minuten im Arbeitsspeicher.
- **Nachricht nach dem Termin:** Für Werbung ist in Deutschland eine ausdrückliche Zustimmung nötig, auch für die Bitte um eine Bewertung. Das Kästchen dafür ist nie vorausgewählt, die Antwort steht an der Buchung und in der Auskunft. Zurücknehmen lässt sie sich über den Link in der Bestätigung. „Alle Kunden“ ist nur für Nachrichten gedacht, die zum Termin selbst gehören.
- **Gruppentermine:** Kunden sehen höchstens, wie viele Plätze frei sind. Der Kalendereintrag enthält keine Namen und lädt nur die Gastgeber ein, der Termin für den eigenen Kalender hängt an der Bestätigung.
- **Weiterleitung nach der Buchung:** Die nächste Seite erfährt nichts über Kunde oder Termin.
- **Buchungsseiten** setzen keine Cookies, laden nichts von fremden Servern und zählen keine Besuche. Cookies gibt es nur für die Anmeldung im Dashboard. Auch die Bot-Prüfung speichert nichts im Browser und überträgt keine Angaben über das Gerät.
- **Auskunft und Löschen:** Unter „Kunden“ laden Inhaber und Admins alles über eine Person als Text herunter oder löschen es. Das geht erst, wenn kein Termin mit ihr mehr ansteht.
- **Aufbewahrungsfrist:** Unter „Einstellungen“ zwischen 3 Monaten und 10 Jahren nach dem Termin wählbar. Gelöscht wird einmal am Tag, nach einer Änderung der Frist frühestens nach 24 Stunden, damit sich ein Versehen korrigieren lässt.
- **Protokoll:** Unter „Einstellungen“ sehen Inhaber und Admins, wer aus dem Team etwas geändert hat. Namen und Daten von Kunden stehen nicht darin, und warum jemand fehlt, auch nicht. Einträge verschwinden nach einem Jahr. Löscht ein Mitglied seinen Zugang, bleibt nur „Ehemaliges Mitglied“ stehen.
- **Was bleibt:** Zeit, Meeting-Typ und Gastgeber für die Statistik. Einträge in den Kalendern, verschickte Mails, Empfänger von Webhooks und Datensicherungen erreicht die App nicht, dort muss man selbst löschen.
- **Wer Daten bekommt:** Google oder Microsoft (Kalendereinträge und Einladungen), der Mailanbieter, bei Bedarf Zoom und die Ziele der Webhooks. Anthropic bekommt Gespräche mit dem KI-Assistenten (Name, Nachrichten, Antworten und darin genannte Adressen, dazu die freien Zeiten) und zum Übersetzen die Texte der Meeting-Typen, aber keine Kundendaten aus Buchungen. Mit allen Dienstleistern ist in der Regel ein Vertrag zur Auftragsverarbeitung nötig.

## Google einrichten

1. In der [Google Cloud Console](https://console.cloud.google.com/) ein Projekt anlegen.
2. Unter „APIs & Dienste“ die **Google Calendar API** aktivieren.
3. „OAuth-Zustimmungsbildschirm“ konfigurieren: Typ „Extern“, damit sich auch andere Firmen anmelden können. Diese Bereiche hinzufügen: `calendar.readonly`, `calendar.events`, `openid`, `email`, `profile`.
4. Unter „Anmeldedaten“ eine **OAuth-Client-ID** vom Typ „Webanwendung“ erstellen.
   Autorisierte Weiterleitungs-URI: `https://<deine-domain>/api/auth/callback/google` (lokal: `http://localhost:3000/api/auth/callback/google`).
5. Client-ID und Secret in `.env` als `AUTH_GOOGLE_ID` und `AUTH_GOOGLE_SECRET` eintragen.

Beim Anmelden fragt Google mit eigenen Häkchen, ob die App den Kalender lesen und ob sie Termine eintragen darf. Beide sind nötig. Fehlt eins, weist das Dashboard darauf hin, und die Buchungsseite zeigt keine Zeiten mit dieser Person.

Solange die App bei Google den Status „Test“ hat, können sich nur eingetragene Testnutzer anmelden, höchstens 100. Außerdem [läuft ihr Kalenderzugriff nach sieben Tagen ab](https://support.google.com/cloud/answer/15549945), dann müssen sie ihn neu verbinden. Für den Betrieb den Status auf „In Produktion“ stellen und die App von Google verifizieren lassen, weil die Kalender-Bereiche als „sensibel“ gelten.

## Microsoft 365 / Outlook einrichten (optional)

1. Im [Azure Portal](https://portal.azure.com/) unter „App-Registrierungen“ eine neue App anlegen.
   Kontotypen: „Konten in allen Organisationsverzeichnissen und persönliche Microsoft-Konten“.
2. Umleitungs-URI (Web): `https://<deine-domain>/api/auth/callback/microsoft-entra-id`.
3. Unter „API-Berechtigungen“ für Microsoft Graph (delegiert) hinzufügen: `openid`, `profile`, `email`, `offline_access`, `User.Read`, `Calendars.ReadWrite`.
4. Unter „Zertifikate & Geheimnisse“ einen geheimen Clientschlüssel erstellen.
5. In `.env` eintragen: `AUTH_MICROSOFT_ENTRA_ID_ID` (Anwendungs-ID), `AUTH_MICROSOFT_ENTRA_ID_SECRET` (Wert des Schlüssels).

Danach erscheint auf der Login-Seite zusätzlich „Mit Microsoft 365 / Outlook anmelden“. Wer sich so anmeldet, bekommt Belegt-Zeiten aus Outlook, und Buchungen landen in seinem Outlook-Kalender. Bei Firmenkonten kommt automatisch ein Teams-Link dazu, private Microsoft-Konten erhalten einen Termin ohne Teams. In einem Team können Google- und Outlook-Nutzer gemischt sein.

## Mehrere Kalender

Unter Dashboard → Verfügbarkeit verbindet jede Person weitere Google- und Outlook-Konten und kreuzt an, welche Kalender als belegt zählen. Neue Termine kommen in genau einen Kalender, der immer mitzählt. Mit jedem verbundenen Konto kann man sich auch anmelden.

Lässt sich ein ausgewählter Kalender nicht mehr lesen, zum Beispiel nach einem Passwortwechsel oder weil er gelöscht wurde, zeigt die Buchungsseite lieber keine Zeiten als falsche. Die App prüft das bei jeder Abfrage und zusätzlich alle sechs Stunden. Sie schreibt der betroffenen Person eine Mail, und in der Übersicht und auf der Team-Seite steht ein Hinweis mit dem Weg zur Lösung.

## Zoom einrichten (optional)

1. Im [Zoom App Marketplace](https://marketplace.zoom.us/) unter „Develop → Build App“ eine **General App** anlegen (user-managed).
2. OAuth-Weiterleitung und Allow List: `https://<deine-domain>/api/integrations/zoom/callback`.
3. Bereiche (Scopes): `meeting:write:meeting`, `meeting:delete:meeting`, `user:read:user`.
4. Client-ID und Secret in `.env` als `ZOOM_CLIENT_ID` und `ZOOM_CLIENT_SECRET` eintragen.

Danach verbindet jeder Gastgeber sein Zoom-Konto unter Dashboard → Integrationen → Videokonferenz. Bei Meeting-Typen mit Ort „Zoom“ legt die App pro Buchung ein Zoom-Meeting an, trägt den Link in Kalender und Mails ein und löscht es bei Absage wieder. Ohne Verbindung wird der feste Zoom-Link aus der Ortsangabe des Meeting-Typs verwendet. Legt Zoom kein Meeting an, zum Beispiel weil der Gastgeber den Zugriff dort entzogen hat, klappen Buchungen weiter wie ohne Verbindung, und er bekommt eine Mail.

**Teams:** Bei Ort „Microsoft Teams“ erzeugt Outlook für Gastgeber mit Microsoft-365-Anmeldung automatisch ein Teams-Meeting. Für Gastgeber mit Google Kalender wird der feste Teams-Link aus der Ortsangabe verwendet.

## Eigene Domains

Im Dashboard unter „Einstellungen“ trägt eine Organisation ihre Domain ein (z.B. `termine.firma.de`) und legt beim Domain-Anbieter zwei Einträge an:

| Typ | Name | Wert |
| --- | --- | --- |
| CNAME | `termine.firma.de` | Adresse der App, z.B. `termine.example.com` |
| TXT | `_kalender.termine.firma.de` | `kalender-verify=<Token aus dem Dashboard>` |

Nach „Prüfen“ ist die Domain aktiv. Caddy holt das Zertifikat beim ersten Aufruf (`/api/domains/check` erlaubt nur geprüfte Domains). Unter der eigenen Domain zeigt `/` die Startseite der Organisation und `/<meeting-typ>` die Buchung. Seiten anderer Organisationen gibt es dort nicht, und das Dashboard bleibt auf der Hauptadresse.

Wer die App ohne Docker startet, lässt sie auf `localhost` oder `0.0.0.0` lauschen, nicht auf `127.0.0.1`. Sonst antworten eigene Domains mit einem Fehler.

## KI-Terminverhandlung

`ANTHROPIC_API_KEY` setzen (Schlüssel von [console.anthropic.com](https://console.anthropic.com/)). Ohne Schlüssel gibt es keinen Chat: Gebucht wird dann normal, eigene Fragen stehen im Formular. Optional wählt `NEGOTIATION_MODEL` ein anderes Modell (Standard: `claude-opus-5-5`). Neuere Modelle wie `claude-opus-5-6` setzen voraus, dass Anthropic die Anfragen 30 Tage aufbewahrt. Aktiviert wird die Verhandlung pro Meeting-Typ.

Der Assistent handelt nur über Werkzeuge. Ob eine Zeit frei ist, ob sie eine Freigabe braucht und ob alle Pflichtfragen beantwortet sind, prüft bei jedem Aufruf der Server. Fällt der Dienst aus, bleibt die Nachricht des Kunden stehen und er kann es noch einmal versuchen.

## E-Mail

SMTP-Zugang (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`) eintragen, z.B. von Postmark, Brevo, Mailgun oder dem eigenen Mailserver. Ohne SMTP werden Mails nur ins Log geschrieben.

**Viele auf einmal:** Google und Outlook nehmen nur begrenzt viele Anfragen gleichzeitig an, Outlook zum Beispiel vier pro Postfach. Die App hält sich daran. Weist ein Anbieter trotzdem etwas ab oder ist er kurz gestört, versucht sie es innerhalb von sechs Sekunden bis zu zweimal noch einmal.

**Nichts geht verloren:** Mails, Webhooks und das Löschen abgesagter Termine in Kalender und Zoom stehen in der Datenbank, bis sie geklappt haben. Fällt der Mailserver aus oder startet die App neu, versucht sie es nach 1, 5, 20 und 60 Minuten, dann nach 3, 8 und 12 Stunden noch einmal. Was danach offen bleibt oder an einer unbekannten Adresse scheitert, sehen Inhaber und Admins in der Übersicht.

Eine Mail behält bei jedem Versuch dieselbe Kennung (`Message-ID`). Kam sie doch schon an und nur die Quittung des Mailservers nicht, erkennen viele Postfächer die zweite daran.

Erinnerungen und Wiederholungen laufen im Minutentakt in der App selbst, auch bei mehreren App-Instanzen geht jede Nachricht nur einmal raus. Wer den Takt lieber von außen steuert, setzt `DISABLE_REMINDER_LOOP=1` und ruft jede Minute `POST /api/cron/reminders` mit `Authorization: Bearer <CRON_SECRET>` auf.

## Abstürze und Verbindungsabbrüche

- **Die App stürzt mitten in einer Buchung ab** oder startet für ein Update neu: Die Zeit ist dann schon reserviert, aber Kalendereintrag und Mails fehlen noch. Nach dem Neustart bringt der Minutentakt solche Termine zu Ende. Im Kalender entsteht dabei nichts doppelt, weil alle Versuche dieselbe Kennung benutzen. Antwortet der Kalender eine knappe halbe Stunde lang nicht, wird die Zeit wieder frei.
- **Dem Kunden bricht die Verbindung weg:** Sein Browser versucht es dreimal von selbst noch einmal. An einer Kennung des Formulars erkennt die App dieselbe Buchung und zeigt den Termin vom ersten Mal. Beim Verschieben und Absagen ist es genauso.
- **Eigene Programme** schicken beim Buchen über die REST-API die Kopfzeile `Idempotency-Key` mit und dürfen es dann ebenfalls gefahrlos wiederholen.

## Änderungen im Kalender

Gastgeber dürfen gebuchte Termine auch direkt in ihrem Kalender verschieben oder löschen. Die App sieht regelmäßig nach: am letzten Tag vor dem Termin alle zehn Minuten, in der Woche davor stündlich, sonst alle sechs Stunden und immer kurz vor einer Erinnerung.

- **Verschoben:** Hat sich fünf Minuten lang nichts mehr geändert, gilt die neue Zeit. Kunde, Gäste und Gastgeber bekommen eine Mail, und erinnert wird an die neue Zeit.
- **Gelöscht:** Abgesagt wird nie von selbst, es kann ja ein Versehen gewesen sein. Der Gastgeber bekommt eine Mail und entscheidet im Dashboard: absagen, wieder eintragen oder ohne Eintrag stattfinden lassen. Bis dahin gehen keine Erinnerungen raus.
- **Vom Kunden abgesagt:** Lehnt der Kunde die Einladung in seinem eigenen Google- oder Outlook-Kalender ab, bekommt der Gastgeber ebenfalls eine Mail und entscheidet: absagen oder trotzdem stattfinden lassen. Auch hier gehen bis dahin keine Erinnerungen raus. Absagen von Gästen zählen nicht, und bei Gruppenterminen gibt es keine Einladung, die sich ablehnen ließe.

Bei Terminen mit mehreren Gastgebern zählt der Kalender des Hauptgastgebers, denn dort steht der Termin.

## Einbettung

Im Dashboard unter „Integrationen“ steht fertiger Code, zum Beispiel:

```html
<div data-kalender="firma/beratung"></div>
<script src="https://termine.example.com/embed.js" async></script>
```

Die Höhe passt sich automatisch an. Ein Popup statt der eingebetteten Ansicht gibt es mit `<a href="…/firma/beratung" data-kalender-popup>Termin buchen</a>`. Nach einer Buchung löst die Seite das Ereignis `kalender:booked` auf `window` aus. Muss der Gastgeber noch zustimmen, steht darin `pending: true`. Ist am Meeting-Typ eine Seite für danach eingetragen, öffnet sie sich anschließend im ganzen Fenster.

Sind Name und E-Mail schon bekannt, stehen sie auf Wunsch gleich im Formular: in Links mit `…/firma/beratung?name=Kim%20Muster&email=kim@firma.de`, bei der Einbettung mit `data-kalender-name` und `data-kalender-email`.

Können Kunden die Dauer wählen, stellt `?duration=60` oder `data-kalender-duration="60"` sie schon ein. Können sie sich aussuchen, bei wem der Termin ist, geht das genauso mit der Person: `?host=anna-sommer` oder `data-kalender-host="anna-sommer"`. Fertige Links für alle im Team stehen beim Meeting-Typ unter „Gastgeber“.

Für die englische Fassung einer Webseite gibt es `?lang=en` und `data-kalender-lang="en"` (oder `de`). Das geht vor allen Einstellungen, und auch die Mails kommen dann in dieser Sprache.

## REST-API und Webhooks

Eigene Programme können Meeting-Typen und freie Zeiten lesen, Termine buchen, verschieben, absagen und im Team übergeben, Anfragen beantworten und nicht erschienene Kunden vermerken. Schlüssel gibt es im Dashboard unter „Integrationen“, auf Wunsch auch solche, die nur lesen dürfen oder nach 30 Tagen, 90 Tagen oder einem Jahr ablaufen. Eine Woche vorher kommt eine Mail.

- **Zum Lesen:** Dort führt ein Link zur Anleitung mit allen Aufrufen, Feldern und fertigen Befehlen, die auch n8n über „Import cURL“ versteht.
- **Für Programme:** `/api/v1/openapi.json` beschreibt dasselbe als OpenAPI 3.1, zum Beispiel für Postman oder zum Erzeugen von Code.

Beides entsteht aus `src/lib/integrations/apiShapes.ts` und `src/lib/integrations/apiDocs.ts`. Die Tests vergleichen jede Antwort und jeden Webhook mit der Beschreibung und schlagen fehl, wenn eine Route oder ein Feld darin fehlt.

Bei Gruppenterminen hat jeder Kunde eine eigene Buchung, und jede Person in `attendees` belegt einen Platz. Welche zusammengehören, steht in `groupId`, bei Serien in `seriesId`. Eine Buchung ohne `followUpAllowed: true` bekommt keine Nachricht nach dem Termin, wenn der Meeting-Typ nach Zustimmung fragt.

Webhooks sind mit HMAC-SHA256 unterschrieben (`X-Kalender-Signature`), Code zum Prüfen steht in der Anleitung.

## Aufbau

| Pfad | Inhalt |
| --- | --- |
| `prisma/schema.prisma` | Datenmodell |
| `src/lib/availability.ts` | Verfügbarkeits-Engine (reine Funktionen) |
| `src/lib/slots.ts` | Lädt Arbeitszeiten und Belegt-Zeiten, berechnet Slots |
| `src/lib/bookable.ts` | Wählbare Längen, eigene Zeiten und fester Zeitraum eines Meeting-Typs |
| `src/lib/wish.ts` | Kunden suchen sich aus, bei wem der Termin ist |
| `src/lib/eventTypeForm.ts` | Prüft das Formular eines Meeting-Typs |
| `src/lib/busyCache.ts` | Belegt-Zeiten kurz zwischenspeichern (nur für die Anzeige, 30 Sekunden frisch, höchstens 3 Minuten alt) |
| `src/lib/jobs.ts` | Nacharbeiten: Mails, Webhooks, Aufräumen im Kalender, mit Wiederholung |
| `src/lib/loop.ts` | Minutentakt für Erinnerungen und Wiederholungen, tägliches Aufräumen (startet in `src/instrumentation.ts`) |
| `src/lib/bookingMails.ts`, `src/lib/mailLayout.ts` | Mails zu Buchungen und ihre Gestaltung |
| `src/lib/texts/` | Alles, was Kunden lesen, auf Deutsch (Sie und Du) und Englisch. Eine weitere Sprache kommt hier dazu. Texte für das Team stehen direkt im Code als Paar, `t("Deutsch", "English")` (siehe `team.ts`) |
| `src/lib/translation.ts`, `src/lib/translate.ts` | Texte des Gastgebers in der zweiten Sprache: anzeigen und mit der KI übersetzen |
| `src/lib/visitor.ts` | In welcher Sprache eine Buchungsseite mit dem Besucher spricht |
| `src/lib/background.ts` | Arbeit nach der Antwort an den Browser ausführen |
| `src/lib/formAction.ts` | Formular-Aktionen mit Erfolgs- und Fehlermeldung |
| `src/lib/calendar.ts` | Kalender-Schicht: führt alle Konten einer Person zusammen, Google und Outlook |
| `src/lib/calendarAccounts.ts`, `src/lib/calendarSettings.ts` | Welches Konto wofür zählt, Konten verbinden, auswählen und trennen |
| `src/lib/calendarSync.ts` | Übernimmt, was Gastgeber direkt im Kalender verschieben oder löschen, und bemerkt Absagen von Kunden |
| `src/lib/calendarHealth.ts`, `src/lib/calendarCheck.ts` | Merkt sich nicht mehr lesbare Kalender und schreibt der Person |
| `src/lib/holidays.ts` | Gesetzliche Feiertage |
| `src/lib/google.ts`, `src/lib/microsoft.ts` | Google Calendar API und Microsoft Graph |
| `src/lib/zoom.ts`, `src/lib/conference.ts` | Zoom-Meetings und woher der Link zur Videokonferenz kommt |
| `src/lib/secondTry.ts` | Fragt noch einmal, wenn ein Anbieter überlastet oder kurz gestört ist |
| `src/lib/booking.ts` | Buchen, Verschieben, Absagen |
| `src/lib/requests.ts` | Anfragen, die ein Gastgeber bestätigen muss |
| `src/lib/entry.ts` | Termine, die das Team selbst einträgt oder verschiebt |
| `src/lib/handover.ts` | Termine im Team übergeben |
| `src/lib/absence.ts`, `src/lib/absencePlan.ts` | Urlaub und Krankheit: Zeitraum sperren, Vertretungen vorschlagen, alle Termine auf einmal regeln |
| `src/lib/week.ts`, `src/lib/weekLayout.ts` | Wochenansicht: Termine laden und im Stundenplan anordnen |
| `src/lib/group.ts`, `src/lib/groupActions.ts`, `src/lib/seats.ts` | Gruppentermine: wer zusammengehört, freie Plätze, für alle absagen und verschieben |
| `src/lib/appointments.ts` | Termine für Listen, ein Gruppentermin steht nur einmal da |
| `src/lib/bookingEffects.ts` | Was aus einer Buchung folgt: Kalender, Videokonferenz, Mails, Webhooks |
| `src/lib/unfinished.ts` | Bringt Buchungen zu Ende, bei denen die App abgestürzt ist |
| `src/lib/bookOnce.ts` | Dieselbe Buchung darf mehrmals ankommen, es bleibt bei einem Termin |
| `src/lib/intake.ts` | Eigene Fragen: Arten, Prüfung der Antworten, gleich für Formular, Chat und REST-API |
| `src/lib/calendarLinks.ts` | Links und Datei für den Kalender des Kunden |
| `src/lib/bookingExport.ts`, `src/lib/csv.ts` | Buchungen als Tabelle |
| `src/lib/negotiation/` | KI-Verhandlung: Regeln, freie Zeiten für den Assistenten, Gespräch, Freigaben |
| `src/lib/customers.ts`, `src/lib/customerReport.ts` | Kundenverzeichnis und Auskunft über eine Person |
| `src/lib/phone.ts` | Telefonnummern in jeder Schreibweise wiedererkennen |
| `src/lib/customerData.ts`, `src/lib/closing.ts` | Kundendaten, Zugang und Organisation löschen |
| `src/lib/bookingFilter.ts` | Wer welche Buchungen sehen darf, Suche und Filter |
| `src/lib/integrations/` | Webhooks, API-Schlüssel, Beschreibung der REST-API |
| `src/lib/reminders.ts` | Erinnerungsmails und Nachrichten nach dem Termin |
| `src/lib/followUp.ts`, `src/lib/noShow.ts` | Nachricht nach dem Termin und wer nicht erschienen ist |
| `src/lib/security/` | Verschlüsselung, Mengenbegrenzung, Kopfzeilen, sichere Aufrufe nach außen |
| `src/lib/setupCheck.ts`, `pruefen.mjs` | Einrichtungsprüfung |
| `src/lib/activity.ts`, `src/lib/accessAlert.ts` | Protokoll, wer im Team was geändert hat, und Mails an Inhaber bei neuen Zugängen |
| `src/lib/operator.ts` | Wer den Server betreibt und was die Seite „Betrieb“ zeigt |
| `src/lib/environment.ts` | Hinweise zu fehlenden Einstellungen beim Start |
| `src/lib/signup.ts` | Wer eine eigene Organisation anlegen darf |
| `src/lib/domains.ts`, `src/proxy.ts` | Eigene Domains, Sicherheits-Kopfzeilen pro Aufruf |
| `src/lib/addresses.ts` | Frühere Adressen, die nach dem Umbenennen weiter gelten |
| `src/lib/stats.ts` | Auswertungen für die Statistik |
| `src/app/dashboard` | Verwaltung |
| `src/components/booking` | Buchungskarte: Kalender, Zeiten, Formular, Bestätigung |
| `src/components/entry` | Termin eintragen und verschieben im Dashboard |
| `src/components/ui` | Wiederverwendete Bausteine (Icons, Formulare, Menüs, Rückfrage-Dialog) |
| `src/app/globals.css` | Farben, Schrift und Grundformen für hell, dunkel und Buchungsseiten in Kundenfarben |
| `e2e` | Browser-Tests, in `e2e/support` die simulierten Dienste |
| `src/app/[org]`, `src/app/site`, `src/app/embed` | Öffentliche Buchungsseiten (normal, eigene Domain, eingebettet) |
| `src/app/api` | Interne API, `api/v1` (öffentliche API) |
| `public/embed.js` | Einbettungsskript |
| `Caddyfile` | Reverse Proxy mit HTTPS |

## Qualität

GitHub Actions prüft bei jedem Push und Pull Request: Typen, Lint, alle Tests gegen eine echte PostgreSQL, Next.js-Build, die Browser-Tests und das Docker-Image.

## Mögliche Erweiterungen

- Zahlungen vor der Buchung (z.B. Stripe)
- SMS-Erinnerungen
