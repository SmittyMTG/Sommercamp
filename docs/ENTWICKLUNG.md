# Entwicklung

## Vorschau

`tools/dev.sh` startet auf http://127.0.0.1:8123 und lädt bei Änderungen am Python-Code neu.
`--neu` legt frische Testdaten an (`tools/seed.py`). Alles liegt in `.dev/`.

Meldungen aufs Handy und die Installation als App gehen nur über HTTPS, also erst live.

## Tests

| Befehl | Prüft |
|---|---|
| `tools/test.sh` | Anmeldung, Rechte, Geld, Termine, Umfragen, Meldungen, MCP-Server. Rund zehn Sekunden |
| `tools/test.sh --alles` | dazu Klickwege im Browser (Brave, Chromium oder Chrome) |
| `tools/iphone.sh` | JavaScript-Fehler und Bilder in Safaris Engine. Braucht Docker und eine laufende Vorschau |

Jeder Lauf bekommt eine leere Wegwerf-Datenbank. `login("Tom")` ergibt einen angemeldeten Client,
`sent` sammelt die Meldungen, statt sie zu verschicken. Einzelne Tests: `tools/test.sh -k geld`.

Safaris Engine unter Linux zeichnet ohne Grafikkarte keine Unschärfe, Glas sieht dort durchsichtig aus. Sie ersetzt kein echtes iPhone: Tempo, Push und Installation dort prüfen.

## Live stellen

`tools/deploy.sh` holt den Stand von GitHub, testet, pusht, sichert die Datenbank auf dem Server (die letzten 15 bleiben), holt den
Stand dort ab, startet den Dienst neu und prüft Log und Adresse. Es geht nur ein sauberer Stand auf `main`.

Die Adressen stehen in `.deploy.env` neben diesem Ordner und kommen nie ins Repo:

```bash
DEPLOY_HOST=root@proxmox   # SSH-Ziel des Proxmox-Servers
DEPLOY_CT=100              # Nummer des Containers
DEPLOY_DIR=/pfad/zur/app
DEPLOY_USER=deploy
APP_URL=https://...
```

Terminbilder brauchen `OLLAMA_URL` (Adresse eines Ollama-Servers) in der Umgebung des Dienstes. Es muss Bilder
lesen können, genommen wird das Modell,
das dort gerade geladen ist, denn andere nutzen die Grafikkarte mit.

Aufkleber für Quatsch-Termine malt `tools/bildmodell.py` auf demselben Server, Port 11435. Woanders: `BILD_URL` setzen.
Der Dienst heißt `bildmodell`, liegt in `/opt/bildmodell` und startet für jedes Bild `sd-cli` neu (rund 5 Sekunden,
3 GB Grafikspeicher). `tools/deploy.sh` aktualisiert ihn nicht: Nach Änderungen die Datei als `dienst.py` dorthin
kopieren und den Dienst neu starten. Nur die App darf den Port erreichen, das regelt die Firewall dort.

- `programm/`: [stable-diffusion.cpp](https://github.com/leejet/stable-diffusion.cpp) für Linux mit CUDA, braucht `libgomp1`
- `modelle/bild.gguf`: `leejet/FLUX.2-klein-4B-GGUF`, Q4_0
- `modelle/text.gguf`: `Qwen/Qwen3-4B-GGUF`, Q4_K_M
- `modelle/vae.safetensors`: `unsloth/FLUX.2-VAE`

## Störungen

| Anzeichen | Ursache und Abhilfe |
|---|---|
| Adresse nicht erreichbar, Dienst läuft | Der Internetanbieter hat die IPv6-Adresse gewechselt, Tailscale hängt. Im Container `systemctl restart tailscaled` |
| Keine Meldungen auf dem iPhone | Geht nur als App vom Home-Bildschirm. Symbol löschen, Seite öffnen, Teilen, Zum Home-Bildschirm, dort einschalten |
| Keine Meldungen in Brave | In den Datenschutz-Einstellungen „Google-Dienste für Push-Nachrichten“ einschalten |
| Nach dem Deploy sieht alles alt aus | App kurz offen lassen, sie lädt sich selbst neu |

Zurück auf einen alten Stand: `git revert <commit>`, dann `tools/deploy.sh`.
