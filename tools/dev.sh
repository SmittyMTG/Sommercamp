#!/bin/bash
# Vorschau auf http://127.0.0.1:8123 mit eigener Test-Datenbank in .dev/
#   tools/dev.sh          starten, lädt bei Änderungen neu
#   tools/dev.sh --neu    vorher frische Testdaten anlegen
# Anmelden: Smitty (Admin), Henning, Mara, Lena, Tom, Passwort immer "test"
set -e
source "$(dirname "$0")/env.sh"
mkdir -p "$ROOT/.dev"; cd "$ROOT/.dev"
[ "$1" = "--neu" ] && rm -f users.db
export APP_URL="${APP_URL:-http://127.0.0.1:8123}"
[ -f users.db ] || "$PY" "$ROOT/tools/seed.py"
exec "$PY" -m uvicorn main:app --app-dir "$ROOT" --reload --reload-dir "$ROOT" --host 127.0.0.1 --port "${PORT:-8123}"
