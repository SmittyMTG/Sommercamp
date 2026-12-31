"""Bilder zu kommenden Terminen. Entstehen im Hintergrund, bis dahin zeigt die App keins."""
import logging
import secrets
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from sqlalchemy import Column, ForeignKey, Integer, String, func
from sqlalchemy.orm import Session

import photos
from database import Base, SessionLocal, User

log = logging.getLogger("uvicorn.error")
FOLDER = Path(__file__).resolve().parent / "static" / "uploads" / "events"
MAX_TRIES = 3


class EventPicture(Base):
    __tablename__ = "event_pictures"
    event_id = Column(Integer, ForeignKey("events.id"), primary_key=True, autoincrement=False)
    source = Column(String, nullable=False)  # Titel und Ort, zu denen das Bild gehört
    file = Column(String, nullable=True)
    tries = Column(Integer, nullable=False, default=0)
    done = Column(Integer, nullable=False, default=0)  # 1 = fertig, auch ohne Bild


def _source(event) -> str:
    # Die Kennung vorn wechselt mit dem Verfahren, dann bekommen alle Termine ein neues Bild
    return f"film\n{event.title}\n{event.place}"


def paths(db: Session) -> dict[int, tuple[str, str]]:
    return {p.event_id: (p.source, f"/static/uploads/events/{p.file}") for p in db.query(EventPicture).filter(EventPicture.file.isnot(None))}


def path_for(event, known: dict[int, tuple[str, str]]) -> str | None:
    # Nach einer Änderung passt das alte Bild nicht mehr, bis das neue da ist
    source, path = known.get(event.id, (None, None))
    return path if source == _source(event) else None


def _remove(picture: EventPicture) -> None:
    if picture.file:
        (FOLDER / picture.file).unlink(missing_ok=True)
        picture.file = None


def refresh(db: Session) -> None:
    from events import Event, EventPerson, is_over  # erst hier: events.py braucht dieses Modul beim Laden

    invited = {i for (i,) in db.query(EventPerson.event_id).group_by(EventPerson.event_id).having(func.count() > 1)}
    # Gemeinsame zuerst: Am Tag gibt es nur wenige freie Suchen, viele private sollen sie nicht aufbrauchen
    upcoming = [e.id for e in sorted((e for e in db.query(Event) if not is_over(e)), key=lambda e: (not e.shared and e.id not in invited, e.start, e.id))]
    for picture in db.query(EventPicture).all():
        # Gelöschte und vergangene. Wird ein vergangener neu angesetzt, sucht er sich wieder eins.
        if picture.event_id not in upcoming:
            _remove(picture)
            db.delete(picture)
    db.commit()

    later = None
    names = [n for (n,) in db.query(User.username)]
    for event_id in upcoming:
        event = db.get(Event, event_id)
        if not event:
            continue
        source = _source(event)
        picture = db.get(EventPicture, event_id)
        # Fertig ohne Bild zählt erst nach allen Versuchen: Früher gab es bei heiklen Themen gleich keins
        if picture and picture.source == source and picture.done and (picture.file or picture.tries >= MAX_TRIES):
            continue
        title, place, year = event.title, event.place, event.start.year
        tries = picture.tries if picture and picture.source == source else 0
        # Vor dem langen Warten freigeben, sonst blockiert SQLite die anderen
        db.commit()
        try:
            photo, done = photos.find(title, place, names, year), True
        except photos.Later as err:  # die anderen trotzdem versorgen, Filme brauchen die Fotosuche nicht
            later = err
            continue
        except photos.Unusable as err:
            log.warning("Bild zu Termin %s: %s", event_id, err)
            photo, done = None, tries + 1 >= MAX_TRIES
        db.expire_all()
        if not db.get(Event, event_id):
            continue  # inzwischen gelöscht
        picture = db.get(EventPicture, event_id)
        if not picture:
            picture = EventPicture(event_id=event_id)
            db.add(picture)
        _remove(picture)
        picture.source, picture.tries, picture.done = source, tries + 1, int(done)
        if photo:
            FOLDER.mkdir(parents=True, exist_ok=True)
            # Zufälliger Name: nicht zu erraten, und der Browser zeigt nie ein altes Bild
            picture.file = f"{secrets.token_urlsafe(12)}.jpg"
            (FOLDER / picture.file).write_bytes(photo)
        db.commit()
    if later:
        raise later


# Nur einer sucht, und es wartet höchstens ein weiterer Durchlauf
_pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="pictures")
_waiting = threading.Event()


def _run() -> None:
    _waiting.clear()
    try:
        with SessionLocal() as db:
            refresh(db)
    except OSError as err:  # Modell oder Suche nicht erreichbar, der nächste Durchlauf versucht es wieder
        log.warning("Bilder: gerade nicht möglich (%s: %s)", type(err).__name__, err)
    except Exception:
        log.exception("Bilder fehlgeschlagen")


def wake(_=None) -> None:
    """Nach jeder Änderung an Terminen und alle fünf Minuten (siehe reminders.py)."""
    if photos.URL and not _waiting.is_set():
        _waiting.set()
        _pool.submit(_run)
