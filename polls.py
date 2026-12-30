"""Umfragen: Wer fragt, legt fest, wie viele Antworten man ankreuzen darf. Alle sehen,
wer was gewählt hat."""
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Session

import push
from auth import current_user
from database import Base, User, get_db

MAX_OPTIONS = 12


class Poll(Base):
    __tablename__ = "polls"
    id = Column(Integer, primary_key=True)
    question = Column(String(140), nullable=False)
    creator_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    # Höchstzahl der Kreuze pro Person, 0 = beliebig viele
    max_choices = Column(Integer, nullable=False, default=1)
    closed = Column(Boolean, nullable=False, default=False)
    reminded = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)


class PollOption(Base):
    __tablename__ = "poll_options"
    id = Column(Integer, primary_key=True)
    poll_id = Column(Integer, ForeignKey("polls.id"), nullable=False, index=True)
    text = Column(String(80), nullable=False)


class PollVote(Base):
    __tablename__ = "poll_votes"
    __table_args__ = (UniqueConstraint("option_id", "user_id"),)
    id = Column(Integer, primary_key=True)
    poll_id = Column(Integer, ForeignKey("polls.id"), nullable=False, index=True)
    option_id = Column(Integer, ForeignKey("poll_options.id"), nullable=False)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)


class NewPoll(BaseModel):
    question: str = Field(max_length=140)
    options: list[str]
    max_choices: int = Field(1, ge=0)


class Vote(BaseModel):
    option_ids: list[int]


def _is_admin(user: User) -> bool:
    return (user.role or "").strip().lower() == "admin"


def list_polls(db: Session, me: User) -> list[dict]:
    """Offene zuerst, jeweils die neueste oben."""
    names = dict(db.query(User.id, User.username))
    options, votes = {}, {}
    for o in db.query(PollOption).order_by(PollOption.id):
        options.setdefault(o.poll_id, []).append(o)
    for v in db.query(PollVote).order_by(PollVote.id):
        if v.user_id in names:
            votes.setdefault(v.option_id, []).append(v.user_id)
    result = []
    for p in db.query(Poll).order_by(Poll.closed, Poll.id.desc()):
        rows = options.get(p.id, [])
        voted = {uid for o in rows for uid in votes.get(o.id, [])}
        result.append({
            "id": p.id,
            "question": p.question,
            "creator": names.get(p.creator_id, "?"),
            "max_choices": p.max_choices,
            "closed": p.closed,
            "created_at": p.created_at.isoformat() + "Z",
            "voters": len(voted),
            "missing": [names[i] for i in names if i not in voted],
            "voted": me.id in voted,
            "can_edit": p.creator_id == me.id or _is_admin(me),
            "options": [
                {
                    "id": o.id,
                    "text": o.text,
                    "voters": [names[i] for i in votes.get(o.id, [])],
                    "mine": me.id in votes.get(o.id, []),
                }
                for o in rows
            ],
        })
    return result


def create_poll(db: Session, me: User, new: NewPoll) -> Poll:
    question = new.question.strip()
    options = list(dict.fromkeys(t.strip() for t in new.options if t.strip()))
    if not question:
        raise HTTPException(400, "Bitte eine Frage eingeben")
    if not 2 <= len(options) <= MAX_OPTIONS:
        raise HTTPException(400, f"Bitte 2 bis {MAX_OPTIONS} verschiedene Antworten eingeben")
    if any(len(t) > 80 for t in options):
        raise HTTPException(400, "Eine Antwort darf höchstens 80 Zeichen haben")
    # So viele Kreuze wie Antworten heißt dasselbe wie "beliebig"
    limit = 0 if new.max_choices >= len(options) else new.max_choices
    poll = Poll(question=question, creator_id=me.id, max_choices=limit)
    db.add(poll)
    db.flush()
    for text in options:
        db.add(PollOption(poll_id=poll.id, text=text))
        db.flush()
    db.commit()
    others = [i for (i,) in db.query(User.id).filter(User.id != me.id)]
    push.notify(db, others, "poll", f"{me.username} fragt", question, "polls", f"poll-{poll.id}")
    return poll


def cast_vote(db: Session, me: User, poll_id: int, option_ids: list[int]) -> None:
    poll = db.get(Poll, poll_id)
    if not poll:
        raise HTTPException(404, "Diese Umfrage gibt es nicht mehr")
    if poll.closed:
        raise HTTPException(400, "Diese Umfrage ist beendet")
    chosen = set(option_ids)
    valid = {i for (i,) in db.query(PollOption.id).filter(PollOption.poll_id == poll_id)}
    if not chosen <= valid:
        raise HTTPException(400, "Diese Antwort gehört nicht zur Umfrage")
    if poll.max_choices and len(chosen) > poll.max_choices:
        raise HTTPException(400, f"Höchstens {poll.max_choices} ankreuzen")
    db.query(PollVote).filter(PollVote.poll_id == poll_id, PollVote.user_id == me.id).delete()
    db.add_all(PollVote(poll_id=poll_id, option_id=i, user_id=me.id) for i in chosen)
    db.commit()


def remind(db: Session) -> None:
    """Einmal nach einem Tag alle anstupsen, die noch nicht abgestimmt haben."""
    border = datetime.utcnow() - timedelta(days=1)
    for poll in db.query(Poll).filter(~Poll.closed, ~Poll.reminded, Poll.created_at < border).all():
        voted = {i for (i,) in db.query(PollVote.user_id).filter(PollVote.poll_id == poll.id)}
        missing = [i for (i,) in db.query(User.id) if i not in voted]
        poll.reminded = True
        db.commit()
        push.notify(db, missing, "reminder", "Deine Stimme fehlt noch", poll.question, "polls", f"poll-{poll.id}")


router = APIRouter(prefix="/api/polls")


def _own(poll_id: int, me: User, db: Session) -> Poll:
    poll = db.get(Poll, poll_id)
    if not poll:
        raise HTTPException(404, "Diese Umfrage gibt es nicht mehr")
    if poll.creator_id != me.id and not _is_admin(me):
        raise HTTPException(403, "Das darf nur, wer die Umfrage erstellt hat")
    return poll


@router.get("")
def get_polls(me: User = Depends(current_user), db: Session = Depends(get_db)):
    return list_polls(db, me)


@router.post("")
def post_poll(new: NewPoll, me: User = Depends(current_user), db: Session = Depends(get_db)):
    return {"id": create_poll(db, me, new).id}


@router.put("/{poll_id}/vote")
def put_vote(poll_id: int, vote: Vote, me: User = Depends(current_user), db: Session = Depends(get_db)):
    cast_vote(db, me, poll_id, vote.option_ids)
    return {"ok": True}


@router.put("/{poll_id}/closed")
def put_closed(poll_id: int, closed: bool, me: User = Depends(current_user), db: Session = Depends(get_db)):
    _own(poll_id, me, db).closed = closed
    db.commit()
    return {"ok": True}


@router.delete("/{poll_id}")
def delete_poll(poll_id: int, me: User = Depends(current_user), db: Session = Depends(get_db)):
    poll = _own(poll_id, me, db)
    db.query(PollVote).filter(PollVote.poll_id == poll_id).delete()
    db.query(PollOption).filter(PollOption.poll_id == poll_id).delete()
    db.delete(poll)
    db.commit()
    return {"ok": True}
