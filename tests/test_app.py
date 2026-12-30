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
