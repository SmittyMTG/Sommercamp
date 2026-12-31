"""Füllt eine leere Datenbank im aktuellen Ordner mit Testleuten, Ausgaben, Terminen, Umfragen."""
import sys
from datetime import timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import events  # noqa: E402
import main  # noqa: E402
import polls  # noqa: E402
import push  # noqa: E402
import tasks  # noqa: E402
from database import SessionLocal, User, pwd_context  # noqa: E402

PEOPLE = [("Smitty", "admin", "#ffd400"), ("Henning", "user", "#6ea8ff"), ("Mara", "user", "#ff9f5a"),
          ("Lena", "user", "#ff8ac6"), ("Tom", "user", "#4fd88f")]
EXPENSES = [("Smitty", "alle", 486.5, "Unterkunft Anzahlung"), ("Henning", "Smitty Henning Mara", 84.2, "Großeinkauf"),
            ("Mara", "alle", 132, "Grillabend"), ("Lena", "Henning Lena Tom", 57.9, "Tanken Hinfahrt"),
            ("Henning", "alle", 210, "Kanutour"), ("Smitty", "Smitty Mara", 38.4, "Pizza")]


def people(db) -> dict[str, User]:
    if not db.query(User).count():
        hashed = pwd_context.hash("test")
        db.add_all(User(username=n, role=r, color=c, hashed_password=hashed) for n, r, c in PEOPLE)
        db.commit()
    return {u.username: u for u in db.query(User)}


def fill(db) -> None:
    push.notify = lambda *a, **k: None
    who = people(db)
    ids = lambda names: [u.id for n, u in who.items() if names == "alle" or n in names.split()]
    for payer, sharers, cash, title in EXPENSES:
        main.add_expense(db, payer, main.ExpenseCreate(glaubiger_id=who[payer].id, schuldner_ids=ids(sharers), cash=cash, betreff=title))
    # Die bekannte Beispiel-IBAN, kein echtes Konto
    who["Smitty"].iban, who["Smitty"].iban_name = "DE89370400440532013000", "Smitty Beispiel"
    today = events.now_berlin().replace(hour=19, minute=0, second=0, microsecond=0)
    events.create_event(db, who["Tom"], events.EventData(title="Grillen am See", place="Baggersee", start=today + timedelta(days=3), user_ids=ids("alle")))
    events.create_event(db, who["Smitty"], events.EventData(title="Sommercamp", place="Kroatien", start=today + timedelta(days=40), end=today + timedelta(days=47), all_day=True, user_ids=ids("alle")))
    events.create_event(db, who["Tom"], events.EventData(title="Zahnarzt", start=today + timedelta(days=5)))
    for by, title, days, names in (("Tom", "Zelt besorgen", 9, "Mara Tom"), ("Smitty", "Packliste schreiben", None, ""), ("Lena", "Fähre buchen", 20, "Henning")):
        tasks.create_task(db, who[by], tasks.TaskData(title=title, due=days and (today + timedelta(days=days)).date(), user_ids=ids(names)))
    tasks.create_task(db, who["Mara"], tasks.TaskData(title="Reisepass suchen", private=True, remind_at=today + timedelta(days=2)))
    shopping = tasks.create_list(db, who["Mara"], tasks.ListData(name="Einkaufen", user_ids=ids("Tom")))
    for title, names in (("Kohle", ""), ("Brötchen", "Mara")):
        tasks.create_task(db, who["Mara"], tasks.TaskData(title=title, list_id=shopping.id, user_ids=ids(names)))
    poll = polls.create_poll(db, who["Mara"], polls.NewPoll(question="Wann fahren wir los?", options=["Freitagabend", "Samstag früh", "Egal"], max_choices=2))
    first = db.query(polls.PollOption).filter_by(poll_id=poll.id).first()
    polls.cast_vote(db, who["Mara"], poll.id, [first.id])


if __name__ == "__main__":
    with SessionLocal() as session:
        if session.query(User).count():
            sys.exit("Hier liegt schon eine Datenbank mit Nutzern, ich ändere nichts.")
        fill(session)
    print("Testdaten angelegt")
