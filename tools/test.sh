#!/bin/bash
# tools/test.sh           schnelle Tests (Server, Rechte, Meldungen, MCP)
# tools/test.sh --alles   dazu die Oberfläche im echten Browser
set -e
source "$(dirname "$0")/env.sh"; cd "$ROOT"
ARGS=(-m "not browser"); [ "$1" = "--alles" ] && { ARGS=(); shift; }
# Niedrige Priorität, damit nebenbei nichts ruckelt
exec nice -n 19 "$PY" -m pytest -q tests "${ARGS[@]}" "$@"
