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


def test_zugewiesene_sehen_nur_die_eingetragenen(login, ids):
    mara, tom, lena, admin = login("Mara"), login("Tom"), login("Lena"), login("Smitty")
    task_id = new(mara, private=True)
    mara.put(f"/api/tasks/{task_id}", json={"title": "Zelt", "user_ids": [ids["Mara"], ids["Tom"]]})
    assert find(tom, task_id)["mine"] and find(mara, task_id)
    for other in (lena, admin):
        assert find(other, task_id) is None
        answers = [other.put(f"/api/tasks/{task_id}", json={"title": "x"}), other.put(f"/api/tasks/{task_id}/done?done=true"),
                   other.put(f"/api/tasks/{task_id}/mine?mine=true"), other.delete(f"/api/tasks/{task_id}")]
        assert {a.status_code for a in answers} == {404}
    # Gibt die letzte Person sie ab, geht sie zurück an Mara und nicht an die ganze Gruppe
    mara.put(f"/api/tasks/{task_id}", json={"title": "Zelt", "user_ids": [ids["Tom"]]})
    tom.put(f"/api/tasks/{task_id}/mine?mine=false")
    assert find(tom, task_id) is None and find(lena, task_id) is None
    assert find(mara, task_id)["private"] and find(mara, task_id)["mine"]


def test_wer_will_sehen_alle_auch_nach_dem_uebernehmen(login, ids):
    mara, tom, lena = login("Mara"), login("Tom"), login("Lena")
    task_id = new(mara)
    tom.put(f"/api/tasks/{task_id}/mine?mine=true")
    mara.put(f"/api/tasks/{task_id}", json={"title": "Großes Zelt", "user_ids": [ids["Tom"]]})
    assert find(lena, task_id)["title"] == "Großes Zelt"
    tom.put(f"/api/tasks/{task_id}/mine?mine=false")
    assert find(lena, task_id)["people"] == [] and not find(lena, task_id)["private"]
    # Ausdrücklich jemand anderem gegeben: nur noch für die Person
    mara.put(f"/api/tasks/{task_id}", json={"title": "Zelt", "user_ids": [ids["Lena"]]})
    assert find(lena, task_id) and find(tom, task_id) is None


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


def new_list(client, name="Einkaufen", **data):
    answer = client.post("/api/tasks/lists", json={"name": name, **data})
    assert answer.status_code == 200, answer.text
    return answer.json()["id"]


def lists(client):
    return {x["name"]: [p["name"] for p in x["people"]] for x in client.get("/api/tasks/lists").json()}


def test_liste_ist_privat_bis_jemand_dazukommt(login, ids, sent):
    mara, tom, admin = login("Mara"), login("Tom"), login("Smitty")
    list_id = new_list(mara)
    task_id = new(mara, title="Kohle", list_id=list_id)
    for other in (tom, admin):
        assert lists(other) == {} and find(other, task_id) is None
        answers = [other.put(f"/api/tasks/lists/{list_id}", json={"name": "x"}), other.delete(f"/api/tasks/lists/{list_id}"),
                   other.post("/api/tasks", json={"title": "x", "list_id": list_id}), other.put(f"/api/tasks/{task_id}/done?done=true")]
        assert {a.status_code for a in answers} == {404}
    # Zuweisen geht nur an Leute, die sie auch sehen
    assert mara.put(f"/api/tasks/{task_id}", json={"title": "Kohle", "user_ids": [ids["Tom"]]}).status_code == 400
    assert not sent
    mara.put(f"/api/tasks/lists/{list_id}", json={"name": "Einkauf", "user_ids": [ids["Tom"]]})
    assert sent == [("task", ["Tom"], "Einkauf", "Mara teilt diese Liste mit dir")]
    assert lists(tom) == lists(mara) == {"Einkauf": sorted(["Mara", "Tom"], key=ids.get)}
    assert find(tom, task_id)["list"] == "Einkauf" and find(admin, task_id) is None
    # Mitmachen darf Tom, die Liste selbst ändern nicht
    bread = new(tom, title="Brötchen", list_id=list_id, user_ids=[ids["Tom"]])
    assert tom.put(f"/api/tasks/{task_id}/done?done=true").status_code == 200 and find(mara, task_id)["done_by"] == "Tom"
    assert tom.put(f"/api/tasks/lists/{list_id}", json={"name": "x"}).status_code == 403
    assert tom.delete(f"/api/tasks/lists/{list_id}").status_code == 403
    # Wieder heraus: Tom sieht nichts mehr und ist auch nicht mehr eingetragen
    mara.put(f"/api/tasks/lists/{list_id}", json={"name": "Einkauf"})
    assert lists(tom) == {} and find(tom, bread) is None and find(mara, bread)["people"] == []
    assert mara.delete(f"/api/tasks/lists/{list_id}").status_code == 200
    assert lists(mara) == {} and find(mara, task_id) is None and find(mara, bread) is None


def test_verschieben(login, ids):
    mara, tom = login("Mara"), login("Tom")
    list_id = new_list(mara, user_ids=[ids["Tom"]])
    task_id = new(mara, private=True)
    mara.put(f"/api/tasks/{task_id}", json={"title": "Zelt", "list_id": list_id, "private": True})
    assert find(tom, task_id) and not find(tom, task_id)["private"]  # die Liste entscheidet
    mara.put(f"/api/tasks/{task_id}", json={"title": "Zelt"})
    assert find(mara, task_id)["list_id"] == list_id  # ohne Angabe bleibt sie drin
    # Wem die Liste gehört, darf fremde Aufgaben darin ändern, aber nicht herausholen
    other = new(tom, list_id=list_id)
    assert mara.put(f"/api/tasks/{other}", json={"title": "x"}).status_code == 200
    assert mara.put(f"/api/tasks/{other}", json={"title": "x", "list_id": None}).status_code == 403
    assert tom.put(f"/api/tasks/{other}", json={"title": "x", "list_id": None, "private": True}).status_code == 200
    assert find(mara, other) is None


def test_reminder_in_der_liste(login, ids, sent, db, clock):
    mara, tom = login("Mara"), login("Tom")
    list_id = new_list(mara, user_ids=[ids["Tom"]])
    new(tom, list_id=list_id, remind_at="2027-07-08T18:30")
    mara.put(f"/api/tasks/lists/{list_id}", json={"name": "Einkaufen"})
    sent.clear()
    clock("2027-07-08T18:30")
    tasks.remind(db)
    assert [s[1] for s in sent] == [["Mara"]]  # Tom sieht sie nicht mehr


@pytest.mark.parametrize("data", [{"name": " "}, {"name": "x" * 41}, {"name": "x", "user_ids": [999]}])
def test_unsinnige_liste(login, data):
    assert login("Mara").post("/api/tasks/lists", json=data).status_code == 400
    assert login().get("/api/tasks/lists").status_code == 401
