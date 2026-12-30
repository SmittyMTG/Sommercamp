# Sommercamp

Web-App einer Freundesgruppe (Termine, Umfragen, Ausgaben, Meldungen, MCP-Server).
FastAPI, Jinja, SQLite, einfaches CSS und JavaScript ohne Build-Schritt.

## Vor dem Ändern lesen

- Backend oder Datenbank: `docs/AUFBAU.md`
- Oberfläche: `docs/DESIGN.md`
- MCP-Server und Anmeldung für KI-Tools: `docs/KI-VERBINDEN.md`
- Nächste Schritte und offene Entscheidungen: `docs/OFFEN.md`

## Befehle

- `tools/dev.sh --neu`: Vorschau mit Testdaten auf Port 8123
- `tools/test.sh`, vor größeren Änderungen `tools/test.sh --alles`
- `tools/deploy.sh`: testen, pushen, live stellen
- `tools/iphone.sh`: Safaris Engine mit iPhone-Maßen, bei Änderungen am Aussehen

## Arbeitsweise

- Es gibt nur den Branch `main`, keine Pull Requests.
- **Kleinteilig live stellen:** nach jedem fertigen Schritt committen (deutsche Nachricht) und
  `tools/deploy.sh`, ohne nachzufragen. Die Gruppe testet direkt am Handy.
- Neue Funktionen: erst Möglichkeiten mit Vor- und Nachteilen zeigen, nach der Entscheidung bauen.
- Jede neue Funktion der App bekommt gleich ihr MCP-Werkzeug in `assistant.py`, samt `docs/KI-VERBINDEN.md`.
- Zu jeder Funktion mit eigenen Regeln oder Rechten gehört ein Test in `tests/`.
- Ändert sich der Aufbau, das Aussehen oder ein Ablauf, die passende Datei in `docs/` gleich mitändern.

## Nicht verhandelbar

- **Das Repo ist öffentlich.** Nie hinein: Passwörter, Schlüssel, interne Server-Adressen, echte Daten,
  Nachnamen, Handynummern. Dafür gibt es `CLAUDE.local.md` und `.deploy.env` (beide ignoriert).
- Die Live-Datenbank wird nie überschrieben. Neue Spalten nur über `_ensure_column` in `database.py`.
- `vapid_private.pem` auf dem Server nie ersetzen, sonst verlieren alle ihre Meldungen.
- Rechte prüft immer der Server. Der MCP-Server nutzt dieselben Funktionen wie die App, nie eigene Wege.
- Nicht zum Testen auf der Live-App Termine oder Umfragen anlegen: Alle bekommen eine Meldung.

## Stil

- Umlaute immer ausschreiben (ä, ö, ü, ß), auch im Code-Kommentar.
- Texte in der App kurz und auf Deutsch, keine Erklärtexte.
- Kommentare erklären das Warum, nicht das Was.
