from sqlmodel import Session, SQLModel, create_engine, select
from sqlalchemy import text

from .config import settings
from .models import (
    User,
    Workspace,
    Document,
    Transaction,
    Usage,
    ChatMessage,
    VectorStoreState,
    DocumentLink,
    AgentApiKey,
    WebhookSubscription,
    TierConfig,
    DocumentChunk,
    Department,
    TallyIntegrationConfig,
    TallySubmissionLog,
    MetaIntegrationConfig,
    MetaLeadLog,
    ClientDeployment,
)



connect_args = {}
engine_kwargs = {}
if settings.db_url.startswith("sqlite"):
    connect_args = {"check_same_thread": False}
else:
    if "sslmode" not in settings.db_url.lower():
        connect_args["sslmode"] = "require"
    engine_kwargs = {
        "pool_size": 20,
        "max_overflow": 10,
        "pool_recycle": 3600,
        "pool_pre_ping": True
    }

engine = create_engine(settings.db_url, connect_args=connect_args, **engine_kwargs)


def init_db() -> None:
    if engine.dialect.name == "postgresql":
        with Session(engine) as s:
            try:
                s.execute(text("CREATE EXTENSION IF NOT EXISTS vector;"))
                s.commit()
            except Exception as e:
                print(f"[DB] Note on pgvector extension: {e}")
                s.rollback()

    SQLModel.metadata.create_all(engine)
    
    # Run manual migrations on SQLite for dynamic columns
    with Session(engine) as s:
        # Check workspace.allowed_domains
        try:
            s.execute(text("SELECT allowed_domains FROM workspace LIMIT 1"))
        except Exception:
            s.rollback()
            try:
                s.execute(text("ALTER TABLE workspace ADD COLUMN allowed_domains VARCHAR(255) DEFAULT ''"))
                s.commit()
            except Exception as e:
                print(f"Migration error allowed_domains: {e}")
                s.rollback()

        # Check workspace.is_active
        try:
            s.execute(text("SELECT is_active FROM workspace LIMIT 1"))
        except Exception:
            s.rollback()
            try:
                s.execute(text("ALTER TABLE workspace ADD COLUMN is_active BOOLEAN DEFAULT TRUE"))
                s.commit()
            except Exception as e:
                print(f"Migration error is_active: {e}")
                s.rollback()

        # Check user.status
        try:
            s.execute(text('SELECT status FROM "user" LIMIT 1'))
        except Exception:
            s.rollback()
            try:
                s.execute(text('ALTER TABLE "user" ADD COLUMN status VARCHAR(50) DEFAULT \'active\''))
                s.commit()
            except Exception as e:
                print(f"Migration error status: {e}")
                s.rollback()

        # Check document.content
        try:
            s.execute(text("SELECT content FROM document LIMIT 1"))
        except Exception:
            try:
                s.execute(text("ALTER TABLE document ADD COLUMN content TEXT DEFAULT ''"))
                s.commit()
            except Exception as e:
                print(f"Migration error content: {e}")
                s.rollback()

        # Check document.content_hash
        try:
            s.execute(text("SELECT content_hash FROM document LIMIT 1"))
        except Exception:
            s.rollback()
            try:
                s.execute(text("ALTER TABLE document ADD COLUMN content_hash VARCHAR(64) DEFAULT ''"))
                s.commit()
            except Exception as e:
                print(f"Migration error content_hash: {e}")
                s.rollback()

        # Check document_chunk.parent_text
        try:
            s.execute(text("SELECT parent_text FROM document_chunk LIMIT 1"))
        except Exception:
            s.rollback()
            try:
                s.execute(text("ALTER TABLE document_chunk ADD COLUMN parent_text TEXT DEFAULT ''"))
                s.commit()
            except Exception as e:
                print(f"Migration error parent_text: {e}")
                s.rollback()

        # Check chatmessage.thread_id
        try:
            s.execute(text("SELECT thread_id FROM chatmessage LIMIT 1"))
        except Exception:
            s.rollback()
            try:
                s.execute(text("ALTER TABLE chatmessage ADD COLUMN thread_id VARCHAR(255) DEFAULT NULL"))
                s.commit()
            except Exception as e:
                print(f"Migration error thread_id: {e}")
                s.rollback()

        # Check workspace.monthly_query_limit
        try:
            s.execute(text("SELECT monthly_query_limit FROM workspace LIMIT 1"))
        except Exception:
            s.rollback()
            try:
                s.execute(text("ALTER TABLE workspace ADD COLUMN monthly_query_limit INTEGER DEFAULT 20"))
                s.commit()
            except Exception as e:
                print(f"Migration error monthly_query_limit: {e}")
                s.rollback()

        # Check workspace.max_users
        try:
            s.execute(text("SELECT max_users FROM workspace LIMIT 1"))
        except Exception:
            s.rollback()
            try:
                s.execute(text("ALTER TABLE workspace ADD COLUMN max_users INTEGER DEFAULT 5"))
                s.commit()
            except Exception as e:
                print(f"Migration error max_users: {e}")
                s.rollback()

        # Check workspace.billing_cycle_start
        try:
            s.execute(text("SELECT billing_cycle_start FROM workspace LIMIT 1"))
        except Exception:
            s.rollback()
            try:
                s.execute(text("ALTER TABLE workspace ADD COLUMN billing_cycle_start TIMESTAMP DEFAULT CURRENT_TIMESTAMP"))
                s.commit()
            except Exception as e:
                print(f"Migration error billing_cycle_start: {e}")
                s.rollback()

        # Check workspace.billing_cycle_end
        try:
            s.execute(text("SELECT billing_cycle_end FROM workspace LIMIT 1"))
        except Exception:
            s.rollback()
            try:
                s.execute(text("ALTER TABLE workspace ADD COLUMN billing_cycle_end TIMESTAMP DEFAULT CURRENT_TIMESTAMP"))
                s.commit()
            except Exception as e:
                print(f"Migration error billing_cycle_end: {e}")
                s.rollback()

        # Check user.department_id
        try:
            s.execute(text('SELECT department_id FROM "user" LIMIT 1'))
        except Exception:
            s.rollback()
            try:
                s.execute(text('ALTER TABLE "user" ADD COLUMN department_id INTEGER DEFAULT NULL'))
                s.commit()
            except Exception as e:
                print(f"Migration error user.department_id: {e}")
                s.rollback()

        # Check document.department_id
        try:
            s.execute(text("SELECT department_id FROM document LIMIT 1"))
        except Exception:
            s.rollback()
            try:
                s.execute(text("ALTER TABLE document ADD COLUMN department_id INTEGER DEFAULT NULL"))
                s.commit()
            except Exception as e:
                print(f"Migration error document.department_id: {e}")
                s.rollback()

        # Check document_link.relation_type
        try:
            s.execute(text("SELECT relation_type FROM document_link LIMIT 1"))
        except Exception:
            s.rollback()
            try:
                s.execute(text("ALTER TABLE document_link ADD COLUMN relation_type VARCHAR(50) DEFAULT 'WIKI_LINK'"))
                s.commit()
            except Exception as e:
                print(f"Migration error relation_type: {e}")
                s.rollback()

        # Check document_link.weight
        try:
            s.execute(text("SELECT weight FROM document_link LIMIT 1"))
        except Exception:
            s.rollback()
            try:
                s.execute(text("ALTER TABLE document_link ADD COLUMN weight FLOAT DEFAULT 1.0"))
                s.commit()
            except Exception as e:
                print(f"Migration error weight: {e}")
                s.rollback()

        # Check document_link.provenance
        try:
            s.execute(text("SELECT provenance FROM document_link LIMIT 1"))
        except Exception:
            s.rollback()
            try:
                s.execute(text("ALTER TABLE document_link ADD COLUMN provenance TEXT DEFAULT NULL"))
                s.commit()
            except Exception as e:
                print(f"Migration error provenance: {e}")
                s.rollback()

        # Check usage columns (input_tokens, output_tokens, cost_usd, latency_ms)
        for col_name, col_type, col_def in [
            ("input_tokens", "INTEGER", "0"),
            ("output_tokens", "INTEGER", "0"),
            ("cost_usd", "FLOAT", "0.0"),
            ("latency_ms", "INTEGER", "0"),
        ]:
            try:
                s.execute(text(f"SELECT {col_name} FROM usage LIMIT 1"))
            except Exception:
                s.rollback()
                try:
                    s.execute(text(f"ALTER TABLE usage ADD COLUMN {col_name} {col_type} DEFAULT {col_def}"))
                    s.commit()
                except Exception as e:
                    print(f"Migration error usage.{col_name}: {e}")
                    s.rollback()


    _seed_demo()


