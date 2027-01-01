# Aufbau

Ein einzelner FastAPI-Prozess liefert Seiten und Daten, SQLite speichert alles in `users.db` im
Arbeitsverzeichnis. Es gibt keinen Build-Schritt: Was in `static/` liegt, geht so an den Browser.

## Backend

| Datei | Aufgabe |
|---|---|
| `main.py` | App, Seiten, Nutzer, Profilbilder, Ausgaben und Schulden |
| `database.py` | Tabellen für Nutzer, Sitzungen, Ausgaben, Protokoll. Ergänzt fehlende Spalten beim Start |
| `auth.py` | Anmeldung und Sitzungen per Cookie, `current_user` und Admin-Prüfung |
| `events.py` | Termine, Zu- und Absagen, Erinnerung am Vorabend ab 18 Uhr |
| `pictures.py`, `photos.py` | Fotos zu kommenden Terminen, gesucht mit dem eigenen Sprachmodell |
| `tasks.py` | Aufgaben und wer sie sieht, Listen, Zuweisen, Deadline, Reminder |
| `polls.py` | Umfragen, Stimmen, Erinnerung nach einem Tag |
| `push.py` | Meldungen aufs Handy (Web Push), Geräte und Schalter je Art |
| `reminders.py` | Hintergrund-Schleife, ruft die Erinnerungen auf: Aufgaben jede Minute, alles andere alle fünf |
| `assistant.py` | MCP-Server `/mcp` samt Anmeldung (OAuth), siehe [KI-VERBINDEN.md](KI-VERBINDEN.md) |

Muster: Ein Modul hat Tabellen, einfache Funktionen (`create_event(db, me, data)`) und dünne Routen
darüber. Die Funktionen prüfen Rechte und Eingaben selbst, deshalb können App und MCP-Server sie
gleich benutzen. Fehler sind `HTTPException` mit deutschem Text, beim Browser kommen sie als `{"error": ...}` an.

### Wichtig zu wissen

- **Meldungen:** `push.notify(db, user_ids, art, titel, text, ansicht, tag)` ist der einzige Einstieg.
  Arten: `money`, `event`, `task`, `poll`, `reminder`. Wer etwas selbst auslöst, bekommt keine Meldung.
  Installieren und Meldungen einschalten bietet die App nur am Handy an (`isMobile` in `app.js`).
- **Terminbilder:** `pictures.wake` läuft nach jeder Änderung an Terminen und alle fünf Minuten und versorgt alle
  kommenden Termine ohne Bild. Der Titel entscheidet, der Ort hilft nur, wenn er unklar ist. Bei einem Film sucht
  `photos.py` ihn bei Cinemeta und nimmt sein Querformat-Bild, das Modell wählt Film und Ausschnitt. Sonst sucht es
  gemeinfreie Fotos bei Openverse. Ohne Anmeldung sind dort zehn Suchen am Tag frei, der Rest wird
  nachgeholt, gemeinsame Termine zuerst. Treffer merkt sich die App einen Tag, Filme warten nicht auf die Fotosuche. Ist ein Termin um, wird sein Bild gelöscht. Heikle Themen
  bekommen auch ein Bild, so ist es gewollt, nur Anstößiges sortieren Suche und Modell aus. Fehler und
  Ausfälle ergeben gar kein Bild. Offensichtlicher Quatsch („Tesla sprengen“) bekommt eine Collage: ein echtes Foto
  vom Ding, hell und bunt, und darauf, absichtlich schlecht geklebt, Aufkleber vom eigenen Bildmodell (`tools/bildmodell.py`,
  läuft neben Ollama). Ist es nicht erreichbar, wartet nur dieser Termin. Das Bild steht schon in der ausgelieferten Seite
  (`events.next_event`), damit beim Laden nichts umspringt. Ohne `OLLAMA_URL` ist alles aus.
- **Aufgaben:** Jede ist privat, bis man Leute antippt. Dann sehen sie genau diese und wer sie angelegt hat, auch Admins sonst
  nicht. Ohne jede Auswahl heißt sie „wer will“ (`open_to_all`): Alle sehen sie, auch nachdem sie jemand übernommen hat.
  Geben alle Eingetragenen eine zugewiesene ab, sieht sie nur noch, wer sie angelegt hat. Abhaken darf, wer sie sieht,
  ändern nur wer sie angelegt hat und Admins, die sie sehen. Fälliges steht auch im Kalender. Der Reminder (`remind_at`) geht an alle Zugewiesenen, sonst an die Person, die sie angelegt
  hat, und ist nach dem Verschicken leer.
