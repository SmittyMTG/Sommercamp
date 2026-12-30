"""Aufgaben: wer sie sieht, wer sie ändern darf und wer eine Meldung bekommt."""
from datetime import datetime

import events
import pytest
import tasks


def new(client, **data):
    answer = client.post("/api/tasks", json={"title": "Zelt besorgen", **data})
    assert answer.status_code == 200, answer.text
    return answer.json()["id"]


def find(client, task_id):
    return next((t for t in client.get("/api/tasks").json() if t["id"] == task_id), None)


def test_zuweisen_meldet_sich_nur_bei_neuen(login, ids, sent):
    mara = login("Mara")
    task_id = new(mara, due="2027-07-09", user_ids=[ids["Tom"], ids["Mara"]])
    assert sent == [("task", ["Tom"], "Zelt besorgen", "Aufgabe von Mara für dich, bis Fr, 9.7.")]
    mara.put(f"/api/tasks/{task_id}", json={"title": "Zelt leihen", "user_ids": [ids["Tom"], ids["Lena"]]})
    assert sent[1:] == [("task", ["Lena"], "Zelt leihen", "Aufgabe von Mara für dich")]
    task = find(login("Tom"), task_id)
    assert task["mine"] and not task["can_edit"] and [p["name"] for p in task["people"]] == ["Tom", "Lena"]


def test_private_sieht_niemand_sonst(login, ids, sent):
    mara = login("Mara")
    task_id = new(mara, private=True, user_ids=[ids["Tom"]])
    assert not sent and find(mara, task_id)["people"] == []
    for name in ("Tom", "Smitty"):  # auch kein Admin
        other = login(name)
        assert find(other, task_id) is None
        answers = [other.put(f"/api/tasks/{task_id}", json={"title": "x"}), other.put(f"/api/tasks/{task_id}/done?done=true"),
                   other.put(f"/api/tasks/{task_id}/mine?mine=true"), other.delete(f"/api/tasks/{task_id}")]
        assert {a.status_code for a in answers} == {404}
    assert find(mara, task_id)["title"] == "Zelt besorgen"


def test_privat_stellen_darf_nur_wer_sie_angelegt_hat(login):
    task_id = new(login("Mara"))
    assert login("Smitty").put(f"/api/tasks/{task_id}", json={"title": "x", "private": True}).status_code == 403
    assert login("Mara").put(f"/api/tasks/{task_id}", json={"title": "x", "private": True}).status_code == 200
    assert find(login("Smitty"), task_id) is None


def test_uebernehmen_abhaken_und_rechte(login):
    mara, tom = login("Mara"), login("Tom")
    task_id = new(mara)
    tom.put(f"/api/tasks/{task_id}/mine?mine=true")
    tom.put(f"/api/tasks/{task_id}/mine?mine=true")
    assert [p["name"] for p in find(mara, task_id)["people"]] == ["Tom"]
    tom.put(f"/api/tasks/{task_id}/done?done=true")
    assert (find(mara, task_id)["done"], find(mara, task_id)["done_by"]) == (True, "Tom")
    mara.put(f"/api/tasks/{task_id}/done?done=false")
    tom.put(f"/api/tasks/{task_id}/mine?mine=false")
    assert find(mara, task_id)["people"] == [] and not find(mara, task_id)["done"]
    assert tom.put(f"/api/tasks/{task_id}", json={"title": "x"}).status_code == 403
    assert tom.delete(f"/api/tasks/{task_id}").status_code == 403
    assert login("Smitty").delete(f"/api/tasks/{task_id}").status_code == 200
    assert find(mara, task_id) is None and login().get("/api/tasks").status_code == 401


def test_reihenfolge(login):
    mara = login("Mara")
    late, none, soon, done = new(mara, due="2027-08-01"), new(mara), new(mara, due="2027-01-05"), new(mara, due="2026-01-01")
    mara.put(f"/api/tasks/{done}/done?done=true")
    assert [t["id"] for t in mara.get("/api/tasks").json()] == [soon, late, none, done]


@pytest.fixture
def clock(monkeypatch):
    def set_to(now):
        monkeypatch.setattr(events, "now_berlin", lambda: datetime.fromisoformat(now))
    set_to("2027-07-01T12:00")
    return set_to


def test_reminder_kommt_einmal_zur_richtigen_zeit(login, ids, sent, db, clock):
    mara = login("Mara")
    shared = new(mara, due="2027-07-09", remind_at="2027-07-08T18:30", user_ids=[ids["Tom"], ids["Lena"]])
    new(mara, title="Geheim", private=True, remind_at="2027-07-08T16:30:00Z")  # 18:30 deutsche Zeit
    new(mara, title="Frei", remind_at="2027-07-08T18:30")
    done = new(mara, title="Fertig", remind_at="2027-07-08T18:30")
    mara.put(f"/api/tasks/{done}/done?done=true")
    assert find(login("Tom"), shared)["remind_at"] == "2027-07-08T18:30"
    sent.clear()
    clock("2027-07-08T18:29")
    tasks.remind(db)
    assert not sent
    clock("2027-07-08T18:30")
    tasks.remind(db)
    expected = [("reminder", ["Lena", "Tom"], "Zelt besorgen", "Bis Fr, 9.7."), ("reminder", ["Mara"], "Geheim", "Deine Aufgabe"),
                ("reminder", ["Mara"], "Frei", "Deine Aufgabe")]
    assert sent == expected
    mara.put(f"/api/tasks/{done}/done?done=false")
    tasks.remind(db)
    assert sent == expected and find(mara, shared)["remind_at"] is None


def test_reminder_nicht_in_der_vergangenheit(login, clock):
    mara = login("Mara")
    assert mara.post("/api/tasks", json={"title": "x", "remind_at": "2027-07-01T11:59"}).status_code == 400
    task_id = new(mara, remind_at="2027-07-02T09:00")
    assert mara.put(f"/api/tasks/{task_id}", json={"title": "x", "remind_at": None}).status_code == 200
    assert find(mara, task_id)["remind_at"] is None


@pytest.mark.parametrize("data", [{"title": "  "}, {"title": "x" * 121}, {"title": "x", "user_ids": [999]}, {"title": "x", "due": "bald"}])
def test_unsinn(login, data):
    assert login("Mara").post("/api/tasks", json=data).status_code in (400, 422)
