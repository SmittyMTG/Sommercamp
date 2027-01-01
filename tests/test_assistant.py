"""Anmeldung und Werkzeuge des MCP-Servers, so wie Claude, ChatGPT und Codex ihn ansprechen."""
import base64
import hashlib
import json
import secrets
from datetime import datetime, timedelta
from urllib.parse import parse_qs, urlsplit

import assistant
import pytest

BASE = "https://app.test"
CLAUDE = "https://claude.ai/api/mcp/auth_callback"
APPS = [
    ("Claude", CLAUDE, "Claude"),
    ("ChatGPT", "https://chatgpt.com/connector_platform_oauth_redirect", "ChatGPT"),
    ("ChatGPT", "https://chatgpt.com/connector/oauth/abc123", "ChatGPT"),
    ("Codex", "http://127.0.0.1:41234/callback/xyz", "Codex"),
    ("Claude Code", "http://localhost:5555/callback", "Claude Code"),
    ("Claude", "https://chatgpt.com/x", "ChatGPT"),  # Webdienste dürfen sich nicht umbenennen
]


class Tool:
    """Ein KI-Tool, das sich wie ein echtes anmeldet und Werkzeuge aufruft."""
    def __init__(self, http, name="Claude", uri=CLAUDE):
        self.http, self.uri, self.key = http, uri, ""
        self.client = http.post("/oauth/register", json={"client_name": name, "redirect_uris": [uri]}).json()["client_id"]
        self.verifier = secrets.token_urlsafe(48)
        challenge = base64.urlsafe_b64encode(hashlib.sha256(self.verifier.encode()).digest()).rstrip(b"=").decode()
        self.ask = {"client_id": self.client, "redirect_uri": uri, "response_type": "code", "code_challenge": challenge,
                    "code_challenge_method": "S256", "state": 'a&b="<x>', "resource": BASE + "/mcp", "scope": "sommercamp"}

    def consent(self, **form):
        return self.http.post("/oauth/authorize", data={**self.ask, "decision": "yes", **form}, headers={"origin": BASE})

    def code(self):
        back = parse_qs(urlsplit(self.consent(username="Mara", password="test").headers["location"]).query)
        assert back["state"] == [self.ask["state"]] and back["iss"] == [BASE]
        return back["code"][0]

    def token(self, **form):
        return self.http.post("/oauth/token", data={"client_id": self.client, **form})

    def redeem(self, code, verifier=None):
        return self.token(grant_type="authorization_code", code=code, redirect_uri=self.uri, code_verifier=verifier or self.verifier)

    def connect(self):
        pair = self.redeem(self.code()).json()
        self.key = pair["access_token"]
        return pair

    def rpc(self, method, params=None, headers=None):
        return self.http.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}},
                              headers={"authorization": f"Bearer {self.key}", **(headers or {})})

    def call(self, name, /, **args):
        result = self.rpc("tools/call", {"name": name, "arguments": args}).json()["result"]
        text = result["content"][0]["text"]
        return f"Fehler: {text}" if result["isError"] else json.loads(text)


@pytest.fixture
def tool(login):
    tool = Tool(login())
    tool.pair = tool.connect()
    return tool


# ---------- Anmeldung ----------

def test_wegweiser(login):
    http = login()
    answer = http.post("/mcp", json={})
    assert answer.status_code == 401
    assert f"{BASE}/.well-known/oauth-protected-resource/mcp" in answer.headers["www-authenticate"]
    assert http.get("/.well-known/oauth-protected-resource/mcp").json()["resource"] == BASE + "/mcp"
    server = http.get("/.well-known/oauth-authorization-server").json()
    # Ohne diese Angaben lehnen ChatGPT und Codex den Server ab
    assert server["issuer"] == BASE and server["code_challenge_methods_supported"] == ["S256"]
    assert server["registration_endpoint"] and server["authorization_response_iss_parameter_supported"] is True


@pytest.mark.parametrize("name,uri,shown", APPS)
def test_apps_verbinden_sich(login, name, uri, shown):
    tool = Tool(login(), name, uri)
    assert f"<h2>{shown} verbinden</h2>" in tool.http.get("/oauth/authorize", params=tool.ask).text
    tool.connect()
    assert tool.call("get_overview")["ich"] == "Mara"
    assert [c["app"] for c in login("Mara").get("/api/assistants").json()["connected"]] == [shown]


@pytest.mark.parametrize("uri", [
    "https://evil.com/cb", "http://claude.ai/x", "https://claude.ai.evil.com/x", "https://claude.ai@evil.com/",
    "javascript:alert(1)", "https://claude.ai:8443/x", "http://127.0.0.1.evil.com/", "http://192.168.1.5/cb"])
