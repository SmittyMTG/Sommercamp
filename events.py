"""Termine: wann, wo, wer. Eingeladene sehen einen Termin und sagen zu oder ab. Alle anderen
sehen nur, wer in dieser Zeit belegt ist, außer der Termin ist für alle freigegeben (shared).

Zeiten liegen als deutsche Ortszeit ohne Zeitzone in der Datenbank, so wie man sie
eingibt. Bei ganztägigen Terminen zählt nur das Datum, das Ende ist der letzte Tag.
"""
from datetime import datetime, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Session

import pictures
import push
from auth import current_user
from database import Base, User, get_db

BERLIN = ZoneInfo("Europe/Berlin")
DAYS = ("Mo", "Di", "Mi", "Do", "Fr", "Sa", "So")
# Wird nach jeder Änderung mit der Termin-ID aufgerufen
listeners = [pictures.wake]


class Event(Base):
    __tablename__ = "events"
    id = Column(Integer, primary_key=True)
    title = Column(String(80), nullable=False)
    place = Column(String(120), nullable=False, default="")
    start = Column(DateTime, nullable=False, index=True)
    end = Column(DateTime, nullable=False)
    all_day = Column(Boolean, nullable=False, default=False)
    creator_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    shared = Column(Boolean, nullable=False, default=False)
    reminded = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)


