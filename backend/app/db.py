from sqlmodel import Session, SQLModel, create_engine, select

from .config import settings
from .models import User, Workspace

connect_args = {}
if settings.db_url.startswith("sqlite"):
    connect_args = {"check_same_thread": False}

engine = create_engine(settings.db_url, connect_args=connect_args)


def init_db() -> None:
    SQLModel.metadata.create_all(engine)
    _seed_demo()


def get_session() -> Session:
    return Session(engine)


def _seed_demo() -> None:
    """Seed one demo workspace (Kuzana) with one member per role."""
    with Session(engine) as s:
        existing = s.exec(select(Workspace)).first()
        if existing:
            return
        from .auth import hash_password

        ws = Workspace(name="Kuzana", tier="org", credit_balance=settings.free_tier_credits)
        s.add(ws)
        s.commit()
        s.refresh(ws)
        pw = hash_password(settings.demo_password)
        members = [
            User(workspace_id=ws.id, name="Ceez", email="ceez@kuzana.co", role="admin", password_hash=pw),
            User(workspace_id=ws.id, name="Felicity", email="felicity@kuzana.co", role="management", password_hash=pw),
            User(workspace_id=ws.id, name="Kyle", email="kyle@kuzana.co", role="member", password_hash=pw),
        ]
        for m in members:
            s.add(m)
        s.commit()
