"""Benachrichtigungen aufs Handy (Web Push).

notify() ist der einzige Einstieg für den Rest der App: Er sucht die Geräte der
gewünschten Personen heraus, beachtet deren Schalter und verschickt im Hintergrund,
damit niemand auf die Push-Dienste von Apple und Google wartet.

Die Schlüssel entstehen beim ersten Start neben der Datenbank und dürfen danach nicht
mehr wechseln: Alle Anmeldungen hängen daran.
"""
import base64
import json
import logging
import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from urllib.parse import urlsplit

from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from py_vapid import Vapid02
from pydantic import BaseModel
from pywebpush import WebPushException, webpush
from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Session

from auth import current_user
from database import Base, SessionLocal, User, get_db

log = logging.getLogger("uvicorn.error")
BASE_DIR = Path(__file__).resolve().parent
KEY_FILE = BASE_DIR / "vapid_private.pem"
# Öffentliche Adresse der App, für die Push-Dienste zugleich die Kontaktangabe.
BASE_URL = os.environ.get("APP_URL", "https://webapp.lonk-slowworm.ts.net").rstrip("/")

KINDS = ("poll", "event", "task", "money", "reminder")

# Die Adresse eines Geräts kommt aus dessen Browser. Nur die bekannten Dienste
# zulassen, sonst könnte man den Server beliebige Adressen aufrufen lassen.
PUSH_HOSTS = (".googleapis.com", ".push.apple.com", ".push.services.mozilla.com", ".notify.windows.com")


class PushDevice(Base):
    __tablename__ = "push_devices"
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    endpoint = Column(Text, nullable=False, unique=True)
    p256dh = Column(String, nullable=False)
    auth = Column(String, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)


def _load_key() -> Vapid02:
    if not KEY_FILE.exists():
        vapid = Vapid02()
        vapid.generate_keys()
        KEY_FILE.touch(mode=0o600)
        vapid.save_key(str(KEY_FILE))
    return Vapid02.from_file(str(KEY_FILE))


_key = _load_key()
PUBLIC_KEY = base64.urlsafe_b64encode(
    _key.public_key.public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
).rstrip(b"=").decode()

_pool = ThreadPoolExecutor(max_workers=4, thread_name_prefix="push")


def _send(device_id: int, subscription: dict, payload: str) -> None:
    try:
        webpush(
            subscription_info=subscription,
            data=payload,
            vapid_private_key=_key,
            vapid_claims={"sub": BASE_URL},
            ttl=60 * 60 * 24,
            timeout=10,
        )
    except WebPushException as err:
        status = err.response.status_code if err.response is not None else None
        if status in (404, 410):  # App gelöscht oder Erlaubnis entzogen
            with SessionLocal() as db:
                db.query(PushDevice).filter(PushDevice.id == device_id).delete()
                db.commit()
        else:
            log.warning("Push an Gerät %s abgelehnt: %s", device_id, status)
    except Exception as err:
        log.warning("Push an Gerät %s fehlgeschlagen: %s", device_id, type(err).__name__)


def muted_kinds(user: User) -> set[str]:
    return set((user.notify_off or "").split(",")) & set(KINDS)


def notify(db: Session, user_ids, kind: str, title: str, body: str, screen: str = "home", tag: str = "") -> int:
    """Meldung an Personen. screen = Ansicht, die ein Tipp darauf öffnet; gleiche
    tags ersetzen einander. Liefert die Zahl der angeschriebenen Geräte."""
    wanted = [
        u.id for u in db.query(User).filter(User.id.in_(set(user_ids))).all() if kind not in muted_kinds(u)
    ]
    payload = json.dumps({"title": title, "body": body, "screen": screen, "tag": tag}, ensure_ascii=False)
    devices = db.query(PushDevice).filter(PushDevice.user_id.in_(wanted)).all()
    for d in devices:
        _pool.submit(_send, d.id, {"endpoint": d.endpoint, "keys": {"p256dh": d.p256dh, "auth": d.auth}}, payload)
    return len(devices)


router = APIRouter()


# Aus der Wurzel ausgeliefert: Ein Service Worker darf nur Seiten unterhalb seines
# eigenen Pfads betreuen.
@router.get("/sw.js", include_in_schema=False)
def service_worker():
    return FileResponse(
        BASE_DIR / "static" / "sw.js",
        media_type="application/javascript",
        headers={"Cache-Control": "no-cache"},
    )


class Keys(BaseModel):
    p256dh: str
    auth: str


class Subscription(BaseModel):
    endpoint: str
    keys: Keys


class Endpoint(BaseModel):
    endpoint: str


@router.get("/api/push")
def push_state(me: User = Depends(current_user)):
    off = muted_kinds(me)
    return {"key": PUBLIC_KEY, "kinds": {k: k not in off for k in KINDS}}


@router.patch("/api/push")
def patch_kinds(kinds: dict[str, bool], me: User = Depends(current_user), db: Session = Depends(get_db)):
    return set_kinds(db, me, kinds)


def set_kinds(db: Session, me: User, kinds: dict[str, bool]) -> dict:
    off = muted_kinds(me)
    for kind, on in kinds.items():
        if kind in KINDS:
            off = off - {kind} if on else off | {kind}
    me.notify_off = ",".join(sorted(off))
    db.commit()
    return {"kinds": {k: k not in off for k in KINDS}}


@router.post("/api/push/devices")
def add_device(sub: Subscription, me: User = Depends(current_user), db: Session = Depends(get_db)):
    url = urlsplit(sub.endpoint)
    if url.scheme != "https" or not (url.hostname or "").endswith(PUSH_HOSTS):
        raise HTTPException(400, "Dieser Browser wird nicht unterstützt")
    device = db.query(PushDevice).filter(PushDevice.endpoint == sub.endpoint).first()
    fresh = device is None or device.user_id != me.id
    if device is None:
        device = PushDevice(endpoint=sub.endpoint)
        db.add(device)
    device.user_id, device.p256dh, device.auth = me.id, sub.keys.p256dh, sub.keys.auth
    db.commit()
    return {"ok": True, "new": fresh}


@router.post("/api/push/devices/remove")
def remove_device(sub: Endpoint, me: User = Depends(current_user), db: Session = Depends(get_db)):
    db.query(PushDevice).filter(PushDevice.endpoint == sub.endpoint, PushDevice.user_id == me.id).delete()
    db.commit()
    return {"ok": True}


@router.post("/api/push/test")
def push_test(me: User = Depends(current_user), db: Session = Depends(get_db)):
    devices = db.query(PushDevice).filter(PushDevice.user_id == me.id).all()
    payload = json.dumps({"title": "Sommercamp", "body": "Benachrichtigungen sind an.", "screen": "home", "tag": "test"})
    for d in devices:
        _pool.submit(_send, d.id, {"endpoint": d.endpoint, "keys": {"p256dh": d.p256dh, "auth": d.auth}}, payload)
    return {"devices": len(devices)}
