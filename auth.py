from fastapi import Depends, HTTPException, status, Request, Response
from fastapi.security import HTTPBasic, HTTPBasicCredentials
from sqlalchemy.orm import Session
from passlib.context import CryptContext
from database import SessionLocal, User, UserSession, get_db
from fastapi.responses import RedirectResponse
import secrets
import time

# Nach so vielen falschen Passwörtern ist ein Name kurz gesperrt, die App steht offen im Internet
MAX_FAILS, FAIL_WINDOW = 10, 600
_fails: dict[str, list[float]] = {}

# Password hashing
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

# Sessions werden nicht mehr im Prozessspeicher gehalten, sondern in der DB
# (siehe UserSession) — dadurch bleibt man auch über einen Server-Neustart
# hinweg eingeloggt, ein Gerät muss sich also wirklich nur einmal anmelden.
SESSION_COOKIE_MAX_AGE = 60 * 60 * 24 * 60  # 60 Tage

# Verify password
def verify_password(plain_password, hashed_password):
    return pwd_context.verify(plain_password, hashed_password)

# Get user by username
def get_user(db: Session, username: str):
    """Groß- und Kleinschreibung ist beim Anmelden egal, solange der Name eindeutig bleibt."""
    exact = db.query(User).filter(User.username == username).first()
    if exact:
        return exact
    wanted = username.strip().casefold()
    found = [u for u in db.query(User).all() if u.username.casefold() == wanted]
    return found[0] if len(found) == 1 else None

# Authenticate user
def authenticate_user(db: Session, username: str, password: str):
    """Die Person oder False. HTTPException 429, wenn es zu viele Fehlversuche gab."""
    name, now = username.strip().casefold()[:100], time.monotonic()
    recent = [t for t in _fails.get(name, []) if t > now - FAIL_WINDOW]
    if len(recent) >= MAX_FAILS:
        raise HTTPException(429, "Zu viele Versuche. Bitte in 10 Minuten noch einmal.")
    user = get_user(db, username)
    if not user or not verify_password(password, user.hashed_password):
        if len(_fails) > 1000:
            _fails.clear()
        _fails[name] = [*recent, now]
        return False
    _fails.pop(name, None)
    return user

# Login
def login(request: Request, response: Response, username: str, password: str, db: Session):
    user = authenticate_user(db, username, password)
    if not user:
        return False
    session_token = secrets.token_urlsafe(32)
    db.add(UserSession(token=session_token, username=user.username))
    db.commit()
    keep_cookie(request, response, session_token)
    return True


def keep_cookie(request: Request, response: Response, token: str) -> None:
    """Setzt das Cookie neu. Bei jedem Öffnen der App, damit sie nach 60 Tagen niemanden abmeldet."""
    response.set_cookie(
        key="session_token", value=token, httponly=True, max_age=SESSION_COOKIE_MAX_AGE,
        samesite="lax", secure=request.url.scheme == "https",
    )

# Logout
def logout(request: Request, response: Response):
    session_token = request.cookies.get("session_token")
    if session_token:
        db = SessionLocal()
        try:
            db.query(UserSession).filter(UserSession.token == session_token).delete()
            db.commit()
        finally:
            db.close()
    response.delete_cookie(key="session_token")

# Check session
def get_current_user(request: Request):
    session_token = request.cookies.get("session_token")
    if not session_token:
        return None
    db = SessionLocal()
    try:
        row = db.query(UserSession).filter(UserSession.token == session_token).first()
        return row.username if row else None
    finally:
        db.close()


def current_user(request: Request, db: Session = Depends(get_db)) -> User:
    """Für Depends(): die angemeldete Person oder 401."""
    username = get_current_user(request)
    user = db.query(User).filter(User.username == username).first() if username else None
    if not user:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "unauthorized")
    return user