def test_fremde_ziele_abgelehnt(login, uri):
    assert login().post("/oauth/register", json={"redirect_uris": [uri]}).status_code == 400


def test_anderer_port_auf_dem_eigenen_rechner(login):
    tool = Tool(login(), "Codex", "http://127.0.0.1/callback")
    tool.uri = tool.ask["redirect_uri"] = "http://127.0.0.1:50123/callback"
    assert tool.connect()["access_token"]


def test_zustimmungsseite_ist_sicher(login):
    tool = Tool(login())
    page = tool.http.get("/oauth/authorize", params=tool.ask)
    assert "<x>" not in page.text and page.headers["x-frame-options"] == "DENY"
    assert tool.http.get("/oauth/authorize", params=tool.ask | {"redirect_uri": "https://evil.com"}).status_code == 400
    assert "error=invalid_request" in tool.http.get("/oauth/authorize", params=tool.ask | {"code_challenge": ""}).headers["location"]
    assert tool.consent(username="Mara", password="falsch").status_code == 401
    assert tool.consent().status_code == 401
    assert "error=access_denied" in tool.consent(decision="no").headers["location"]
    assert tool.http.post("/oauth/authorize", data=tool.ask, headers={"origin": "https://evil.com"}).status_code == 403


def test_code_gilt_einmal_und_nur_mit_pkce(login):
    tool = Tool(login())
    assert tool.redeem(tool.code(), "x" * 50).status_code == 400
    code = tool.code()
    assert tool.redeem(code).status_code == 200
    assert tool.redeem(code).status_code == 400


def test_erneuern_und_diebstahlschutz(tool, db):
    renew = lambda: tool.token(grant_type="refresh_token", refresh_token=tool.pair["refresh_token"])
    tool.key = renew().json()["access_token"]
    assert renew().status_code == 200  # Antwort verloren gegangen, zweiter Versuch
    db.query(assistant.OAuthToken).filter(assistant.OAuthToken.replaced_at.isnot(None)).update({"replaced_at": datetime.utcnow() - timedelta(minutes=5)})
    db.commit()
    assert renew().status_code == 400
    assert tool.rpc("ping").status_code == 401


def test_zugang_laeuft_ab(tool, db):
    db.query(assistant.OAuthToken).update({"created_at": datetime.utcnow() - timedelta(hours=2)})
    db.commit()
    assert tool.rpc("ping").status_code == 401


def test_nur_die_eigene_verbindung_trennen(tool, login):
    grant = login("Mara").get("/api/assistants").json()["connected"][0]["id"]
    login("Tom").delete(f"/api/assistants/{grant}")
    assert tool.rpc("ping").status_code == 200
    login("Mara").delete(f"/api/assistants/{grant}")
    assert tool.rpc("ping").status_code == 401


def test_schluessel_fuer_andere_tools(tool, login, db):
    tom = login("Tom")
    tool.key = tom.post("/api/assistants/key", json={"name": " Cursor "}).json()["key"]
    assert tool.call("get_overview")["ich"] == "Tom"
    # Läuft nicht ab, auch nicht wenn jemand anderes sich neu verbindet
    db.query(assistant.OAuthToken).update({"created_at": datetime.utcnow() - timedelta(days=200)})
    db.commit()
    Tool(login()).connect()
    assert tool.rpc("ping").status_code == 200
    [row] = tom.get("/api/assistants").json()["connected"]
    assert row["app"] == "Cursor" and "key" not in row
    tom.delete(f"/api/assistants/{row['id']}")
    assert tool.rpc("ping").status_code == 401
    assert login().post("/api/assistants/key", json={}).status_code == 401


# ---------- Protokoll ----------

