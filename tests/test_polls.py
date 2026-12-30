from datetime import datetime, timedelta

import polls
import pytest


@pytest.fixture
def poll(login, sent):
    client = login("Tom")
    poll_id = client.post("/api/polls", json={"question": "Wann?", "options": ["Juli", "August", "September"], "max_choices": 2}).json()["id"]
    return poll_id, [o["id"] for o in one(client, poll_id)["options"]]


def one(client, poll_id):
    return next(p for p in client.get("/api/polls").json() if p["id"] == poll_id)


def test_neue_umfrage_meldet_sich_bei_allen_anderen(sent, poll):
    assert sent == [("poll", ["Henning", "Lena", "Mara", "Smitty"], "Tom fragt", "Wann?")]


@pytest.mark.parametrize("bad", [{"question": " "}, {"options": ["a", "a "]}, {"options": ["a"]}])
def test_unsinn(login, bad):
    assert login("Tom").post("/api/polls", json={"question": "x", "options": ["a", "b"]} | bad).status_code == 400


def test_abstimmen(login, poll):
    poll_id, options = poll
    mara = login("Mara")
    vote = lambda chosen: mara.put(f"/api/polls/{poll_id}/vote", json={"option_ids": chosen}).status_code
    assert vote(options) == 400  # nur zwei erlaubt
    assert vote([99999]) == 400
    assert vote(options[:2]) == 200
    assert vote([options[2]]) == 200  # ersetzt die alte Stimme
    assert [o["voters"] for o in one(mara, poll_id)["options"]] == [[], [], ["Mara"]]


def test_beenden_und_rechte(login, poll):
    poll_id, options = poll
    assert login("Mara").delete(f"/api/polls/{poll_id}").status_code == 403
    login("Tom").put(f"/api/polls/{poll_id}/closed?closed=true")
    assert login("Mara").put(f"/api/polls/{poll_id}/vote", json={"option_ids": options[:1]}).status_code == 400
    assert login("Smitty").delete(f"/api/polls/{poll_id}").status_code == 200  # Admin


def test_erinnerung_einmal_nach_einem_tag(login, db, sent, poll):
    login("Mara").put(f"/api/polls/{poll[0]}/vote", json={"option_ids": poll[1][:1]})
    sent.clear()
    polls.remind(db)
    assert not sent
    db.get(polls.Poll, poll[0]).created_at = datetime.utcnow() - timedelta(days=2)
    db.commit()
    polls.remind(db)
    polls.remind(db)
    assert sent == [("reminder", ["Henning", "Lena", "Smitty", "Tom"], "Deine Stimme fehlt noch", "Wann?")]
