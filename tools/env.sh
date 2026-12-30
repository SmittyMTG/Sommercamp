[ -n "$BASH_VERSION" ] || { echo "Bitte mit bash laden"; return 1; }
# Wird von den anderen Skripten geladen: Projektordner und Python-Umgebung
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PY="$ROOT/.venv/bin/python"
if [ ! -x "$PY" ] || [ "$ROOT/requirements-dev.txt" -nt "$ROOT/.venv/fertig" ] || [ "$ROOT/requirements.txt" -nt "$ROOT/.venv/fertig" ]; then
  echo "Richte die Python-Umgebung ein ..."
  python3 -m venv "$ROOT/.venv"
  "$PY" -m pip install -q --disable-pip-version-check -r "$ROOT/requirements-dev.txt"
  touch "$ROOT/.venv/fertig"
fi
