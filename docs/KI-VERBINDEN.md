# KI-Tools verbinden

Die App ist ein MCP-Server: `<Adresse der App>/mcp`, Streamable HTTP. Jede Person verbindet ihr Tool mit
dem eigenen App-Konto und kann damit genau das, was sie in der App auch darf. In der App steht alles unter
**Mehr, KI verbinden**.

## Was womit geht

Stand 30.12.2026, laut Hilfeseiten der Anbieter.

| Tool | Geht? | So |
|---|---|---|
| Claude, Browser und Handy | ja, auch kostenlos | claude.ai, Einstellungen, Connectors, eigenen Connector hinzufügen. Danach auch in der Handy-App |
| Claude Code | ja | `claude mcp add --transport http sommercamp <Adresse>`, dann in Claude Code `/mcp` und anmelden |
| Codex (Programm, Terminal, Editor) | ja, für ChatGPT Plus und höher | Settings, MCP servers, Add server, Streamable HTTP. Oder siehe unten |
| ChatGPT Business, Enterprise, Edu | ja, nur im Browser | chatgpt.com/plugins, Plus, „Add custom MCP server“, OAuth. Im Chat mit `@` auswählen |
| ChatGPT Free, Go, Plus, Pro | unklar | OpenAI nennt für den vollen Umfang nur Business, Enterprise und Edu. Ausprobieren: Ist „Add custom MCP server“ da, geht es |
| ChatGPT-App am Handy | nicht einrichtbar | OpenAI: „web only“. Ob ein im Browser angelegter Server am Handy nutzbar ist, steht nirgends |
| Cursor, VS Code, eigene Skripte | ja, mit Schlüssel | Kopfzeile `Authorization: Bearer sc_...` |

Codex im Terminal:

```bash
codex mcp add sommercamp --url <Adresse>
codex mcp login sommercamp
```

## Richtig testen

Lesen ist harmlos. Beim Schreiben bekommen alle Eingeladenen eine Meldung, deshalb zuerst nur mit dir selbst.

1. **Verbinden** und mit dem App-Konto anmelden. Unter Mehr, KI verbinden steht das Tool jetzt in der Liste.
2. **Lesen:** „Was steht bei mir in der Sommercamp-App an, und wem schulde ich was?“ Mit der App vergleichen.
3. **Schreiben, nur für dich:** „Trag in Sommercamp morgen 18 Uhr ‚Test‘ ein, eingeladen bin nur ich.“ Der
   Termin steht sofort im Kalender, niemand sonst bekommt etwas.
4. **Aufräumen:** „Lösch den Termin wieder.“
5. **Trennen** unter Mehr, KI verbinden. Dieselbe Frage muss jetzt scheitern.

Erst danach etwas mit allen, zum Beispiel „Frag alle, wie viel sie fürs Essen ausgeben wollen“.

Geht etwas nicht, zeigt der MCP Inspector jeden Schritt der Anmeldung (braucht Node):

```bash
npx @modelcontextprotocol/inspector@latest
```

Automatisch prüft `tests/test_assistant.py` die Anmeldung mit den Adressen von Claude, ChatGPT und Codex
sowie alle Werkzeuge. Von Hand geprüft gegen die Vorschau: Codex 0.180.0 mit Anmeldung, Claude Code 2.1.358
mit Schlüssel, die offizielle MCP-Bibliothek in beiden Fassungen.

## Mit dem eigenen Kalender abgleichen

Das ist der einzige Weg, die App selbst bindet keine Kalender an. Das KI-Tool braucht beide Verbindungen:
Sommercamp und den eigenen Kalender. In Claude gibt es dafür den fertigen Connector „Google Calendar“, auch kostenlos
und mit Schreibrecht (Stand 31.12.2026). Abgeglichen wird, wenn man darum bittet:

- „Übertrag meine Termine aus Sommercamp in meinen Google-Kalender. Was schon drinsteht, nicht doppelt anlegen,
  Verschobenes anpassen.“
- „Schau in meinen Kalender, ob ich bei den offenen Sommercamp-Terminen Zeit habe, und schlag mir Zu- und Absagen vor.“

- „Trag meine Google-Termine der nächsten vier Wochen privat in Sommercamp ein.“ Die anderen sehen dann nur, dass
  man belegt ist, nicht womit. Erst wer eingeladen wird, sieht den Termin.
- „Wann haben im Juli alle Zeit?“

## Werkzeuge

| Bereich | Werkzeuge |
|---|---|
| Lesen | `get_overview`, `list_events`, `list_busy`, `list_tasks`, `list_task_lists`, `list_polls`, `list_expenses`, `get_history` |
| Termine | `create_event`, `update_event`, `delete_event`, `answer_event` |
| Aufgaben | `create_task`, `update_task`, `complete_task`, `take_task`, `delete_task`, `create_task_list`, `update_task_list`, `delete_task_list` |
| Umfragen | `create_poll`, `import_poll` (aus WhatsApp), `vote`, `close_poll`, `delete_poll` |
| Geld | `add_expense`, `update_expense`, `delete_expense`, `record_payment`, `delete_payment` |
| Eigenes Konto | `set_color`, `set_iban`, `set_notifications` |
| Nur Admins | `rename_person` |

Bewusst nicht dabei: Passwort ändern und Personen anlegen (das Passwort ginge an den KI-Anbieter), Profilbild
hochladen und die IBANs der anderen.

Eine neue Aufgabe ohne `people` ist privat, mit `people` sehen sie nur diese Leute und man selbst. Nur mit `private: false` ohne `people` sehen sie alle und wer will, übernimmt sie. Mit `list`
liegt sie in einer Aufgabenliste, auch dort ist ohne `people` nur man selbst eingetragen.

Personen stehen mit Namen da, auch „alle“ und „ich“ gehen. Neues Werkzeug: Funktion in `assistant.py`,
Eintrag in `TOOLS` mit `read=True` bei reinem Lesen. Ohne diese Angabe fragt ChatGPT jedes Mal nach.
`admin=True` blendet es für alle anderen aus, das Recht prüft trotzdem die Funktion selbst.

## Technik und Sicherheit

- OAuth 2.1 mit PKCE, Tools melden sich selbst an (Dynamic Client Registration). Zugänge gelten eine
  Stunde und erneuern sich, nach 90 Tagen ohne Nutzung ist Schluss.
- Zugänge gehen nur an claude.ai, claude.com, chatgpt.com und Programme auf dem eigenen Rechner. Ein neuer
  Webdienst muss in `APPS` in `assistant.py`. Diese Liste nie für beliebige Adressen öffnen, sonst kann
  jemand mit einem echten Anmelde-Link fremde Konten übernehmen.
- Schlüssel laufen nicht ab und enden erst mit „Trennen“. Gespeichert wird nur der Hash. ChatGPT im Browser
  nimmt keine Schlüssel, nur die Anmeldung.
- Taucht ein längst erneuerter Zugang wieder auf, wird die ganze Verbindung gesperrt.
- Der Server spricht die MCP-Fassung 2026-07-28 und ältere mit `initialize`.
