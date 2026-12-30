"""Läuft im Hintergrund mit und verschickt fällige Erinnerungen."""
import logging
import threading

import events
import pictures
import polls
import tasks
from database import SessionLocal

log = logging.getLogger("uvicorn.error")
# Aufgaben haben eine genaue Uhrzeit, deshalb jede Minute. Dem Rest genügen fünf.
JOBS = [(1, tasks.remind), (5, events.remind), (5, polls.remind), (5, pictures.wake)]
EVERY_SECONDS = 60


def _loop(stop: threading.Event) -> None:
    minute = 0
    while not stop.wait(EVERY_SECONDS):
        minute += 1
        for every, job in JOBS:
            if minute % every:
                continue
            try:
                with SessionLocal() as db:
                    job(db)
            except Exception:
                log.exception("Erinnerung fehlgeschlagen")


def start() -> threading.Event:
    stop = threading.Event()
    threading.Thread(target=_loop, args=(stop,), daemon=True, name="reminders").start()
    return stop
