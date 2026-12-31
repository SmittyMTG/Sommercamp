"""Kleiner Dienst, der für Terminbilder einen Aufkleber malt. Läuft neben Ollama auf dem Server
mit der Grafikkarte, nicht in der App. Einrichtung: docs/ENTWICKLUNG.md.

Das Modell wird für jedes Bild neu geladen und danach beendet: So bleibt der Grafikspeicher für
das Sprachmodell frei, das andere mitbenutzen.
"""
import json
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HOME = Path("/opt/bildmodell")
COMMAND = [
    HOME / "programm/sd-cli", "--diffusion-model", HOME / "modelle/bild.gguf", "--llm", HOME / "modelle/text.gguf",
    "--vae", HOME / "modelle/vae.safetensors", "--offload-to-cpu", "--attn-type", "off,diffusion=flash", "--vae-tiling",
    "--cfg-scale", "1", "--steps", "4", "-W", "768", "-H", "512", "--seed", "-1",
]
_one = threading.Lock()  # zwei zugleich passen nicht auf die Karte


class Painter(BaseHTTPRequestHandler):
    timeout = 30

    def do_POST(self):
        try:
            size = int(self.headers.get("Content-Length", 0))
            prompt = json.loads(self.rfile.read(size))["prompt"] if 0 < size < 5000 else None
        except (ValueError, KeyError, TypeError):
            prompt = None
        if not isinstance(prompt, str) or not prompt.strip():
            return self.send_error(400)
        with _one, tempfile.TemporaryDirectory() as folder:
            out = Path(folder) / "bild.png"
            try:
                subprocess.run([*COMMAND, "-p", prompt, "-o", out], check=True, timeout=120, stdout=subprocess.DEVNULL)
                picture = out.read_bytes()
            except (OSError, subprocess.SubprocessError) as err:
                print("Malen fehlgeschlagen:", err, file=sys.stderr)
                return self.send_error(500)
        self.send_response(200)
        self.send_header("Content-Type", "image/png")
        self.send_header("Content-Length", str(len(picture)))
        self.end_headers()
        self.wfile.write(picture)


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", 11435), Painter).serve_forever()
