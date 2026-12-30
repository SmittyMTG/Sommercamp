# Offen

## Google-Kalender verbinden

Entschieden: Jede Person verbindet ihr Google-Konto, Termine gehen in beide Richtungen, Privates erscheint
höchstens als „belegt“.

Geplant: ein eigener Kalender „Sommercamp“ in jedem Konto (`calendar.app.created`) und die belegten Zeiten
(`calendar.freebusy`), neues Modul `gcal.py` am Haken `events.listeners`.

Fehlt: ein OAuth-Client in der Google Cloud Console.

1. Projekt anlegen, „Google Calendar API“ aktivieren.
2. Google Auth Platform: Name Sommercamp, Zielgruppe „Extern“.
3. Branding: autorisierte Domain ist die Adresse ohne `webapp.`.
4. Audience: „Publish app“, sonst laufen Zugänge nach sieben Tagen ab.
5. Clients: „Web application“, Weiterleitung `<Adresse der App>/api/google/callback`.
6. JSON herunterladen, nie ins Repo. Auf dem Server liegt es als `secrets.json`.

Unter 100 Leuten braucht es keine Prüfung durch Google, dafür erscheint eine Warnung, die man wegklickt.

## Noch nicht auf echten Geräten geprüft

- Claude am Handy mit der Live-App
- ChatGPT, je nach Abo
- Meldungen auf einem echten iPhone nach der Neuinstallation

## Ideen aus der Feinschliff-Prüfung (noch nicht entschieden)

- Eine versehentlich gemeldete Überweisung zurücknehmen. Bisher geht das nicht.
- Passwort vergessen: Admin vergibt ein neues. Bisher geht das nur in der Datenbank.
- Meldung, wenn jemand eine Ausgabe ändert oder löscht, an der man beteiligt ist.
