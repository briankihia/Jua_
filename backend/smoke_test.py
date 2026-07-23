"""End-to-end pipeline smoke test (no server, no API key needed)."""
import os
import tempfile

os.environ.setdefault("DB_URL", f"sqlite:///{tempfile.mktemp(suffix='.db')}")
os.environ["CHROMA_DIR"] = tempfile.mkdtemp()

from app.config import settings  # noqa: E402
from app import rag  # noqa: E402
from app.db import init_db, get_session  # noqa: E402
from app.models import Document  # noqa: E402

init_db()

with get_session() as session:
    # Pre-insert document objects so that RAG joins succeed
    session.add(Document(id=1, workspace_id=1, uploader_id=10, source="onboarding_faq.md", visibility="workspace", is_personal=False))
    session.add(Document(id=2, workspace_id=1, uploader_id=11, source="whatsapp_export.txt", visibility="workspace", is_personal=True))
    session.add(Document(id=3, workspace_id=1, uploader_id=99, source="secret.md", visibility="private", is_personal=False))
    session.commit()

print("1. Embedding model loading + ingest...")
faq = open("../sample_docs/onboarding_faq.md", "rb").read()
n = rag.index_document(1, 1, 10, "onboarding_faq.md", "workspace", False,
                       raw=faq, filename="onboarding_faq.md")
print(f"   indexed {n} chunks")

wa = open("../sample_docs/whatsapp_export.txt", "rb").read()
n2 = rag.index_document(2, 1, 11, "whatsapp_export.txt", "workspace", True,
                        raw=wa, filename="whatsapp_export.txt")
print(f"   indexed {n2} personal chunks")

print("2. Retrieval (member, workspace-visible)...")
hits = rag.retrieve("what is the refund policy?", 1, 12, ["workspace"], k=3)
for h in hits:
    print(f"   - {h['meta']['source']} (personal={h['meta']['is_personal']}, dist={h['distance']:.3f})")
assert any("faq" in h["meta"]["source"] for h in hits), "FAQ should be retrieved"

print("3. Access control: private doc from another user is hidden...")
rag.index_document(3, 1, 99, "secret.md", "private", False, text="The vault code is 1234.")
hits2 = rag.retrieve("what is the vault code", 1, 12, ["workspace"], k=3)
assert not any(h["meta"]["source"] == "secret.md" for h in hits2), "private doc leaked!"
hits3 = rag.retrieve("what is the vault code", 1, 99, ["workspace"], k=3)
assert any(h["meta"]["source"] == "secret.md" for h in hits3), "owner should see own private doc"
print("   OK: private doc hidden from others, visible to owner")

print("4. PII detection on personal doc...")
hits4 = rag.retrieve("why is the cohort kickoff moving?", 1, 12, ["workspace"], k=3)
personal = [h for h in hits4 if h["meta"]["is_personal"]]
print(f"   personal hits flagged: {len(personal)}")

print("5. Peer collaboration testing...")
from app.db import init_db, get_session
from app.models import ChatMessage, User
from app.main import _find_collaborators
from sqlmodel import select

init_db()

with get_session() as s:
    ceez = s.exec(select(User).where(User.email == "ceez@jua.co")).one()
    kyle = s.exec(select(User).where(User.email == "kyle@jua.co")).one()
    felicity = s.exec(select(User).where(User.email == "felicity@jua.co")).one()

    # Ceez asks a public question
    s.add(ChatMessage(workspace_id=ceez.workspace_id, user_id=ceez.id, role="user", content="How do I get a refund?", is_private=False))
    # Kyle asks a private question
    s.add(ChatMessage(workspace_id=kyle.workspace_id, user_id=kyle.id, role="user", content="How do I access the office on weekends?", is_private=True))
    s.commit()

    # Felicity asks a question similar to Ceez's public question ("refund policy")
    collabs_refund = _find_collaborators(s, felicity.workspace_id, felicity.id, "what is the refund policy?")
    print(f"   Collaborators for refund policy search: {collabs_refund}")
    assert "Ceez" in collabs_refund, "Ceez should be returned as collaborator since his query was public"

    # Felicity asks a question similar to Kyle's private question ("weekend office work")
    collabs_office = _find_collaborators(s, felicity.workspace_id, felicity.id, "can I work in the office on saturday?")
    print(f"   Collaborators for office access search: {collabs_office}")
    assert "Kyle" not in collabs_office, "Kyle should not be returned as collaborator because his query was private"

print("   OK: peer collaboration rules verified successfully")

print("\nALL CHECKS PASSED OK")
