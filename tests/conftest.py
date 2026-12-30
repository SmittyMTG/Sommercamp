"""Alle Tests laufen mit einer eigenen, leeren Datenbank in einem Wegwerf-Ordner."""
import os
import sys
import tempfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]
# database.py öffnet users.db im aktuellen Ordner, deshalb vor jedem Import wechseln
os.chdir(tempfile.mkdtemp(prefix="sommercamp-test-"))
os.environ["APP_URL"] = "https://app.test"

import main  # noqa: E402
import push  # noqa: E402
import seed  # noqa: E402
from database import Base, SessionLocal, UserSession, engine  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

REAL_NOTIFY = push.notify


@pytest.fixture(autouse=True)
def clean():
    """Vor jedem Test: nur die fünf Testleute, sonst nichts."""
    with engine.begin() as con:
        for table in reversed(Base.metadata.sorted_tables):
            if table.name != "users":
                con.execute(table.delete())
    with SessionLocal() as db:
        seed.people(db)


@pytest.fixture(autouse=True)
def sent(monkeypatch):
    """Statt echter Meldungen: Liste aus (Art, Empfänger, Titel, Text)."""
    log = []
    names = {i: n for n, i in user_ids().items()}
    monkeypatch.setattr(push, "notify", lambda db, ids, kind, title, body, *a: log.append(
        (kind, sorted(names[i] for i in ids if i in names), title, body)) if ids else None)
    return log


def user_ids() -> dict[str, int]:
    with SessionLocal() as db:
        return {n: u.id for n, u in seed.people(db).items()}


@pytest.fixture
def ids():
    return user_ids()


@pytest.fixture
def db():
    with SessionLocal() as session:
        yield session


@pytest.fixture
def login():
    """login("Tom") ergibt einen angemeldeten Client, login() einen ohne Anmeldung."""
    def make(name=None):
        client = TestClient(main.app, base_url="https://app.test", follow_redirects=False)
        if name:
            token = f"test-{name}"
            with SessionLocal() as session:
                if not session.query(UserSession).filter_by(token=token).count():
                    session.add(UserSession(token=token, username=name))
                    session.commit()
            client.cookies.set("session_token", token)
        return client
    return make
