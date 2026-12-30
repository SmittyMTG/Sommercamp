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


OLD = {"question": "Welcher See?", "day": "2026-03-12", "max_choices": 1}


def test_aus_whatsapp_nachtragen(login, ids, db, sent, poll):
    sent.clear()
    tom = login("Tom")
    body = OLD | {"options": [{"text": "Nordsee", "user_ids": [ids["Mara"], ids["Lena"]]}, {"text": " "}, {"text": "Ostsee", "user_ids": [ids["Tom"]]}]}
    poll_id = tom.post("/api/polls/import", json=body).json()["id"]
    old = one(tom, poll_id)
    assert [(o["text"], o["voters"]) for o in old["options"]] == [("Nordsee", ["Mara", "Lena"] if ids["Mara"] < ids["Lena"] else ["Lena", "Mara"]), ("Ostsee", ["Tom"])]
    assert (old["imported"], old["closed"], old["created_at"][:10]) == (True, False, "2026-03-12")
    # Die neue Umfrage bleibt oben, obwohl die alte später eingetragen wurde
    assert [p["id"] for p in tom.get("/api/polls").json()] == [poll[0], poll_id]
    polls.remind(db)
    assert not sent
    # Offen heißt: Wer fehlt oder sich umentscheidet, stimmt selbst ab
    henning, mara = login("Henning"), login("Mara")
    for client in (henning, mara):
        assert client.put(f"/api/polls/{poll_id}/vote", json={"option_ids": [old["options"][1]["id"]]}).status_code == 200
    assert {o["text"]: len(o["voters"]) for o in one(tom, poll_id)["options"]} == {"Nordsee": 1, "Ostsee": 3}


@pytest.mark.parametrize("bad", [{"day": "2099-01-01"}, {"day": "1999-01-01"}, {"question": " "}, {"options": [{"text": "a"}]},
                                 {"options": [{"text": "a"}, {"text": "a "}]}, {"options": [{"text": "a", "user_ids": [9999]}, {"text": "b"}]}])
def test_nachtragen_prueft_die_eingaben(login, bad):
    assert login("Tom").post("/api/polls/import", json=OLD | {"options": [{"text": "a"}, {"text": "b"}]} | bad).status_code == 400
    assert not login("Tom").get("/api/polls").json()


def test_nachtragen_haelt_die_hoechstzahl_ein(login, ids):
    options = [{"text": t, "user_ids": [ids["Mara"]]} for t in ("a", "b", "c")]
    answer = login("Tom").post("/api/polls/import", json=OLD | {"options": options, "max_choices": 2})
    assert answer.status_code == 400 and "Mara" in answer.json()["error"]
    assert login("Tom").post("/api/polls/import", json=OLD | {"options": options, "max_choices": 0}).status_code == 200


def test_nachtragen_nur_angemeldet(login):
    assert login().post("/api/polls/import", json=OLD | {"options": [{"text": "a"}, {"text": "b"}]}).status_code == 401
