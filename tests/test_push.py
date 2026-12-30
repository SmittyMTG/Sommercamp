"""Echte Verschlüsselung, nur der Versand geht ins Leere statt zu Apple und Google."""
import base64
import json
import os
import time

import http_ece
import push
import pytest
import requests
from conftest import REAL_NOTIFY
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

b64 = lambda raw: base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


@pytest.fixture
def outbox(monkeypatch):
    box = []

    def post(url, data=None, headers=None, **_):
        box.append((url, data))
        answer = requests.Response()
        answer.status_code, answer._content = (410 if "weg" in url else 201), b""
        return answer
    monkeypatch.setattr(requests, "post", post)
    monkeypatch.setattr(push, "notify", REAL_NOTIFY)
    return box


def device(client, url):
    key, auth = ec.generate_private_key(ec.SECP256R1()), os.urandom(16)
    public = key.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
    return key, auth, client.post("/api/push/devices", json={"endpoint": url, "keys": {"p256dh": b64(public), "auth": b64(auth)}})


def wait(check):
    for _ in range(60):
        if check():
            return True
        time.sleep(0.05)
    return False


def test_verschluesselt_und_nur_an_die_richtigen(login, ids, outbox):
    key, auth, answer = device(login("Mara"), "https://fcm.googleapis.com/fcm/send/mara")
    assert answer.status_code == 200
    device(login("Lena"), "https://web.push.apple.com/lena")
    login("Tom").post("/api/expenses", json={"cash": 30, "betreff": "Eis", "glaubiger_id": ids["Tom"], "schuldner_ids": [ids["Tom"], ids["Mara"]]})
    assert wait(lambda: outbox)
    [(url, data)] = outbox
    assert url.endswith("/mara")
    assert json.loads(http_ece.decrypt(data, private_key=key, auth_secret=auth, version="aes128gcm"))["title"] == "Eis"


def test_abgeschaltet_heisst_abgeschaltet(login, db, ids, outbox):
    mara = login("Mara")
    device(mara, "https://fcm.googleapis.com/fcm/send/mara")
    mara.patch("/api/push", json={"money": False})
    push.notify(db, [ids["Mara"]], "money", "a", "b")
    push.notify(db, [ids["Mara"]], "event", "a", "b")
    assert wait(lambda: outbox)
    time.sleep(0.2)
    assert len(outbox) == 1


def test_tote_geraete_verschwinden(login, db, ids, outbox):
    device(login("Mara"), "https://web.push.apple.com/weg")
    push.notify(db, [ids["Mara"]], "event", "a", "b")
    assert wait(lambda: db.query(push.PushDevice).count() == 0)


def test_nur_echte_push_dienste(login):
    """Sonst könnte man den Server beliebige Adressen im Heimnetz ansprechen lassen."""
    assert device(login("Mara"), "https://192.168.1.1/x")[2].status_code == 400