def test_beide_fassungen(tool):
    old = tool.rpc("initialize", {"protocolVersion": "2025-06-18"}).json()["result"]
    assert old["protocolVersion"] == "2025-06-18"
    meta = {"_meta": {"io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {}}}
    head = lambda method: {"mcp-protocol-version": "2026-07-28", "mcp-method": method}
    assert "2026-07-28" in tool.rpc("server/discover", meta, head("server/discover")).json()["result"]["supportedVersions"]
    tools = tool.rpc("tools/list", meta, head("tools/list")).json()["result"]["tools"]
    # Ohne readOnlyHint behandelt ChatGPT auch Lesen als Änderung
    assert {t["name"] for t in tools if t["annotations"]["readOnlyHint"]} == {"get_overview", "list_events", "list_busy", "list_tasks", "list_task_lists", "list_polls", "list_expenses", "get_history"}
    assert tool.rpc("tools/list", meta, head("tools/call")).json()["error"]["code"] == -32020
    assert tool.rpc("foo", meta, head("foo")).status_code == 404


@pytest.mark.parametrize("body", ["[]", '"x"', "[" * 60000, "1" * 200000, '{"jsonrpc":"2.0","id":1,"method":5}'])
def test_unsinn(tool, body):
    assert tool.http.post("/mcp", content=body, headers={"authorization": f"Bearer {tool.key}"}).status_code in (202, 400)


# ---------- Werkzeuge ----------

def test_termin(tool, sent):
    event = tool.call("create_event", title="Kino", start="2027-02-05T20:00", people=["Tom", "smitty"])
    assert sent == [("event", ["Smitty", "Tom"], "Kino", "Mara lädt dich ein: Fr, 5.2. um 20:00")]
    tool.call("update_event", id=event["id"], start="2027-02-06T21:00")
    [found] = tool.call("list_events", **{"from": "2027-02-01"})
    assert (found["start"], found["end"]) == ("2027-02-06T21:00", "2027-02-06T23:00")
    assert tool.call("delete_event", id=event["id"]) == {"geloescht": True}


def test_privater_termin(tool, login, sent):
    """Ohne people privat: Die anderen erfahren über ihr KI-Tool nur, dass die Zeit belegt ist."""
    event = tool.call("create_event", title="Zahnarzt", start="2028-04-05T10:00")
    assert not sent
    day = {"from": "2028-04-05", "to": "2028-04-05"}
    [mine] = tool.call("list_events", **day)
    assert mine["dabei"] == ["Mara"] and not mine["fuer_alle_sichtbar"] and tool.call("list_busy", **day) == []
    tom = login("Tom")
    hidden = tom.post("/api/events", json={"title": "Geheim", "start": "2028-04-05T15:00"}).json()["id"]
    assert tool.call("list_busy", **day) == [{"name": "Tom", "start": "2028-04-05T15:00", "end": "2028-04-05T17:00", "all_day": False}]
    assert len(tool.call("list_events", **day)) == 1
    assert "gibt es nicht" in tool.call("update_event", id=hidden, title="X") and "gibt es nicht" in tool.call("delete_event", id=hidden)
    tool.call("update_event", id=event["id"], shared=True)
    assert [e["title"] for e in tom.get("/api/events").json() if e["id"] == event["id"]] == ["Zahnarzt"]
    tool.call("delete_event", id=event["id"])
    tom.delete(f"/api/events/{hidden}")


def test_umfrage(tool, sent):
    poll = tool.call("create_poll", question="Budget?", answers=["50 €", "100 €"])
    assert sent[0][0] == "poll"
    assert "steht nicht zur Wahl" in tool.call("vote", id=poll["id"], answers=["7"])
    tool.call("vote", id=poll["id"], answers=["100 €"])
    assert tool.call("list_polls")[0]["answers"][1]["voters"] == ["Mara"]


def test_geld(tool):
    assert tool.call("add_expense", title="Pizza", amount=30, people=["Tom", "ich", "Lena"])["anteile"] == {"Tom": 10, "Mara": 10, "Lena": 10}
    assert {(d["von"], d["euro"]) for d in tool.call("list_expenses")["offene_zahlungen"]} == {("Tom", 10), ("Lena", 10)}
    tool.call("add_expense", title="Bier", amount=40, people=["Mara"], paid_by="Tom")
    assert tool.call("record_payment", to="Tom")["euro"] == 20


def as_user(tool, login, name):
    """Dasselbe KI-Tool, aber mit dem Schlüssel einer anderen Person."""
    tool.key = login(name).post("/api/assistants/key", json={"name": "Test"}).json()["key"]
    return tool


def test_ueberweisung_zuruecknehmen(tool, login):
    tool.call("add_expense", title="Bier", amount=40, people=["Mara"], paid_by="Tom")
    tool.call("record_payment", to="Tom")
    payment = next(e for e in tool.call("list_expenses")["ausgaben"] if e["art"] == "Rückzahlung")["id"]
    as_user(tool, login, "Smitty")
    assert "sag Mara Bescheid" in tool.call("delete_payment", id=payment)
    as_user(tool, login, "Mara")
    assert tool.call("delete_payment", id=payment) == {"zurueckgenommen": True}
    assert tool.call("list_expenses")["offene_zahlungen"] == [{"von": "Mara", "an": "Tom", "euro": 40}]


def test_ausgabe_aendern_und_loeschen(tool, login):
    made = tool.call("add_expense", title="Pizza", amount=30, people=["Tom", "ich", "Lena"], fixed={"Tom": 20})
    assert made["anteile"] == {"Tom": 20, "Mara": 5, "Lena": 5}
    assert tool.call("list_expenses")["ausgaben"][0]["id"] == made["id"]
    # Der feste Anteil bleibt, wenn nur die Summe anders ist
    assert tool.call("update_expense", id=made["id"], amount=40)["anteile"] == {"Tom": 20, "Mara": 10, "Lena": 10}
    assert tool.call("update_expense", id=made["id"], people=["ich", "Lena"])["anteile"] == {"Mara": 20, "Lena": 20}
    assert "Mara hat" in tool.call("get_history")[0]["was"]
    as_user(tool, login, "Tom")
    assert "nur deine eigenen" in tool.call("update_expense", id=made["id"], amount=1)
    assert "nur deine eigenen" in tool.call("delete_expense", id=made["id"])
    as_user(tool, login, "Smitty")
    assert tool.call("delete_expense", id=made["id"]) == {"geloescht": True}
    assert "gibt es nicht" in tool.call("update_expense", id=made["id"], amount=1)


def test_umfrage_nachtragen_beenden_loeschen(tool, login, sent):
    answers = [{"text": "Ja", "voters": ["Tom", "ich"]}, {"text": "Nein"}]
    poll = tool.call("import_poll", question="Zelt?", date="2026-05-01", answers=answers)
    assert not sent and tool.call("list_polls")[0]["answers"][0]["voters"] == ["Mara", "Tom"]
    as_user(tool, login, "Tom")
    assert "Fehler" in tool.call("close_poll", id=poll["id"]) and "Fehler" in tool.call("delete_poll", id=poll["id"])
    as_user(tool, login, "Mara")
    assert tool.call("close_poll", id=poll["id"]) == {"beendet": True} and tool.call("list_polls") == []
    assert tool.call("close_poll", id=poll["id"], closed=False) == {"beendet": False}
    assert tool.call("delete_poll", id=poll["id"]) == {"geloescht": True}


def test_aufgaben(tool, login, sent):
    shared = tool.call("create_task", title="Zelt", people=["Tom"], due="2027-07-09")["id"]
    secret = tool.call("create_task", title="Geschenk", private=True)["id"]
    assert [s[:3] for s in sent] == [("task", ["Tom"], "Zelt")]
    assert [t["id"] for t in tool.call("get_overview")["meine_aufgaben"]] == [secret]
    tool.call("update_task", id=shared, title="Großes Zelt")
    assert tool.call("list_tasks")[0] | {"id": 0} == {"id": 0, "title": "Großes Zelt", "due": "2027-07-09", "remind_at": None, "private": False, "creator": "Mara", "done": False, "people": ["Tom"]}
    tool.call("update_task", id=shared, due="")
    as_user(tool, login, "Tom")
    assert [(t["id"], t["due"]) for t in tool.call("list_tasks")] == [(shared, None)]
    assert "gibt es nicht" in tool.call("complete_task", id=secret) and "Fehler" in tool.call("delete_task", id=shared)
    assert tool.call("complete_task", id=shared) == {"erledigt": True} and tool.call("list_tasks") == []
    assert tool.call("list_tasks", include_done=True)[0]["erledigt_von"] == "Tom"
    assert tool.call("take_task", id=shared, mine=False) == {"uebernommen": False}
    assert tool.call("list_tasks", include_done=True) == []  # abgegeben, also wieder nur bei Mara


def test_listen(tool, login, sent):
    shop = tool.call("create_task_list", name="Einkaufen", people=["Tom"])["id"]
    assert [s[1] for s in sent] == [["Tom"]]
    coal = tool.call("create_task", title="Kohle", list="einkaufen")["id"]
    assert "gibt es nicht" in tool.call("create_task", title="x", list="Baumarkt")
    assert "Leute aus der Liste" in tool.call("create_task", title="x", list="Einkaufen", people=["Lena"])
    assert tool.call("list_task_lists") == [{"id": shop, "name": "Einkaufen", "creator": "Mara", "people": ["Mara", "Tom"], "offen": 1}]
    assert [(t["title"], t["liste"], t["people"]) for t in tool.call("list_tasks", list="Einkaufen")] == [("Kohle", "Einkaufen", ["Mara"])]
    # Heraus aus der Liste wird sie privat, nicht für alle sichtbar
    tool.call("update_task", id=coal, list="")
    assert tool.call("list_tasks")[0]["private"] and login("Tom").get("/api/tasks").json() == []
    tool.call("update_task", id=coal, list="Einkaufen")
    assert tool.call("list_tasks")[0]["people"] == ["Mara"]
    tool.call("update_task_list", id=shop, name="Grillen")
    assert login("Tom").get("/api/tasks").json()[0]["list"] == "Grillen"
    as_user(tool, login, "Tom")
    assert "Fehler" in tool.call("delete_task_list", id=shop)
    as_user(tool, login, "Mara")
    assert tool.call("delete_task_list", id=shop) == {"geloescht": True} and tool.call("list_tasks") == []


def test_aufgabe_ist_ohne_angabe_privat(tool):
    task = lambda i: next(t for t in tool.call("list_tasks") if t["id"] == i)
    mine = tool.call("create_task", title="Pass", remind_at="2099-07-08T18:30")["id"]
    assert (task(mine)["private"], task(mine)["remind_at"]) == (True, "2099-07-08T18:30")
    assert task(tool.call("create_task", title="Leer", people=[])["id"])["private"]
    assert not task(tool.call("create_task", title="Wer will", private=False)["id"])["private"]
    tool.call("update_task", id=mine, people=["Tom"])
    assert (task(mine)["private"], task(mine)["people"], task(mine)["remind_at"]) == (False, ["Tom"], "2099-07-08T18:30")
    tool.call("update_task", id=mine, people=["ich"], remind_at="")
    assert (task(mine)["private"], task(mine)["remind_at"]) == (True, None)


def test_eigenes_profil(tool, login):
    mara = login("Mara")
    assert tool.call("set_color", color="#12AB34") == {"farbe": "#12ab34"}
    assert "Nur Admins" in tool.call("set_color", color="#12ab34", person="Tom")
    assert "stimmt nicht" in tool.call("set_iban", iban="DE00 1234")
    assert tool.call("set_iban", iban="DE89 3704 0044 0532 0130 00", name="Mara M") == {"hinterlegt": True}
    # Die IBAN selbst geht nie an ein KI-Tool zurück
    assert "0532" not in json.dumps([tool.call("get_overview"), tool.call("list_expenses"), tool.call("get_history")])
    assert tool.call("set_notifications", money=False)["money"] is False
    assert mara.get("/api/push").json()["kinds"]["money"] is False
    tool.call("set_notifications", money=True)  # die Leute sind für alle Tests dieselben
    tool.call("set_iban", iban="")


def test_admin_werkzeuge(tool, login):
    names = lambda: {t["name"] for t in tool.rpc("tools/list").json()["result"]["tools"]}
    assert "rename_person" not in names() and tool.call("get_overview")["admin"] is False
    # Auch wer den Namen des Werkzeugs kennt, kommt nicht weiter
    assert "Nur Admins" in tool.call("rename_person", person="Tom", name="Tim")
    as_user(tool, login, "Smitty")
    assert "rename_person" in names() and tool.call("get_overview")["admin"] is True
    assert tool.call("rename_person", person="Tom", name="Tim") == {"name": "Tim"}
    tool.call("rename_person", person="Tim", name="Tom")  # die Leute sind für alle Tests dieselben


@pytest.mark.parametrize("name,args,reason", [
    ("create_event", {"title": "X"}, "Es fehlt: start"), ("create_event", {"title": "X", "start": "gestern"}, "start"),
    ("create_event", {"title": "X", "start": "2027-02-05T20:00", "people": ["Bob"]}, "„Bob“ gibt es nicht"),
    ("answer_event", {"id": 1, "coming": "ja"}, "falschen Typ"), ("add_expense", {"title": "X", "amount": -3, "people": ["alle"]}, ""),
    ("add_expense", {"title": "X", "amount": 3, "people": ["alle"], "fixed": {"Tom": "viel"}}, "Tom hat den falschen Typ"),
    ("import_poll", {"question": "X", "date": "2026-05-01", "answers": ["Ja", "Nein"]}, "falschen Typ"),
    ("import_poll", {"question": "X", "date": "2026-05-01", "answers": [{"voters": []}, {"text": "Ja"}]}, "Es fehlt: text"),
    ("create_poll", {"question": "X", "answers": ["Ja", 3]}, "falschen Typ")])
def test_verstaendliche_fehler(tool, name, args, reason):
    answer = tool.call(name, **args)
    assert isinstance(answer, str) and reason in answer
