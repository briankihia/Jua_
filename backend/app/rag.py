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
_store: VectorStore | None = None


def get_vector_store() -> VectorStore:
    global _store
    if _store is None:
        _store = VectorStore(settings.chroma_dir)
    return _store


def _embedder() -> StaticModel:
    global _model
    if _model is None:
        _model = StaticModel.from_pretrained("minishlab/potion-base-8M")
    return _model


def embed(texts: list[str]) -> np.ndarray:
    print(f"[RAG.EMBED] Embedding {len(texts)} texts...")
    embeddings = np.asarray(_embedder().encode(texts), dtype=np.float32)
    print(f"[RAG.EMBED] Embedding completed. Shape: {embeddings.shape}")
    return embeddings


def parse_frontmatter(text: str) -> tuple[dict, str]:
    print(f"[RAG.PARSE_FM] Parsing frontmatter from text (length: {len(text)} chars)...")
    cleaned = text.strip()
    if cleaned.startswith("---"):
        parts = cleaned.split("---", 2)
        if len(parts) >= 3:
            fm = {}
            for line in parts[1].splitlines():
                if ":" in line:
                    k, v = line.split(":", 1)
                    k = k.strip().lower()
                    v = v.strip()
                    if (v.startswith('"') and v.endswith('"')) or (v.startswith("'") and v.endswith("'")):
                        v = v[1:-1]
                    if v.lower() == "true":
                        v = True
                    elif v.lower() == "false":
                        v = False
                    fm[k] = v
            print(f"[RAG.PARSE_FM] Parsed frontmatter successfully: {fm}")
            return fm, parts[2].strip()
    print("[RAG.PARSE_FM] No valid frontmatter found.")
    return {}, text


def extract_wiki_links(text: str) -> list[str]:
    links = list(set(re.findall(r"\[\[(.*?)\]\]", text)))
    if links:
        print(f"[RAG.WIKI_LINKS] Extracted links: {links}")
    return links


def get_full_text(filename: str, raw: bytes) -> str:
    name = filename.lower()
    if name.endswith(".pdf"):
        from pypdf import PdfReader
        reader = PdfReader(io.BytesIO(raw))
        pages = []
        for page in reader.pages:
            pages.append(page.extract_text() or "")
        return "\n\n".join(pages)
    elif name.endswith(".docx"):
        from docx import Document as Docx
        doc = Docx(io.BytesIO(raw))
        return "\n".join(p.text for p in doc.paragraphs)
    else:
        return raw.decode("utf-8", errors="ignore")


# ----------------------------------------------------------------- parsing ---
def extract_segments(filename: str, raw: bytes) -> list[dict]:
    """Return [{loc, text}] segments preserving document structure."""
    print(f"[RAG.SEGMENTS] Extracting segments from file={filename} (size: {len(raw)} bytes)...")
    name = filename.lower()
    if name.endswith(".pdf"):
        from pypdf import PdfReader

        reader = PdfReader(io.BytesIO(raw))
        segs = []
        for i, page in enumerate(reader.pages, start=1):
            text = page.extract_text() or ""
            if text.strip():
                segs.append({"loc": f"p.{i}", "text": text})
        print(f"[RAG.SEGMENTS] PDF extracted {len(segs)} page segments.")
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
        res = [s for s in segs if s["text"]]
        print(f"[RAG.SEGMENTS] DOCX extracted {len(res)} heading segments.")
        return res

    text = raw.decode("utf-8", errors="ignore")
    if name.endswith((".md", ".markdown")):
        res = _split_markdown(text)
        print(f"[RAG.SEGMENTS] Markdown split into {len(res)} heading segments.")
        return res
    print("[RAG.SEGMENTS] Default text file: treated as a single segment.")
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
    print(f"[RAG.CHUNK] Chunked text ({len(text)} chars) into {len(chunks)} chunks using size={size}, overlap={overlap_sents}")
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
    print(f"[RAG.INDEX] Starting index_document for doc_id={doc_id}, source={source}, visibility={visibility}, is_personal={is_personal}, has_raw={raw is not None}, has_text={text is not None}")
    try:
        if raw is not None:
            segments = extract_segments(filename or source, raw)
        else:
            segments = [{"loc": "", "text": text or ""}]

        print(f"[RAG.INDEX] Processing {len(segments)} segments...")
        ids, docs, augmented_docs, metas = [], [], [], []
        n = 0
        for seg in segments:
            seg_chunks = _chunk_text(seg["text"])
            for chunk in seg_chunks:
                ids.append(f"{doc_id}:{n}")
                docs.append(chunk)
                
                # Construct augmented text to generate rich embeddings
                loc_str = f" | Section: {seg['loc']}" if seg['loc'] else ""
                augmented_chunk = f"Document: {source}{loc_str} | {chunk}"
                augmented_docs.append(augmented_chunk)
                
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
            print(f"[RAG.INDEX] No chunks generated for doc_id={doc_id}. Skipping VectorStore.add.")
            return 0
            
        print(f"[RAG.INDEX] Ready to embed {len(docs)} chunks using augmented text to vector store for doc_id={doc_id}.")
        embeddings = embed(augmented_docs)
        get_vector_store().add(ids, docs, metas, embeddings)
        print(f"[RAG.INDEX] Successfully indexed doc_id={doc_id} with {n} chunks.")
        return n
    except Exception as e:
        print(f"[RAG.INDEX] ERROR indexing doc_id={doc_id}: {e}")
        import traceback
        traceback.print_exc()
        raise e


