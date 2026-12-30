#!/bin/bash
# Prüft die laufende Vorschau (tools/dev.sh) in Safaris Engine mit iPhone-Maßen, Bilder in .dev/iphone/.
# Braucht Docker, das Abbild ist rund 3,6 GB groß. Ersetzt kein echtes iPhone (Push, Installation).
set -e
source "$(dirname "$0")/env.sh"
OUT="$ROOT/.dev/iphone"; mkdir -p "$OUT/home"
docker run --rm --network host --cpus 4 --user "$(id -u):$(id -g)" -e HOME=/out/home -e URL="http://127.0.0.1:${PORT:-8123}" \
  -v "$OUT:/out" -v "$ROOT/tools/iphone.py:/iphone.py:ro" mcr.microsoft.com/playwright/python:v1.66.1-noble bash -c \
  "python -c 'import playwright' 2>/dev/null || pip install -q --user --break-system-packages playwright==1.66.1 2>/dev/null; timeout 60 python /iphone.py"
