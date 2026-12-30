def test_login(login):
    client = login()
    assert client.get("/").headers["location"] == "/login"
    assert "error" in client.post("/login", data={"username": "Tom", "password": "falsch"}).headers["location"]
    assert client.post("/login", data={"username": "Tom", "password": "test"}).headers["location"] == "/"
    assert client.get("/").status_code == 200


def test_ohne_anmeldung_gibt_es_nichts(login):
    client = login()
    for path in ("/api/me", "/api/users", "/api/expenses", "/api/expenses/open", "/api/events", "/api/polls", "/api/push", "/api/assistants"):
        assert client.get(path).status_code == 401, path


def test_ausgabe_teilen_und_begleichen(login, ids, sent):
    tom, mara = login("Tom"), login("Mara")
    made = tom.post("/api/expenses", json={"cash": 10, "betreff": "Eis", "glaubiger_id": ids["Tom"], "schuldner_ids": [ids["Tom"], ids["Mara"], ids["Lena"]]})
    # Kein Cent geht verloren
    assert round(sum(made.json()["amounts"].values()), 2) == 10
    assert sorted(who for _, people, *_ in sent for who in people) == ["Lena", "Mara"]
    debt = next(s for s in mara.get("/api/expenses/open").json() if s["from"] == "Mara")
    assert debt["to"] == "Tom"
    assert mara.post("/api/expenses/settle", json={"to_id": ids["Tom"], "amount": debt["amount"] + 1}).status_code == 400
    assert mara.post("/api/expenses/settle", json={"to_id": ids["Tom"]}).status_code == 200
    assert [s["from"] for s in mara.get("/api/expenses/open").json()] == ["Lena"]


def test_ketten_werden_aufgeloest(login, ids):
    """Tom schuldet Mara, Mara schuldet Lena: Tom zahlt direkt an Lena."""
    client = login("Tom")
    for payer, debtor in (("Mara", "Tom"), ("Lena", "Mara")):
        client.post("/api/expenses", json={"cash": 20, "betreff": "x", "glaubiger_id": ids[payer], "schuldner_ids": [ids[debtor]]})
    assert [(s["from"], s["to"], s["amount"]) for s in client.get("/api/expenses/open").json()] == [("Tom", "Lena", 20)]


def test_anmelden_ohne_auf_grossschreibung_zu_achten(login):
    client = login()
    assert client.post("/login", data={"username": " tom ", "password": "test"}).headers["location"] == "/"
    assert client.get("/api/me").json()["username"] == "Tom"
    assert client.get("/logout").headers["location"] == "/login"
    assert "session_token" not in client.cookies


def test_passwort_raten_wird_gebremst(login, monkeypatch):
    import auth
    monkeypatch.setattr(auth, "_fails", {})
    monkeypatch.setattr(auth, "verify_password", lambda plain, hashed: plain == "test")
    client = login()
    for _ in range(auth.MAX_FAILS):
        client.post("/login", data={"username": "Lena", "password": "falsch"})
    assert client.post("/login", data={"username": "lena", "password": "test"}).headers["location"] == "/login?error=2"
    assert client.post("/login", data={"username": "Tom", "password": "test"}).headers["location"] == "/"


def test_neues_passwort_meldet_alles_andere_ab(login, db):
    from database import User, UserSession, pwd_context
    here = login("Lena")
    db.add(UserSession(token="anderes-geraet", username="Lena"))
    db.commit()
    key = here.post("/api/assistants/key", json={"name": "x"}).json()["key"]
    assert here.patch("/api/me/password", json={"current_password": "test", "new_password": "neuneuneu"}).status_code == 200
    db.query(User).filter_by(username="Lena").update({"hashed_password": pwd_context.hash("test")})
    db.commit()
    other = login()
    other.cookies.set("session_token", "anderes-geraet")
    assert here.get("/api/me").status_code == 200 and other.get("/api/me").status_code == 401
    assert other.post("/mcp", json={}, headers={"authorization": f"Bearer {key}"}).status_code == 401


def test_unsinnige_betraege(login, ids):
    tom, mara = login("Tom"), login("Mara")
    tom.post("/api/expenses", json={"cash": 30, "betreff": "x", "glaubiger_id": ids["Tom"], "schuldner_ids": [ids["Mara"]]})
    send = lambda client, path, body: client.post(path, content=body, headers={"content-type": "application/json"}).status_code
    for bad in ("NaN", "Infinity", "1e12", "-5", "0.001"):
        assert send(tom, "/api/expenses", f'{{"cash":{bad},"betreff":"x","glaubiger_id":{ids["Tom"]},"schuldner_ids":[{ids["Mara"]}]}}') == 400, bad
        assert send(mara, "/api/expenses/settle", f'{{"to_id":{ids["Tom"]},"amount":{bad}}}') == 400, bad
    assert [s["amount"] for s in tom.get("/api/expenses/open").json()] == [30]


def test_umbenennen_nimmt_alles_mit(login, ids):
    admin, tom, mara = login("Smitty"), login("Tom"), login("Mara")
    tom.post("/api/expenses", json={"cash": 30, "betreff": "x", "glaubiger_id": ids["Tom"], "schuldner_ids": [ids["Mara"]]})
    mara.post("/api/expenses/settle", json={"to_id": ids["Tom"]})
    assert admin.patch(f"/api/users/{ids['Tom']}/username", json={"username": "mara"}).status_code == 400
    assert admin.patch(f"/api/users/{ids['Tom']}/username", json={"username": "Thomas"}).status_code == 200
    try:
        assert tom.get("/api/me").json()["username"] == "Thomas"
        [news] = tom.get("/api/activity").json()
        assert news["created_at"].endswith("Z")  # sonst zeigt der Browser die Uhrzeit falsch an
    finally:
        admin.patch(f"/api/users/{ids['Tom']}/username", json={"username": "Tom"})