def get_session() -> Session:
    return Session(engine)


def _seed_demo() -> None:
    """Seed demo workspaces and members."""
    with Session(engine) as s:
        # Check and seed Jua
        jua = s.exec(select(Workspace).where(Workspace.name == "Jua")).first()
        if not jua:
            ws_jua = Workspace(
                name="Jua",
                allowed_domains="jua.co",
                tier="org",
                credit_balance=settings.free_tier_credits
            )
            s.add(ws_jua)
            s.commit()
            s.refresh(ws_jua)
            
            from .auth import hash_password
            pw = hash_password(settings.demo_password)
            members = [
                User(workspace_id=ws_jua.id, name="Ceez", email="ceez@jua.co", role="admin", password_hash=pw, status="active"),
                User(workspace_id=ws_jua.id, name="Felicity", email="felicity@jua.co", role="management", password_hash=pw, status="active"),
                User(workspace_id=ws_jua.id, name="Kyle", email="kyle@jua.co", role="member", password_hash=pw, status="active"),
            ]
            for m in members:
                s.add(m)
            s.commit()
            jua = ws_jua

        # Seed departments for Jua
        finance = s.exec(select(Department).where(Department.workspace_id == jua.id, Department.name == "Finance")).first()
        if not finance:
            finance = Department(workspace_id=jua.id, name="Finance")
            s.add(finance)
        
        hr = s.exec(select(Department).where(Department.workspace_id == jua.id, Department.name == "HR")).first()
        if not hr:
            hr = Department(workspace_id=jua.id, name="HR")
            s.add(hr)

        it = s.exec(select(Department).where(Department.workspace_id == jua.id, Department.name == "IT")).first()
        if not it:
            it = Department(workspace_id=jua.id, name="IT")
            s.add(it)

        engineering = s.exec(select(Department).where(Department.workspace_id == jua.id, Department.name == "Engineering")).first()
        if not engineering:
            engineering = Department(workspace_id=jua.id, name="Engineering")
            s.add(engineering)

        s.commit()
        s.refresh(finance)
        s.refresh(hr)
        s.refresh(it)
        s.refresh(engineering)

        # Assign existing demo users to their respective departments
        ceez = s.exec(select(User).where(User.email == "ceez@jua.co")).first()
        if ceez and ceez.department_id is None:
            ceez.department_id = finance.id
            s.add(ceez)

        felicity = s.exec(select(User).where(User.email == "felicity@jua.co")).first()
        if felicity and felicity.department_id is None:
            felicity.department_id = hr.id
            s.add(felicity)

        kyle = s.exec(select(User).where(User.email == "kyle@jua.co")).first()
        if kyle and kyle.department_id is None:
            kyle.department_id = it.id
            s.add(kyle)

        s.commit()

        # Check and seed Acme Corp
        acme = s.exec(select(Workspace).where(Workspace.name == "Acme Corp")).first()
        if not acme:
            ws_acme = Workspace(
                name="Acme Corp",
                allowed_domains="acme.com",
                tier="free",
                credit_balance=20
            )
            s.add(ws_acme)
            s.commit()

        # Check and seed Globex
        globex = s.exec(select(Workspace).where(Workspace.name == "Globex")).first()
        if not globex:
            ws_globex = Workspace(
                name="Globex",
                allowed_domains="globex.com",
                tier="free",
                credit_balance=20
            )
            s.add(ws_globex)
            s.commit()
