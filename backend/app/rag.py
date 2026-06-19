"""Ingestion + retrieval.

Embeddings use model2vec (fast static embeddings, no compiler / no GPU / no API
key). Vectors live in a small numpy-backed store. The only external dependency is
the Anthropic key for answer generation.

Chunking is structure-aware: PDFs are split per page, Markdown per heading section,
and each segment is packed into sentence-aligned chunks. Every chunk carries a
human-readable location (`loc`) so citations can say e.g. "faq.md › Refund policy".
"""
import io
import re

import numpy as np
from model2vec import StaticModel

from .config import settings
from .vectorstore import VectorStore

_model: StaticModel | None = None
_store = VectorStore(settings.chroma_dir)


def _embedder() -> StaticModel:
    global _model
    if _model is None:
        _model = StaticModel.from_pretrained("minishlab/potion-base-8M")
    return _model


def embed(texts: list[str]) -> np.ndarray:
    return np.asarray(_embedder().encode(texts), dtype=np.float32)


# ----------------------------------------------------------------- parsing ---
def extract_segments(filename: str, raw: bytes) -> list[dict]:
    """Return [{loc, text}] segments preserving document structure."""
    name = filename.lower()
    if name.endswith(".pdf"):
        from pypdf import PdfReader

        reader = PdfReader(io.BytesIO(raw))
        segs = []
        for i, page in enumerate(reader.pages, start=1):
            text = page.extract_text() or ""
            if text.strip():
                segs.append({"loc": f"p.{i}", "text": text})
        return segs

    if name.endswith(".docx"):
        from docx import Document as Docx

        doc = Docx(io.BytesIO(raw))
        segs: list[dict] = []
        loc, buf = "", []
        for p in doc.paragraphs:
            style = (p.style.name if p.style else "") or ""
            if style.startswith("Heading") and p.text.strip():
                if buf:
                    segs.append({"loc": loc, "text": "\n".join(buf).strip()})
                    buf = []
                loc = p.text.strip()
            elif p.text.strip():
                buf.append(p.text)
        if buf:
            segs.append({"loc": loc, "text": "\n".join(buf).strip()})
        return [s for s in segs if s["text"]]

    text = raw.decode("utf-8", errors="ignore")
    if name.endswith((".md", ".markdown")):
        return _split_markdown(text)
    return [{"loc": "", "text": text}]


def _split_markdown(text: str) -> list[dict]:
    """Split on Markdown headings; each section's heading becomes its location."""
    segs: list[dict] = []
    current_loc, buf = "", []
    for line in text.splitlines():
        m = re.match(r"^#{1,6}\s+(.*)", line)
        if m:
            if buf:
                segs.append({"loc": current_loc, "text": "\n".join(buf).strip()})
                buf = []
            current_loc = m.group(1).strip()
        else:
            buf.append(line)
    if buf:
        segs.append({"loc": current_loc, "text": "\n".join(buf).strip()})
    return [s for s in segs if s["text"]]


# ----------------------------------------------------- personal detection ---
# Matches chat lines like "[10:14, 12/06/2026] Kyle:" or "12/06/2026, 10:14 - Kyle:"
_CHAT_LINE = re.compile(
    r"^\s*(?:\[[^\]]*\d{1,2}:\d{2}[^\]]*\]\s*|[\d/.\-, ]*\d{1,2}:\d{2}[\d/.\-, ]*-\s*)"
    r"([A-Z][\w'’.\- ]{1,30}?):\s",
)


def detect_personal(filename: str, text: str) -> tuple[bool, list[str]]:
    """Heuristically flag chat/DM exports and extract participant names."""
    speakers: list[str] = []
    for line in text.splitlines():
        m = _CHAT_LINE.match(line)
        if m:
            speakers.append(m.group(1).strip())
    name_hint = any(w in filename.lower() for w in ("whatsapp", "chat", "dm", "convo"))
    # Treat as personal if it really looks like a back-and-forth conversation.
    is_personal = len(speakers) >= 3 or (name_hint and len(speakers) >= 1)
    participants = list(dict.fromkeys(speakers))  # de-dupe, keep order
    return is_personal, participants


# ---------------------------------------------------------------- chunking ---
_SENT = re.compile(r"(?<=[.!?])\s+|\n{2,}")


def _chunk_text(text: str, size: int = 900, overlap_sents: int = 1) -> list[str]:
    text = re.sub(r"[ \t]+", " ", re.sub(r"\n{3,}", "\n\n", text)).strip()
    if not text:
        return []
    sentences = [s.strip() for s in _SENT.split(text) if s.strip()]
    if not sentences:
        return [text]
    chunks, cur, cur_len = [], [], 0
    for sent in sentences:
        if cur_len + len(sent) > size and cur:
            chunks.append(" ".join(cur))
            cur = cur[-overlap_sents:] if overlap_sents else []
            cur_len = sum(len(s) for s in cur)
        cur.append(sent)
        cur_len += len(sent)
    if cur:
        chunks.append(" ".join(cur))
    return chunks


def index_document(
    doc_id: int,
    workspace_id: int,
    uploader_id: int,
    source: str,
    visibility: str,
    is_personal: bool,
    raw: bytes | None = None,
    filename: str | None = None,
    text: str | None = None,
) -> int:
    """Index a document. Pass raw bytes+filename (preferred) or pre-extracted text."""
    if raw is not None:
        segments = extract_segments(filename or source, raw)
    else:
        segments = [{"loc": "", "text": text or ""}]

    ids, docs, metas = [], [], []
    n = 0
    for seg in segments:
        for chunk in _chunk_text(seg["text"]):
            ids.append(f"{doc_id}:{n}")
            docs.append(chunk)
            metas.append(
                {
                    "doc_id": doc_id,
                    "workspace_id": workspace_id,
                    "uploader_id": uploader_id,
                    "source": source,
                    "loc": seg["loc"],
                    "visibility": visibility,
                    "is_personal": is_personal,
                    "chunk_index": n,
                }
            )
            n += 1
    if not docs:
        return 0
    _store.add(ids, docs, metas, embed(docs))
    return n


def delete_document(doc_id: int) -> None:
    _store.delete_where(lambda m: m["doc_id"] == doc_id)


def update_visibility(doc_id: int, visibility: str) -> None:
    _store.update_where(
        lambda m: m["doc_id"] == doc_id,
        lambda m: m.__setitem__("visibility", visibility),
    )


# --------------------------------------------------------------- retrieval ---
def retrieve(
    question: str,
    workspace_id: int,
    user_id: int,
    non_private_visibilities: list[str],
    k: int = 5,
    min_similarity: float | None = None,
) -> list[dict]:
    """Top-k chunks respecting workspace + visibility/role access and a relevance floor."""
    floor = settings.min_similarity if min_similarity is None else min_similarity

    def allowed(m: dict) -> bool:
        if m["workspace_id"] != workspace_id:
            return False
        if m["visibility"] in non_private_visibilities:
            return True
        return m["visibility"] == "private" and m["uploader_id"] == user_id

    hits = _store.query(embed([question])[0], allowed, k=k)
    for h in hits:
        h["similarity"] = 1.0 - h["distance"]
    return [h for h in hits if h["similarity"] >= floor]
