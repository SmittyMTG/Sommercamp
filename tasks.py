"""Aufgaben sieht nur, wer sie angelegt hat, und wer darin eingetragen ist, auch Admins sonst nicht.
Ausnahme sind die für „wer will“ (open_to_all): Die sehen alle, und jeder darf sie übernehmen.

Eine Aufgabe kann in einer Liste liegen. Dann sehen sie genau die Leute dieser Liste, anfangs nur,
wer die Liste angelegt hat. private spielt dort keine Rolle.
"""
from datetime import date, datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Session

import events
import push
from auth import current_user
from database import Base, User, get_db
from events import DAYS


class TaskList(Base):
    __tablename__ = "task_lists"
    id = Column(Integer, primary_key=True)
    name = Column(String(40), nullable=False)
    creator_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)


class TaskListPerson(Base):
    """Wer die Liste sieht. Wer sie angelegt hat, gehört immer dazu."""
    __tablename__ = "task_list_people"
    __table_args__ = (UniqueConstraint("list_id", "user_id"),)
    id = Column(Integer, primary_key=True)
    list_id = Column(Integer, ForeignKey("task_lists.id"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)


class Task(Base):
    __tablename__ = "tasks"
    id = Column(Integer, primary_key=True)
    title = Column(String(120), nullable=False)
    due = Column(Date, nullable=True, index=True)
    remind_at = Column(DateTime, nullable=True)  # deutsche Ortszeit wie bei Terminen, nach dem Verschicken leer
    private = Column(Boolean, nullable=False, default=False)
    # „Wer will“. Eigene Spalte, weil sie auch nach dem Übernehmen alle sehen, und weil eine zugewiesene
    # nicht plötzlich alle sehen sollen, wenn die letzte Person sie abgibt.
    open_to_all = Column(Boolean, nullable=False, default=False)
    list_id = Column(Integer, ForeignKey("task_lists.id"), nullable=True)
    creator_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    done_at = Column(DateTime, nullable=True)  # leer = offen
    done_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)


