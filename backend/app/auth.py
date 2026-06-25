"""Authentication: bcrypt password hashing + JWT bearer tokens."""
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from fastapi import Header, HTTPException
from sqlmodel import select

from .config import settings
from .db import get_session
from .models import User, AgentApiKey


# --------------------------------------------------------------- passwords ---
def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


def verify_password(password: str, hashed: str) -> bool:
    if not hashed:
        return False
    return bcrypt.checkpw(password.encode(), hashed.encode())


# ------------------------------------------------------------------ tokens ---
def create_token(user_id: int) -> str:
    exp = datetime.now(timezone.utc) + timedelta(hours=settings.jwt_expire_hours)
    return jwt.encode({"sub": str(user_id), "exp": exp}, settings.jwt_secret, algorithm="HS256")


def _user_id_from_token(token: str) -> int:
    try:
        payload = jwt.decode(token, settings.jwt_secret, algorithms=["HS256"])
        return int(payload["sub"])
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid or expired session.")


def current_user(authorization: str | None = Header(default=None)) -> User:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Not authenticated.")
    token = authorization.split(" ", 1)[1]
    
    if settings.sync_token and token == settings.sync_token:
        with get_session() as s:
            user = s.exec(select(User).where(User.role == "admin")).first()
            if not user:
                user = s.get(User, 1)
            if user:
                user._agent_scopes = ["read", "write", "admin"]
                return user
            raise HTTPException(status_code=401, detail="No valid admin user found for sync.")

    if token.startswith("kuzana_"):
        import hashlib
        key_hash = hashlib.sha256(token.encode()).hexdigest()
        with get_session() as s:
            agent_key = s.exec(
                select(AgentApiKey).where(AgentApiKey.key_hash == key_hash, AgentApiKey.is_active == True)
            ).first()
            if not agent_key:
                raise HTTPException(status_code=401, detail="Invalid or inactive API Key.")
            
            user = s.get(User, agent_key.user_id)
            if user is None:
                raise HTTPException(status_code=401, detail="Agent user no longer exists.")
            if user.status == "suspended":
                raise HTTPException(status_code=403, detail="Agent user has been suspended.")
            if user.status == "pending_approval":
                raise HTTPException(status_code=403, detail="Agent user is pending approval.")
            
            user._agent_scopes = [sc.strip() for sc in agent_key.scopes.split(",") if sc.strip()]
            return user

    user_id = _user_id_from_token(token)
    with get_session() as s:
        user = s.get(User, user_id)
        if user is None:
            raise HTTPException(status_code=401, detail="User no longer exists.")
        if user.status == "suspended":
            raise HTTPException(status_code=403, detail="Your account has been suspended.")
        if user.status == "pending_approval":
            raise HTTPException(status_code=403, detail="Your account is pending approval.")
        return user


def check_agent_scope(user: User, required_scope: str) -> None:
    """Verifies that if the user is an agent, they have the required scope."""
    agent_scopes = getattr(user, "_agent_scopes", None)
    if agent_scopes is not None:
        if required_scope not in agent_scopes and "admin" not in agent_scopes:
            raise HTTPException(
                status_code=403,
                detail=f"Agent API key lacks the required '{required_scope}' scope."
            )



def allowed_visibilities(user: User) -> list[str]:
    """Which doc visibilities this user's role may retrieve."""
    if user.role in ("admin", "management"):
        return ["workspace", "management", "private"]
    return ["workspace", "private"]
