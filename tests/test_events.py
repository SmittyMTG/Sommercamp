from datetime import datetime

import events
import pytest


@pytest.fixture
def grill(login, ids, sent):
    data = dict(title="Grillen", place="See", start="2027-07-10T18:00", user_ids=[ids["Mara"], ids["Smitty"], 999])
    event_id = login("Tom").post("/api/events", json=data).json()["id"]
    return event_id, data


def one(client, event_id):
    return next(e for e in client.get("/api/events").json() if e["id"] == event_id)


def test_anlegen(login, sent, grill):
    event = one(login("Mara"), grill[0])
    assert (event["start"], event["end"]) == ("2027-07-10T18:00", "2027-07-10T20:00")
    assert {p["name"]: p["answer"] for p in event["people"]} == {"Tom": "yes", "Mara": "open", "Smitty": "open"}
    assert sent == [("event", ["Mara", "Smitty"], "Grillen", "Tom lädt dich ein: Sa, 10.7. um 18:00 · See")]


@pytest.mark.parametrize("bad", [{"title": " "}, {"end": "2027-07-09T18:00"}, {"title": "x" * 81}])
def test_unsinn(login, bad):
    data = {"title": "x", "start": "2027-07-10T18:00", "user_ids": []} | bad
    assert login("Tom").post("/api/events", json=data).status_code == 400


def test_antworten(login, sent, grill):
    sent.clear()
    login("Mara").put(f"/api/events/{grill[0]}/answer", json={"answer": "yes"})
    login("Smitty").put(f"/api/events/{grill[0]}/answer", json={"answer": "no"})
    assert [(s[1], s[3]) for s in sent] == [(["Tom"], "Mara ist dabei"), (["Tom"], "Smitty ist nicht dabei")]


def test_rechte(login, grill):
    event_id, data = grill
    assert login("Mara").put(f"/api/events/{event_id}", json=data).status_code == 403
    assert login("Mara").delete(f"/api/events/{event_id}").status_code == 403
    assert login("Smitty").delete(f"/api/events/{event_id}").status_code == 200  # Admin


def test_aendern_und_absagen(login, ids, sent, grill):
    event_id, data = grill
    login("Smitty").put(f"/api/events/{event_id}/answer", json={"answer": "no"})
    sent.clear()
    login("Tom").put(f"/api/events/{event_id}", json=data | {"start": "2027-07-11T19:00", "user_ids": data["user_ids"] + [ids["Lena"]]})
    # Wer abgesagt hat, bekommt keine Änderungen mehr
    assert [(s[1], s[2]) for s in sent] == [(["Lena"], "Grillen"), (["Mara"], "Geändert: Grillen")]
    sent.clear()
    login("Tom").delete(f"/api/events/{event_id}")
    assert [(s[1], s[2]) for s in sent] == [(["Lena", "Mara"], "Abgesagt: Grillen")]


def test_erinnerung_einmal_am_vorabend(db, sent, grill, monkeypatch):
    sent.clear()
    for now, expected in (("2027-07-09T17:59", 0), ("2027-07-09T18:01", 1), ("2027-07-09T18:06", 1)):
        monkeypatch.setattr(events, "now_berlin", lambda now=now: datetime.fromisoformat(now))
        events.remind(db)
        assert len(sent) == expected
    assert sent[0][0] == "reminder"