- **Listen für Aufgaben:** Wie bei Terminen privat, bis man Leute dazuholt. Eine Aufgabe in einer Liste sehen genau
  deren Leute, `private` gilt dort nicht, und zuweisen geht nur an sie. Eingetragen ist auch dort anfangs nur man selbst. Ändern darf sie auch, wem die Liste gehört,
  verschieben nur, wer die Aufgabe angelegt hat. Aus der Liste heraus wird sie wieder privat. Löschen nimmt die Aufgaben mit.
- **Zurück:** Jede Ansicht ist ein Eintrag im Verlauf (`rememberScreen` in `app.js`). Zurück führt zur vorigen Ansicht
  an dieselbe Stelle, bei offenem Fenster schließt es erst das Fenster.
- **Alte Umfragen:** `polls.import_poll` trägt eine Umfrage aus WhatsApp samt Datum und Stimmen nach, ohne Meldung und
  Erinnerung. Sie bleibt offen und sieht aus wie jede andere, nur mit dem alten Datum im Verzeichnis.
- **IBAN:** Freiwillig im Profil, mit Kontoinhaber. Alle Angemeldeten sehen sie unter Offen, ändern kann jeder nur
  die eigene. Der Server prüft die Prüfziffer. KI-Tools können die eigene eintragen, bekommen aber nie eine zu sehen.
- **Fehler in Fenstern:** Wirft `onSubmit` in `openModal()` einen Fehler, steht er unten im Fenster. Doppelte Tipps
  werden abgefangen.
- **Anmeldung:** Zehn falsche Passwörter sperren einen Namen für zehn Minuten. Ein neues Passwort meldet alle
  anderen Geräte und KI-Tools ab.
- **Zeiten:** Protokoll-Zeiten sind UTC und gehen mit `Z` an den Browser. Termine liegen als deutsche Ortszeit ohne Zeitzone in der Datenbank. Bei ganztägigen
  Terminen ist das Ende der letzte Tag.
- **Überweisungen:** Zurücknehmen kann nur, wer sie gemeldet hat, auch kein Admin. Den Mülleimer sehen alle, bei
  Ausgaben genauso. Fremden sagt er, wem man Bescheid geben muss. Geänderte und gelöschte Ausgaben melden sich bei
  allen Beteiligten.
- **Schulden:** `_compute_settlements` verrechnet Ketten. Schuldet Tom Mara und Mara Lena gleich viel,
  zahlt Tom direkt an Lena.
- **Sichtbarkeit von Terminen:** Privat, bis man Leute antippt oder „Für alle sichtbar“ einschaltet. Alle anderen
  bekommen von `events.busy` nur Name und Zeit, und nur von denen, die zugesagt haben. Auch Admins sehen nicht mehr.
- **Haken für Termine:** Funktionen in `events.listeners` bekommen nach jeder Änderung die ID des Termins, bisher nur
  die Bildersuche. Fremde Kalender bindet die App nicht an, das übernehmen KI-Tools.
- **`APP_URL`:** Umgebungsvariable mit der eigenen Adresse, gebraucht für Push und OAuth.

## Oberfläche

`templates/index.html` enthält alle Ansichten als `<section class="screen">`. `data-goto="name"` öffnet
`screen-name`, bei jedem Wechsel kommt das Ereignis `screenchange`.

| Datei | Aufgabe |
|---|---|
| `static/app.js` | Grundgerüst: `api()`, Ansichten, Ausgaben, Profil, Nutzer, Dialoge |
| `static/events.js` | Kalender, belegte Zeiten und Termin auf Home |
| `static/polls.js` | Umfragen |
| `static/notify.js`, `static/sw.js` | Schalter für Meldungen, Service Worker |
| `static/assistant.js` | Seite „KI verbinden“ |
| `static/todo.js` | „Zu erledigen“ auf Home: andere Dateien melden Aufgaben mit `todos.set(gruppe, [...])` |
| `static/explain.js` | Beispiel-Animation unter „Wie kommt das zustande?“ |
| `static/flow.js` | Diagramm „Wer zahlt wem“ (Canvas) |
| `static/glass.js`, `static/edges.js` | Glas-Linse in Leisten, Lichtbrechung an Rändern |

Offene Apps fragen `/api/version` ab und laden sich nach einem Deploy selbst neu.
