# Sommercamp

Web-App einer Freundesgruppe: Termine, Umfragen und gemeinsame Ausgaben, dazu Meldungen aufs Handy
und ein Zugang für KI-Tools wie Claude oder ChatGPT.

## Loslegen

```bash
tools/dev.sh --neu     # Vorschau auf http://127.0.0.1:8123 mit frischen Testdaten
tools/test.sh          # schnelle Tests
tools/test.sh --alles  # dazu die Oberfläche im echten Browser
tools/deploy.sh        # testet, pusht und stellt den letzten Commit live
```

Anmelden in der Vorschau: `Smitty` (Admin), `Henning`, `Mara`, `Lena` oder `Tom`, Passwort `test`.
Die Python-Umgebung entsteht beim ersten Aufruf von selbst. Die Vorschau hat eine eigene Datenbank in
`.dev/`, echte Daten sind nie betroffen.

## Doku

| Datei | Inhalt |
|---|---|
| [docs/AUFBAU.md](docs/AUFBAU.md) | Welche Datei was macht, wie alles zusammenhängt |
| [docs/ENTWICKLUNG.md](docs/ENTWICKLUNG.md) | Vorschau, Tests, Live-Stellen, Störungen |
| [docs/DESIGN.md](docs/DESIGN.md) | Aussehen, Bausteine, was schon verworfen wurde |
| [docs/KI-VERBINDEN.md](docs/KI-VERBINDEN.md) | Claude, ChatGPT, Codex und andere anschließen und testen |
| [docs/OFFEN.md](docs/OFFEN.md) | Was als Nächstes ansteht |
| [CLAUDE.md](CLAUDE.md) | Regeln für Claude Code in diesem Projekt |