class EventPerson(Base):
    __tablename__ = "event_people"
    __table_args__ = (UniqueConstraint("event_id", "user_id"),)
    id = Column(Integer, primary_key=True)
    event_id = Column(Integer, ForeignKey("events.id"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    answer = Column(String(8), nullable=False, default="open")  # open | yes | no


class EventData(BaseModel):
    title: str
    place: str = ""
    start: datetime
    end: datetime | None = None
    all_day: bool = False
    user_ids: list[int] = []
    shared: bool | None = None  # ohne Angabe: neu nicht freigegeben, beim Ändern wie bisher


class Answer(BaseModel):
    answer: Literal["yes", "no"]


def now_berlin() -> datetime:
    return datetime.now(BERLIN).replace(tzinfo=None)


def _is_admin(user: User) -> bool:
    return (user.role or "").strip().lower() == "admin"


def is_over(e: Event) -> bool:
    return e.end + timedelta(days=1 if e.all_day else 0) <= now_berlin()


def when(e: Event) -> str:
    text = f"{DAYS[e.start.weekday()]}, {e.start.day}.{e.start.month}."
    return text if e.all_day else f"{text} um {e.start:%H:%M}"


def _summary(e: Event) -> str:
    return " · ".join(filter(None, (when(e), e.place)))


def _clean(data: EventData) -> dict:
    title, place = data.title.strip(), data.place.strip()
    if not title:
        raise HTTPException(400, "Bitte einen Titel eingeben")
    if len(title) > 80 or len(place) > 120:
        raise HTTPException(400, "Titel oder Ort ist zu lang")
    start = data.start
    end = data.end or (start if data.all_day else start + timedelta(hours=2))
    if start.tzinfo:
        start = start.astimezone(BERLIN).replace(tzinfo=None)
    if end.tzinfo:
        end = end.astimezone(BERLIN).replace(tzinfo=None)
    if data.all_day:
        start, end = (t.replace(hour=0, minute=0, second=0, microsecond=0) for t in (start, end))
    if end < start:
        raise HTTPException(400, "Das Ende liegt vor dem Beginn")
    return {"title": title, "place": place, "start": start, "end": end, "all_day": data.all_day}


def _changed(event_id: int) -> None:
    for listener in listeners:
        listener(event_id)


def _people(db: Session, event_id: int) -> dict[int, EventPerson]:
    return {p.user_id: p for p in db.query(EventPerson).filter(EventPerson.event_id == event_id)}


def _sees(event: Event, me: User, people) -> bool:
    """Auch Admins sehen Privates nicht. Wer den Termin erstellt hat, steht immer in people."""
    return event.shared or me.id in people


def busy(db: Session, me: User) -> list[dict]:
    """Wer wann keine Zeit hat, aus Terminen, die ich nicht sehe. Je Person eine Zeile, ohne Kennung
    und Inhalt: So verrät es nicht, wer sich mit wem trifft."""
    names = dict(db.query(User.id, User.username))
    people: dict[int, dict[int, str]] = {}
    for p in db.query(EventPerson):
        people.setdefault(p.event_id, {})[p.user_id] = p.answer
    rows = {
        (e.start.isoformat(timespec="minutes"), e.end.isoformat(timespec="minutes"), e.all_day, names[uid])
        for e in db.query(Event) if not _sees(e, me, people.get(e.id, {}))
        for uid, answer in people.get(e.id, {}).items() if answer == "yes" and uid in names
    }
    return [{"name": name, "start": start, "end": end, "all_day": all_day} for start, end, all_day, name in sorted(rows)]


def list_events(db: Session, me: User) -> list[dict]:
    """Nur was ich sehen darf, den Rest gibt es bei busy()."""
    names = dict(db.query(User.id, User.username))
    people: dict[int, list[EventPerson]] = {}
    for p in db.query(EventPerson).order_by(EventPerson.id):
        if p.user_id in names:
            people.setdefault(p.event_id, []).append(p)
    drawn = pictures.paths(db)
    return [
        {
            "id": e.id,
            "title": e.title,
            "place": e.place,
            "start": e.start.isoformat(timespec="minutes"),
            "end": e.end.isoformat(timespec="minutes"),
            "all_day": e.all_day,
            "creator": names.get(e.creator_id, "?"),
            "people": [{"id": p.user_id, "name": names[p.user_id], "answer": p.answer} for p in people.get(e.id, [])],
            "mine": next((p.answer for p in people.get(e.id, []) if p.user_id == me.id), None),
            "shared": e.shared,
            "can_edit": e.creator_id == me.id or _is_admin(me),
            "picture": pictures.path_for(e, drawn),
        }
        for e in db.query(Event).order_by(Event.start, Event.id) if _sees(e, me, {p.user_id for p in people.get(e.id, [])})
    ]


def next_event(db: Session, me: User) -> dict | None:
    """Der Termin, der auf Home groß steht. Dieselbe Auswahl wie renderHome in events.js."""
    now = f"{now_berlin():%Y-%m-%dT%H:%M}"
    return next((e for e in list_events(db, me) if e["mine"] in ("yes", "open")
                 and (e["end"][:10] + "T23:59" if e["all_day"] else e["end"]) >= now), None)


def create_event(db: Session, me: User, data: EventData) -> Event:
    event = Event(creator_id=me.id, shared=bool(data.shared), **_clean(data))
    db.add(event)
    db.flush()
    known = {i for (i,) in db.query(User.id)}
    for uid in {*data.user_ids, me.id} & known:
        db.add(EventPerson(event_id=event.id, user_id=uid, answer="yes" if uid == me.id else "open"))
    db.commit()
    push.notify(db, set(data.user_ids) - {me.id}, "event", event.title, f"{me.username} lädt dich ein: {_summary(event)}", "calendar", f"event-{event.id}")
    _changed(event.id)
    return event


def _visible(event_id: int, me: User, db: Session) -> Event:
    event = db.get(Event, event_id)
    # Dieselbe Antwort wie bei einem gelöschten: Dass es ihn gibt, geht niemanden etwas an
    if not event or not _sees(event, me, _people(db, event_id)):
        raise HTTPException(404, "Diesen Termin gibt es nicht mehr")
    return event


def _own(event_id: int, me: User, db: Session) -> Event:
    event = _visible(event_id, me, db)
    if event.creator_id != me.id and not _is_admin(me):
        raise HTTPException(403, "Das darf nur, wer den Termin erstellt hat")
    return event


def update_event(db: Session, me: User, event_id: int, data: EventData) -> Event:
    event = _own(event_id, me, db)
    values = _clean(data)
    moved = any(getattr(event, k) != values[k] for k in ("place", "start", "end", "all_day"))
    for key, value in values.items():
        setattr(event, key, value)
    if data.shared is not None:
        event.shared = data.shared
    if moved:
        event.reminded = False
    before = _people(db, event_id)
    wanted = {*data.user_ids, event.creator_id} & {i for (i,) in db.query(User.id)}
    for uid, person in before.items():
        if uid not in wanted:
            db.delete(person)
    new = wanted - set(before)
    db.add_all(EventPerson(event_id=event_id, user_id=uid) for uid in new)
    db.commit()
    tag = f"event-{event.id}"
    push.notify(db, new - {me.id}, "event", event.title, f"{me.username} lädt dich ein: {_summary(event)}", "calendar", tag)
    if moved:
        stay = {uid for uid, p in before.items() if uid in wanted and p.answer != "no"} - {me.id}
        push.notify(db, stay, "event", f"Geändert: {event.title}", _summary(event), "calendar", tag)
    _changed(event_id)
    return event


def delete_event(db: Session, me: User, event_id: int) -> None:
    event = _own(event_id, me, db)
    people = _people(db, event_id)
    title, text, upcoming = event.title, _summary(event), event.end >= now_berlin().replace(hour=0, minute=0)
    db.query(EventPerson).filter(EventPerson.event_id == event_id).delete()
    db.delete(event)
    db.commit()
    if upcoming:
        going = {uid for uid, p in people.items() if p.answer != "no"} - {me.id}
        push.notify(db, going, "event", f"Abgesagt: {title}", text, "calendar", f"event-{event_id}")
    _changed(event_id)


def answer_event(db: Session, me: User, event_id: int, answer: str) -> None:
    event = _visible(event_id, me, db)
    person = _people(db, event_id).get(me.id)
    if person is None:
        # Freigegeben, aber nicht eingeladen: darf sich trotzdem dazusetzen
        person = EventPerson(event_id=event_id, user_id=me.id)
        db.add(person)
    changed = person.answer != answer
    person.answer = answer
    db.commit()
    if changed and event.creator_id != me.id:
        text = f"{me.username} ist {'dabei' if answer == 'yes' else 'nicht dabei'}"
        push.notify(db, [event.creator_id], "event", event.title, text, "calendar", f"answer-{event_id}-{me.id}")
    _changed(event_id)


def remind(db: Session) -> None:
    """Am Vorabend ab 18 Uhr an alle, die nicht abgesagt haben."""
    now = now_berlin()
    for event in db.query(Event).filter(~Event.reminded, Event.start > now, Event.start < now + timedelta(days=2)).all():
        due = (event.start - timedelta(days=1)).replace(hour=18, minute=0)
        if now < due:
            continue
        event.reminded = True
        db.commit()
        if event.start.date() == now.date():
            continue  # Erst heute angelegt: die Einladung ist die Erinnerung
        going = [uid for uid, p in _people(db, event.id).items() if p.answer != "no"]
        text = " · ".join(filter(None, ("Ganztägig" if event.all_day else f"{event.start:%H:%M} Uhr", event.place)))
        push.notify(db, going, "reminder", f"Morgen: {event.title}", text, "calendar", f"event-{event.id}")


router = APIRouter(prefix="/api/events")


@router.get("")
def get_events(me: User = Depends(current_user), db: Session = Depends(get_db)):
    return list_events(db, me)


@router.get("/busy")
def get_busy(me: User = Depends(current_user), db: Session = Depends(get_db)):
    return busy(db, me)


@router.post("")
def post_event(data: EventData, me: User = Depends(current_user), db: Session = Depends(get_db)):
    return {"id": create_event(db, me, data).id}


@router.put("/{event_id}")
def put_event(event_id: int, data: EventData, me: User = Depends(current_user), db: Session = Depends(get_db)):
    update_event(db, me, event_id, data)
    return {"ok": True}


@router.put("/{event_id}/answer")
def put_answer(event_id: int, body: Answer, me: User = Depends(current_user), db: Session = Depends(get_db)):
    answer_event(db, me, event_id, body.answer)
    return {"ok": True}


@router.delete("/{event_id}")
def remove_event(event_id: int, me: User = Depends(current_user), db: Session = Depends(get_db)):
    delete_event(db, me, event_id)
    return {"ok": True}