def test_ueberweisung_aus_eigener_sicht(login, ids, db):
    from database import ActivityLog, _backfill_payment_log_messages
    tom, mara, lena = login("Tom"), login("Mara"), login("Lena")
    tom.post("/api/expenses", json={"cash": 68.02, "betreff": "x", "glaubiger_id": ids["Tom"], "schuldner_ids": [ids["Mara"]]})
    mara.post("/api/expenses/settle", json={"to_id": ids["Tom"]})
    shown = lambda client: next(e["message"] for e in client.get("/api/expenses/log").json() if e["action"] == "payment_reported")

    def check():
        assert shown(tom) == tom.get("/api/activity").json()[0]["message"] == "Mara hat dir 68,02 € überwiesen"
        assert shown(mara) == "Du hast Tom 68,02 € überwiesen"
        assert shown(lena) == "Mara hat Tom 68,02 € überwiesen"

    check()
    # Einträge mit den früheren Texten werden beim Start angeglichen
    for old in ("Mara hat gemeldet, Tom 68,02 € überwiesen zu haben", "Mara hat gemeldet, dir 68,02 € überwiesen zu haben"):
        db.query(ActivityLog).filter_by(action="payment_reported").update({"message": old})
        db.commit()
        _backfill_payment_log_messages()
        check()


def test_ueberweisung_zuruecknehmen(login, ids, sent):
    tom, mara = login("Tom"), login("Mara")
    tom.post("/api/expenses", json={"cash": 20, "betreff": "x", "glaubiger_id": ids["Tom"], "schuldner_ids": [ids["Mara"]]})
    mara.post("/api/expenses/settle", json={"to_id": ids["Tom"]})
    payment, expense = (next(e for e in mara.get("/api/expenses").json() if e["status"] == s) for s in ("getilgt", "offen"))
    for other in (tom, login("Smitty")):  # auch kein Admin
        answer = other.delete(f"/api/expenses/payment/{payment['id']}")
        assert answer.status_code == 403 and "sag Mara Bescheid" in answer.json()["error"]
    assert login().delete(f"/api/expenses/payment/{payment['id']}").status_code == 401
    assert mara.delete(f"/api/expenses/payment/{expense['id']}").status_code == 404  # eine Ausgabe geht so nicht weg
    assert mara.get("/api/expenses/open").json() == []
    sent.clear()
    assert mara.delete(f"/api/expenses/payment/{payment['id']}").status_code == 200
    assert sent == [("money", ["Tom"], "Überweisung zurückgenommen", "Mara hat 20,00 € an dich zurückgenommen")]
    assert [(s["from"], s["to"], s["amount"]) for s in mara.get("/api/expenses/open").json()] == [("Mara", "Tom", 20)]
    shown = lambda name: login(name).get("/api/expenses/log").json()[0]["message"]
    assert shown("Mara") == "Du hast die Überweisung von 20,00 € an Tom zurückgenommen"
    assert shown("Tom") == "Mara hat die Überweisung von 20,00 € an dich zurückgenommen"
    assert shown("Lena") == "Mara hat die Überweisung von 20,00 € an Tom zurückgenommen"
    assert mara.delete(f"/api/expenses/payment/{payment['id']}").status_code == 404


def test_geaenderte_ausgabe_meldet_sich_bei_beteiligten(login, ids, sent):
    mara = login("Mara")
    body = {"cash": 30, "betreff": "Pizza", "glaubiger_id": ids["Tom"], "schuldner_ids": [ids["Mara"], ids["Lena"], ids["Henning"]]}
    batch = mara.post("/api/expenses", json=body).json()["batch_id"]
    sent.clear()
    mara.patch(f"/api/expenses/batch/{batch}", json=body)
    assert not sent  # nichts geändert
    mara.patch(f"/api/expenses/batch/{batch}", json=body | {"cash": 40, "schuldner_ids": [ids["Mara"], ids["Lena"]]})
    assert {people[0]: text for _, people, _, text in sent} == {
        "Tom": "Mara hat die Ausgabe geändert, jetzt 40,00 €",
        "Lena": "Mara hat die Ausgabe geändert, dein Anteil: 20,00 € statt 10,00 €",
        "Henning": "Mara hat dich herausgenommen"}
    sent.clear()
    mara.delete(f"/api/expenses/batch/{batch}")
    assert sent == [("money", ["Lena", "Tom"], "Pizza", "Mara hat die Ausgabe über 40,00 € gelöscht")]


def test_iban(login):
    tom, mara = login("Tom"), login("Mara")
    save = lambda **data: tom.patch("/api/me/iban", json=data)
    seen = lambda: next((u["iban"], u["iban_name"]) for u in mara.get("/api/users").json() if u["username"] == "Tom")
    assert login().patch("/api/me/iban", json={"iban": ""}).status_code == 401
    try:
        assert save(iban="de89 3704 0044 0532 0130 00", name="  Tom   Beispiel ").status_code == 200
        assert seen() == ("DE89370400440532013000", "Tom Beispiel")
        # Zahlendreher, zu kurz, Unsinn: der alte Stand bleibt
        for bad in ("DE89370400440532010300", "DE8937040044053201300", "DE*9370400440532013000", "hallo"):
            assert save(iban=bad, name="x").status_code == 400, bad
        assert save(iban="DE89370400440532013000", name="x" * 71).status_code == 400
        assert seen() == ("DE89370400440532013000", "Tom Beispiel")
        assert mara.get("/api/me").json()["iban"] is None
        assert save(iban="GB82 WEST 1234 5698 7654 32").status_code == 200
    finally:
        assert save(iban="", name="Tom").status_code == 200
    assert seen() == (None, None)