class TaskPerson(Base):
    __tablename__ = "task_people"
    __table_args__ = (UniqueConstraint("task_id", "user_id"),)
    id = Column(Integer, primary_key=True)
    task_id = Column(Integer, ForeignKey("tasks.id"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)


class TaskData(BaseModel):
    title: str
    due: date | None = None
    remind_at: datetime | None = None
    private: bool = False
    list_id: int | None = None  # beim Ändern ohne Angabe wie bisher
    user_ids: list[int] = []


class ListData(BaseModel):
    name: str
    user_ids: list[int] = []


def _is_admin(user: User) -> bool:
    return (user.role or "").strip().lower() == "admin"


def _members(db: Session) -> dict[int, set[int]]:
    members: dict[int, set[int]] = {}
    for p in db.query(TaskListPerson):
        members.setdefault(p.list_id, set()).add(p.user_id)
    return members


def _sees(task: Task, me: User, members: dict[int, set[int]], people: list[int]) -> bool:
    if task.list_id:
        return me.id in members.get(task.list_id, ())
    return task.open_to_all or task.creator_id == me.id or me.id in people


def list_tasks(db: Session, me: User) -> list[dict]:
    """Offene zuerst, was früher fällig ist oben. Danach Erledigtes, das neueste oben."""
    names = dict(db.query(User.id, User.username))
    people: dict[int, list[int]] = {}
    for p in db.query(TaskPerson).order_by(TaskPerson.id):
        if p.user_id in names:
            people.setdefault(p.task_id, []).append(p.user_id)
    members, lists = _members(db), {t.id: t for t in db.query(TaskList)}
    seen = [t for t in db.query(Task) if _sees(t, me, members, people.get(t.id, []))]
    still = sorted((t for t in seen if not t.done_at), key=lambda t: (t.due or date.max, t.id))
    done = sorted((t for t in seen if t.done_at), key=lambda t: t.done_at, reverse=True)
    # Auch wenn alle Eingetragenen sie abgegeben haben, sieht sie nur noch, wer sie angelegt hat
    private = {t.id for t in seen if not (t.list_id or t.open_to_all or people.get(t.id))}
    return [
        {
            "id": t.id,
            "title": t.title,
            "due": t.due.isoformat() if t.due else None,
            "remind_at": t.remind_at.isoformat(timespec="minutes") if t.remind_at else None,
            "private": t.id in private,
            "list_id": t.list_id,
            "list": lists[t.list_id].name if t.list_id else None,
            "creator": names.get(t.creator_id, "?"),
            "people": [{"id": i, "name": names[i]} for i in people.get(t.id, [])],
            "mine": t.id in private or me.id in people.get(t.id, []),
            "done": bool(t.done_at),
            "done_by": names.get(t.done_by) if t.done_at else None,
            "can_edit": _may_edit(t, me, lists.get(t.list_id)),
        }
        for t in still + done
    ]


def _may_edit(task: Task, me: User, in_list: TaskList | None) -> bool:
    return task.creator_id == me.id or _is_admin(me) or bool(in_list and in_list.creator_id == me.id)


def _visible(db: Session, me: User, task_id: int) -> Task:
    task = db.get(Task, task_id)
    people = [uid for (uid,) in db.query(TaskPerson.user_id).filter(TaskPerson.task_id == task_id)]
    # Bei fremden privaten dieselbe Antwort wie bei gelöschten, sonst verrät sie, dass es sie gibt
    if not task or not _sees(task, me, _members(db), people):
        raise HTTPException(404, "Diese Aufgabe gibt es nicht mehr")
    return task


def _own(db: Session, me: User, task_id: int) -> Task:
    task = _visible(db, me, task_id)
    if not _may_edit(task, me, db.get(TaskList, task.list_id) if task.list_id else None):
        raise HTTPException(403, "Das darf nur, wer die Aufgabe erstellt hat")
    return task


def _save(db: Session, me: User, task: Task, data: TaskData) -> Task:
    title = data.title.strip()
    if not title:
        raise HTTPException(400, "Bitte eine Aufgabe eingeben")
    if len(title) > 120:
        raise HTTPException(400, "Die Aufgabe ist zu lang")
    list_id = data.list_id if "list_id" in data.model_fields_set else task.list_id
    if list_id != task.list_id:
        if list_id:
            _visible_list(db, me, list_id)
        if task.creator_id != me.id:
            # Sonst verschwände sie für manche, oder alle bekämen etwas aus einer kleinen Liste zu sehen
            raise HTTPException(403, "Verschieben kann nur, wer die Aufgabe erstellt hat")
    private = data.private and not list_id
    if private and task.creator_id != me.id:
        # Sonst verschwände sie für alle, auch für den Admin, der den Schalter umlegt
        raise HTTPException(403, "Privat stellen kann nur, wer die Aufgabe erstellt hat")
    wanted = set() if private else set(data.user_ids)
    if not wanted <= {i for (i,) in db.query(User.id)}:
        raise HTTPException(400, "Diese Person gibt es nicht")
    if list_id and not wanted <= _members(db)[list_id]:
        raise HTTPException(400, "Zuweisen geht nur an Leute aus der Liste")
    remind_at = data.remind_at
    if remind_at and remind_at.tzinfo:
        remind_at = remind_at.astimezone(events.BERLIN).replace(tzinfo=None)
    if remind_at and remind_at != task.remind_at and remind_at <= events.now_berlin():
        raise HTTPException(400, "Der Reminder liegt in der Vergangenheit")
    before = {p.user_id: p for p in db.query(TaskPerson).filter(TaskPerson.task_id == task.id)} if task.id else {}
    # Ohne Auswahl „wer will“. Hat sie schon jemand übernommen, bleibt sie das, bis jemand die Leute ändert.
    task.open_to_all = not private and not list_id and (not wanted or bool(task.open_to_all) and wanted == set(before))
    task.title, task.due, task.remind_at, task.private, task.list_id = title, data.due, remind_at, private, list_id
    db.add(task)
    db.flush()
    for uid, person in before.items():
        if uid not in wanted:
            db.delete(person)
    new = wanted - set(before)
    db.add_all(TaskPerson(task_id=task.id, user_id=uid) for uid in sorted(new))
    db.commit()
    until = f", bis {DAYS[task.due.weekday()]}, {task.due.day}.{task.due.month}." if task.due else ""
    if not task.done_at:
        push.notify(db, new - {me.id}, "task", task.title, f"Aufgabe von {me.username} für dich{until}", "tasks", f"task-{task.id}")
    return task


def create_task(db: Session, me: User, data: TaskData) -> Task:
    return _save(db, me, Task(creator_id=me.id), data)


def update_task(db: Session, me: User, task_id: int, data: TaskData) -> Task:
    return _save(db, me, _own(db, me, task_id), data)


def set_done(db: Session, me: User, task_id: int, done: bool) -> None:
    """Abhaken darf jeder, der die Aufgabe sieht. Wer es war, steht dabei."""
    task = _visible(db, me, task_id)
    if done != bool(task.done_at):
        task.done_at, task.done_by = (datetime.utcnow(), me.id) if done else (None, None)
        db.commit()


def take_task(db: Session, me: User, task_id: int, mine: bool) -> None:
    """Sich selbst eintragen oder wieder austragen."""
    task = _visible(db, me, task_id)
    if task.private:
        raise HTTPException(400, "Private Aufgaben gehören immer dir")
    person = db.query(TaskPerson).filter_by(task_id=task_id, user_id=me.id).first()
    if mine and not person:
        db.add(TaskPerson(task_id=task_id, user_id=me.id))
    elif person and not mine:
        db.delete(person)
    db.commit()


def delete_task(db: Session, me: User, task_id: int) -> None:
    task = _own(db, me, task_id)
    db.query(TaskPerson).filter(TaskPerson.task_id == task_id).delete()
    db.delete(task)
    db.commit()


def _visible_list(db: Session, me: User, list_id: int) -> TaskList:
    found = db.get(TaskList, list_id)
    if not found or me.id not in _members(db).get(list_id, ()):
        raise HTTPException(404, "Diese Liste gibt es nicht mehr")
    return found


def _own_list(db: Session, me: User, list_id: int) -> TaskList:
    found = _visible_list(db, me, list_id)
    if found.creator_id != me.id and not _is_admin(me):
        raise HTTPException(403, "Das darf nur, wer die Liste erstellt hat")
    return found


def list_lists(db: Session, me: User) -> list[dict]:
    names, members = dict(db.query(User.id, User.username)), _members(db)
    return [
        {
            "id": t.id,
            "name": t.name,
            "creator": names.get(t.creator_id, "?"),
            "people": [{"id": i, "name": names[i]} for i in sorted(members[t.id]) if i in names],
            "can_edit": t.creator_id == me.id or _is_admin(me),
        }
        for t in db.query(TaskList).order_by(TaskList.id) if me.id in members.get(t.id, ())
    ]


def _save_list(db: Session, me: User, target: TaskList, data: ListData) -> TaskList:
    name = data.name.strip()
    if not name:
        raise HTTPException(400, "Bitte einen Namen eingeben")
    if len(name) > 40:
        raise HTTPException(400, "Der Name ist zu lang")
    wanted = {*data.user_ids, target.creator_id}
    if not wanted <= {i for (i,) in db.query(User.id)}:
        raise HTTPException(400, "Diese Person gibt es nicht")
    target.name = name
    db.add(target)
    db.flush()
    before = {p.user_id: p for p in db.query(TaskListPerson).filter(TaskListPerson.list_id == target.id)}
    gone = set(before) - wanted
    for uid in gone:
        db.delete(before[uid])
    if gone:
        # Wer die Liste nicht mehr sieht, soll darin auch nichts mehr zu tun haben
        inside = [i for (i,) in db.query(Task.id).filter(Task.list_id == target.id)]
        db.query(TaskPerson).filter(TaskPerson.task_id.in_(inside), TaskPerson.user_id.in_(gone)).delete()
    new = wanted - set(before)
    db.add_all(TaskListPerson(list_id=target.id, user_id=uid) for uid in sorted(new))
    db.commit()
    push.notify(db, new - {me.id}, "task", target.name, f"{me.username} teilt diese Liste mit dir", "tasks", f"tasklist-{target.id}")
    return target


def create_list(db: Session, me: User, data: ListData) -> TaskList:
    return _save_list(db, me, TaskList(creator_id=me.id), data)


def update_list(db: Session, me: User, list_id: int, data: ListData) -> TaskList:
    return _save_list(db, me, _own_list(db, me, list_id), data)


def delete_list(db: Session, me: User, list_id: int) -> None:
    """Samt den Aufgaben darin."""
    target = _own_list(db, me, list_id)
    inside = [i for (i,) in db.query(Task.id).filter(Task.list_id == list_id)]
    db.query(TaskPerson).filter(TaskPerson.task_id.in_(inside)).delete()
    db.query(Task).filter(Task.list_id == list_id).delete()
    db.query(TaskListPerson).filter(TaskListPerson.list_id == list_id).delete()
    db.delete(target)
    db.commit()


def remind(db: Session) -> None:
    """Zur eingestellten Zeit an alle Zugewiesenen, sonst an die Person, die die Aufgabe angelegt hat."""
    for task in db.query(Task).filter(Task.remind_at <= events.now_berlin()).all():
        # Auch bei Erledigten leeren, sonst käme die Meldung nach, sobald jemand den Haken entfernt
        task.remind_at = None
        db.commit()
        if task.done_at:
            continue
        people = [uid for (uid,) in db.query(TaskPerson.user_id).filter(TaskPerson.task_id == task.id)]
        if not people and task.list_id and task.creator_id not in _members(db).get(task.list_id, ()):
            # Aus der Liste genommen: dann erinnert sie, wem die Liste gehört
            people = [db.get(TaskList, task.list_id).creator_id]
        until = f"Bis {DAYS[task.due.weekday()]}, {task.due.day}.{task.due.month}." if task.due else "Deine Aufgabe"
        push.notify(db, people or [task.creator_id], "reminder", task.title, until, "tasks", f"task-{task.id}")


router = APIRouter(prefix="/api/tasks")


@router.get("")
def get_tasks(me: User = Depends(current_user), db: Session = Depends(get_db)):
    return list_tasks(db, me)


@router.get("/lists")
def get_lists(me: User = Depends(current_user), db: Session = Depends(get_db)):
    return list_lists(db, me)


@router.post("/lists")
def post_list(data: ListData, me: User = Depends(current_user), db: Session = Depends(get_db)):
    return {"id": create_list(db, me, data).id}


@router.put("/lists/{list_id}")
def put_list(list_id: int, data: ListData, me: User = Depends(current_user), db: Session = Depends(get_db)):
    update_list(db, me, list_id, data)
    return {"ok": True}


@router.delete("/lists/{list_id}")
def remove_list(list_id: int, me: User = Depends(current_user), db: Session = Depends(get_db)):
    delete_list(db, me, list_id)
    return {"ok": True}


@router.post("")
def post_task(data: TaskData, me: User = Depends(current_user), db: Session = Depends(get_db)):
    return {"id": create_task(db, me, data).id}


@router.put("/{task_id}")
def put_task(task_id: int, data: TaskData, me: User = Depends(current_user), db: Session = Depends(get_db)):
    update_task(db, me, task_id, data)
    return {"ok": True}


@router.put("/{task_id}/done")
def put_done(task_id: int, done: bool, me: User = Depends(current_user), db: Session = Depends(get_db)):
    set_done(db, me, task_id, done)
    return {"ok": True}


@router.put("/{task_id}/mine")
def put_mine(task_id: int, mine: bool, me: User = Depends(current_user), db: Session = Depends(get_db)):
    take_task(db, me, task_id, mine)
    return {"ok": True}


@router.delete("/{task_id}")
def remove_task(task_id: int, me: User = Depends(current_user), db: Session = Depends(get_db)):
    delete_task(db, me, task_id)
    return {"ok": True}