def delete_document(doc_id: int) -> None:
    print(f"[RAG.DELETE] Deleting document ID {doc_id} from vector store...")
    try:
        get_vector_store().delete_where(lambda m: m["doc_id"] == doc_id)
        print(f"[RAG.DELETE] Document ID {doc_id} deleted successfully.")
    except Exception as e:
        print(f"[RAG.DELETE] ERROR deleting document ID {doc_id}: {e}")
        import traceback
        traceback.print_exc()
        raise e


def update_visibility(doc_id: int, visibility: str) -> None:
    print(f"[RAG.VISIBILITY] Updating visibility of doc_id={doc_id} to '{visibility}'...")
    try:
        get_vector_store().update_where(
            lambda m: m["doc_id"] == doc_id,
            lambda m: m.__setitem__("visibility", visibility),
        )
        print(f"[RAG.VISIBILITY] Visibility updated successfully for doc_id={doc_id}.")
    except Exception as e:
        print(f"[RAG.VISIBILITY] ERROR updating visibility for doc_id={doc_id}: {e}")
        import traceback
        traceback.print_exc()
        raise e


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
    print(f"[RAG.RETRIEVE] Query: '{question}', workspace_id={workspace_id}, user_id={user_id}, non_private={non_private_visibilities}, min_similarity_floor={floor}")

    def allowed(m: dict) -> bool:
        if m["workspace_id"] != workspace_id:
            return False
        if m["visibility"] in non_private_visibilities:
            return True
        return m["visibility"] == "private" and m["uploader_id"] == user_id

    try:
        q_emb = embed([question])[0]
        hits = get_vector_store().query(q_emb, allowed, k=k)
        print(f"[RAG.RETRIEVE] Vector store returned {len(hits)} raw hits.")
        for h in hits:
            h["similarity"] = 1.0 - h["distance"]
            print(f"[RAG.RETRIEVE] Raw Hit: doc_id={h['meta'].get('doc_id')}, source={h['meta'].get('source')}, similarity={h['similarity']:.4f}")
        
        filtered_hits = [h for h in hits if h["similarity"] >= floor]
        print(f"[RAG.RETRIEVE] Filtered hits (similarity >= {floor}): {len(filtered_hits)}")
    except Exception as e:
        print(f"[RAG.RETRIEVE] ERROR during retrieval query: {e}")
        import traceback
        traceback.print_exc()
        raise e

    # Graph RAG enhancement
    hit_doc_ids = list(set(h["meta"]["doc_id"] for h in filtered_hits))
    linked_doc_ids = set()
    if hit_doc_ids:
        print(f"[RAG.RETRIEVE] Found hit document IDs: {hit_doc_ids}. Checking Graph RAG links...")
        try:
            from .db import engine
            from .models import DocumentLink
            from sqlmodel import Session, select, or_
            
            with Session(engine) as session:
                links = session.exec(
                    select(DocumentLink)
                    .where(DocumentLink.workspace_id == workspace_id)
                    .where(
                        or_(
                            DocumentLink.source_doc_id.in_(hit_doc_ids),
                            DocumentLink.target_doc_id.in_(hit_doc_ids)
                        )
                    )
                ).all()
                print(f"[RAG.RETRIEVE] Found {len(links)} links in Workspace ID {workspace_id}")
                for l in links:
                    if l.source_doc_id not in hit_doc_ids:
                        linked_doc_ids.add(l.source_doc_id)
                    if l.target_doc_id not in hit_doc_ids:
                        linked_doc_ids.add(l.target_doc_id)
                print(f"[RAG.RETRIEVE] Linked doc IDs to retrieve context for: {list(linked_doc_ids)}")
        except Exception as e:
            print(f"[RAG.RETRIEVE] Error fetching linked docs for Graph RAG: {e}")

    if linked_doc_ids:
        def allowed_linked(m: dict) -> bool:
            return m["doc_id"] in linked_doc_ids and allowed(m)
            
        try:
            linked_hits = get_vector_store().query(q_emb, allowed_linked, k=2)
            print(f"[RAG.RETRIEVE] Graph RAG retrieved {len(linked_hits)} linked hits.")
            for lh in linked_hits:
                lh["similarity"] = 1.0 - lh["distance"]
                lh["meta"]["is_linked_context"] = True
                print(f"[RAG.RETRIEVE] Linked Hit: doc_id={lh['meta'].get('doc_id')}, source={lh['meta'].get('source')}, similarity={lh['similarity']:.4f}")
                # Prevent adding duplicates
                if lh["similarity"] >= floor and not any(h["text"] == lh["text"] for h in filtered_hits):
                    print(f"[RAG.RETRIEVE] Adding linked chunk from {lh['meta'].get('source')} to hits.")
                    filtered_hits.append(lh)
        except Exception as e:
            print(f"[RAG.RETRIEVE] Error querying linked docs: {e}")

    return filtered_hits
