"""Läuft im Hintergrund mit und verschickt fällige Erinnerungen."""
import logging
import threading

import events
import pictures
import polls
from database import SessionLocal

log = logging.getLogger("uvicorn.error")
JOBS = [events.remind, polls.remind, pictures.wake]
EVERY_SECONDS = 300


def _loop(stop: threading.Event) -> None:
    while not stop.wait(EVERY_SECONDS):
        for job in JOBS:
            try:
                with SessionLocal() as db:
                    job(db)
            except Exception:
                log.exception("Erinnerung fehlgeschlagen")


def start() -> threading.Event:
    stop = threading.Event()
    threading.Thread(target=_loop, args=(stop,), daemon=True, name="reminders").start()
    return stop
