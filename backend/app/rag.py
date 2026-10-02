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
import time
import logging

import numpy as np
from model2vec import StaticModel

from .config import settings
from .models import Document, DocumentChunk

log = logging.getLogger(__name__)

_model: StaticModel | None = None

ACRONYMS = {
    "wfh": "work from home, remote work",
    "pto": "paid time off, vacation, leave",
    "ooo": "out of office",
    "ooto": "out of office",
    "nda": "non disclosure agreement",
    "okr": "objectives and key results",
    "kpi": "key performance indicator",
    "sop": "standard operating procedure",
    "hr": "human resources",
    "qa": "quality assurance",
    "poc": "proof of concept",
    "roi": "return on investment",
    "sla": "service level agreement",
    "mou": "memorandum of understanding",
    "pii": "personally identifiable information",
    "faq": "frequently asked questions",
}

SYNONYMS = {
    "wk": "week",
    "week": "wk",
    "wks": "weeks",
    "weeks": "wks",
    "bizi": "portfolio company, startup, business",
    "bizis": "portfolio companies, startups, businesses",
    "equity": "valuation, investment, shares, $ for %, tranches, deal",
    "percentage": "valuation, multiple, ratio, percent, rate, $ for %",
    "percent": "percentage, $ for %",
    "%": "percent, percentage, $ for %",
    "scheduling": "posting, publishing, social media app, metricool",
    "third-party": "third party, app, tool, metricool",
}


def expand_acronyms(query: str) -> str:
    words = re.findall(r"\b\w+\b", query)
    replacements = {}
    for word in words:
        w_lower = word.lower()
        if w_lower in ACRONYMS:
            replacements[word] = f"{word} ({ACRONYMS[w_lower]})"
        elif w_lower in SYNONYMS:
            replacements[word] = f"{word} {SYNONYMS[w_lower]}"
    
    expanded = query
    for word, replacement in replacements.items():
        expanded = re.sub(r"\b" + re.escape(word) + r"\b", replacement, expanded)
    return expanded



def _embedder() -> StaticModel:
    global _model
    if _model is None:
        print("[RAG.EMBEDDER] First-time loading StaticModel('minishlab/potion-base-8M')...")
        _model = StaticModel.from_pretrained("minishlab/potion-base-8M")
        print("[RAG.EMBEDDER] StaticModel loaded successfully.")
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


def extract_key_entities(text: str) -> list[str]:
    """
    Extracts key entity tokens (Projects, Codes, Proper Nouns, Acronyms, Departments) locally on CPU.
    Cost: $0 API cost.
    """
    if not text:
        return []
    # Match capitalized multi-words or upper acronyms (e.g. Project Titan, Security Level 3, Refund Policy, IT, HR)
    pattern = r'\b([A-Z][a-zA-Z0-9]+(?:\s+[A-Z][a-zA-Z0-9]+)+|[A-Z]{2,}[0-9]*)\b'
    matches = re.findall(pattern, text)
    stopwords = {"The", "This", "That", "There", "Here", "What", "When", "Where", "Which", "With", "From", "Your", "Have", "User", "Document", "Section", "Page", "Note", "Privacy", "Public"}
    entities = set()
    for m in matches:
        m_clean = m.strip()
        if len(m_clean) >= 2 and m_clean not in stopwords:
            entities.add(m_clean)
    return list(entities)



def extract_pdf_with_llamaparse(raw: bytes, filename: str) -> list[dict]:
    import tempfile
    import os
    from llama_parse import LlamaParse

    suffix = os.path.splitext(filename)[1] or ".pdf"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(raw)
        tmp_path = tmp.name

    try:
        parser = LlamaParse(
            api_key=settings.llamaparse_api_key,
            result_type="markdown",
            verbose=False
        )
        documents = parser.load_data(tmp_path)
        
        # Merge parsed text
        full_md = "\n\n".join([doc.text for doc in documents])
        
        # LlamaParse separates pages with standard markdown horizontal rules (e.g. \n---\n or \n\n---\n\n)
        pages = re.split(r'\n+---\n+', full_md)
        
        segs = []
        for idx, page_text in enumerate(pages, start=1):
            if page_text.strip():
                segs.append({"loc": f"p.{idx}", "text": page_text.strip()})
        return segs
    finally:
        if os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except Exception:
                pass


MAX_DOC_PAGES = 500
MAX_EXTRACTED_CHARS = 5_000_000


def extract_pdf_with_tables(raw: bytes) -> list[dict]:
    import pdfplumber
    segs = []
    total_chars = 0
    with pdfplumber.open(io.BytesIO(raw)) as pdf:
        for i, page in enumerate(pdf.pages, start=1):
            if i > MAX_DOC_PAGES:
                print(f"[RAG.SAFETY] Reached maximum allowed pages ({MAX_DOC_PAGES}). Skipping remaining pages.")
                break
            # Extract text preserving page layout
            text = page.extract_text(layout=True) or ""
            raw_tables = page.extract_tables()
            
            # Format extracted tables as markdown
            markdown_tables = []
            for table in raw_tables:
                if not table or not any(table):
                    continue
                
                # Normalize row sizes to max row size in this table
                max_cols = max(len(row) for row in table)
                normalized_table = []
                for row in table:
                    normalized_row = [str(cell or "").strip().replace("\n", " ") for cell in row]
                    normalized_row += [""] * (max_cols - len(normalized_row))
                    normalized_table.append(normalized_row)
                
                headers = normalized_table[0]
                rows = normalized_table[1:]
                
                # Format headers and rows
                col_widths = [max(len(str(val)) for val in col) for col in zip(*normalized_table)]
                # Simple markdown table construction
                hdr_str = " | ".join(h.ljust(col_widths[idx]) for idx, h in enumerate(headers))
                sep_str = "-|-".join("-" * col_widths[idx] for idx in range(len(headers)))
                row_strs = []
                for r in rows:
                    row_strs.append(" | ".join(cell.ljust(col_widths[idx]) for idx, cell in enumerate(r)))
                
                md_table = f"\n\n| {hdr_str} |\n| {sep_str} |\n" + "\n".join(f"| {r_str} |" for r_str in row_strs)
                markdown_tables.append(md_table)
            
            if markdown_tables:
                text += "\n\n### Extracted Page Tables:\n" + "\n\n".join(markdown_tables)
                
            if text.strip():
                total_chars += len(text)
                if total_chars > MAX_EXTRACTED_CHARS:
                    print(f"[RAG.SAFETY] Document exceeded max extracted characters limit ({MAX_EXTRACTED_CHARS}). Truncating.")
                    remaining = MAX_EXTRACTED_CHARS - (total_chars - len(text))
                    if remaining > 0:
                        segs.append({"loc": f"p.{i}", "text": text[:remaining]})
                    break
                segs.append({"loc": f"p.{i}", "text": text})
    return segs



def get_full_text(filename: str, raw: bytes) -> str:
    name = filename.lower()
    if name.endswith(".pdf"):
        try:
            segs = extract_segments(filename, raw)
            return "\n\n".join(s["text"] for s in segs)
        except Exception as e:
            print(f"[RAG.FULLTEXT] extract_segments failed: {e}. Falling back to pypdf.")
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
        if settings.llamaparse_api_key:
            try:
                print("[RAG.SEGMENTS] LLamaparse API key found. Using LlamaParse...")
                segs = extract_pdf_with_llamaparse(raw, filename)
                print(f"[RAG.SEGMENTS] LlamaParse extracted {len(segs)} page segments.")
                return segs
            except Exception as e:
                print(f"[RAG.SEGMENTS] LlamaParse failed: {e}. Falling back to local pdfplumber parser.")

        try:
            segs = extract_pdf_with_tables(raw)
            print(f"[RAG.SEGMENTS] pdfplumber extracted {len(segs)} page segments.")
            return segs
        except Exception as e:
            print(f"[RAG.SEGMENTS] pdfplumber failed: {e}. Falling back to pypdf.")
            from pypdf import PdfReader
            reader = PdfReader(io.BytesIO(raw))
            segs = []
            for i, page in enumerate(reader.pages, start=1):
                text = page.extract_text() or ""
                if text.strip():
                    segs.append({"loc": f"p.{i}", "text": text})
            print(f"[RAG.SEGMENTS] pypdf extracted {len(segs)} page segments.")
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

    text = raw.decode("utf-8", errors="ignore").replace("\x00", "")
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


def _chunk_text_by_tokens(text: str, chunk_size: int = 300, overlap_sents: int = 1) -> list[str]:
    text = re.sub(r"[ \t]+", " ", re.sub(r"\n{3,}", "\n\n", text)).strip()
    if not text:
        return []
    
    # Split into complete sentences
    sentences = [s.strip() for s in _SENT.split(text) if s.strip()]
    if not sentences:
        return [text]
        
    try:
        import tiktoken
        encoding = tiktoken.get_encoding("cl100k_base")
        
        chunks = []
        current_chunk = []
        current_tokens = 0
        
        i = 0
        while i < len(sentences):
            sentence = sentences[i]
            sent_tokens = len(encoding.encode(sentence))
            
            # If a single sentence exceeds the chunk size, we must put it in its own chunk
            if sent_tokens > chunk_size:
                if current_chunk:
                    chunks.append(" ".join(current_chunk))
                    current_chunk = []
                    current_tokens = 0
                chunks.append(sentence)
                i += 1
                continue
                
            if current_tokens + sent_tokens > chunk_size:
                chunks.append(" ".join(current_chunk))
                # Overlap by overlap_sents sentences
                overlap_count = min(len(current_chunk), overlap_sents)
                if overlap_count > 0:
                    current_chunk = current_chunk[-overlap_count:]
                    current_tokens = sum(len(encoding.encode(s)) for s in current_chunk)
                else:
                    current_chunk = []
                    current_tokens = 0
                    
            current_chunk.append(sentence)
            current_tokens += sent_tokens
            i += 1
            
        if current_chunk:
            chunks.append(" ".join(current_chunk))
            
        print(f"[RAG.CHUNK] Sentence-aligned token chunked text into {len(chunks)} chunks.")
        return chunks
    except Exception as e:
        print(f"[RAG.CHUNK] tiktoken chunking failed: {e}. Falling back to character-based sentence chunking.")
        chunks, cur, cur_len = [], [], 0
        # Fallback to original character-based sentence chunker of size 900
        for sent in sentences:
            if cur_len + len(sent) > 900 and cur:
                chunks.append(" ".join(cur))
                cur = cur[-overlap_sents:] if overlap_sents else []
                cur_len = sum(len(s) for s in cur)
            cur.append(sent)
            cur_len += len(sent)
        if cur:
            chunks.append(" ".join(cur))
        print(f"[RAG.CHUNK] Fallback sentence-based chunked text into {len(chunks)} chunks.")
        return chunks


def chunk_table_block(table_text: str, parent_chunk_size: int = 300, child_chunk_size: int = 80) -> list[dict]:
    import tiktoken
    try:
        encoding = tiktoken.get_encoding("cl100k_base")
    except Exception:
        class DummyEncoding:
            def encode(self, text):
                return text.split()
        encoding = DummyEncoding()

    lines = table_text.splitlines()
    if len(lines) <= 2:
        return [{"child_text": table_text, "parent_text": table_text}]
        
    header_lines = lines[:2]
    data_lines = [l for l in lines[2:] if l.strip()]
    if not data_lines:
        return [{"child_text": table_text, "parent_text": table_text}]
        
    header_tokens = len(encoding.encode("\n".join(header_lines)))
    # Ensure limit is at least 15 tokens to avoid issues if headers are very long
    limit = max(15, child_chunk_size - header_tokens)
    
    child_chunks = []
    current_child_rows = []
    current_child_tokens = 0
    
    for row in data_lines:
        row_tokens = len(encoding.encode(row))
        if current_child_rows and (current_child_tokens + row_tokens > limit):
            child_text = "\n".join(header_lines + current_child_rows)
            child_chunks.append((child_text, current_child_rows))
            current_child_rows = [row]
            current_child_tokens = row_tokens
        else:
            current_child_rows.append(row)
            current_child_tokens += row_tokens
            
    if current_child_rows:
        child_text = "\n".join(header_lines + current_child_rows)
        child_chunks.append((child_text, current_child_rows))
        
    results = []
    for child_text, child_rows in child_chunks:
        try:
            start_idx = data_lines.index(child_rows[0])
            end_idx = data_lines.index(child_rows[-1]) + 1
        except ValueError:
            start_idx = 0
            end_idx = len(data_lines)
            
        p_start = start_idx
        p_end = end_idx
        
        while True:
            left_expanded = False
            if p_start > 0:
                current_p_text = "\n".join(header_lines + data_lines[p_start - 1 : p_end])
                if len(encoding.encode(current_p_text)) <= parent_chunk_size:
                    p_start -= 1
                    left_expanded = True
            
            right_expanded = False
            if p_end < len(data_lines):
                current_p_text = "\n".join(header_lines + data_lines[p_start : p_end + 1])
                if len(encoding.encode(current_p_text)) <= parent_chunk_size:
                    p_end += 1
                    right_expanded = True
                    
            if not left_expanded and not right_expanded:
                break
                
        parent_text = "\n".join(header_lines + data_lines[p_start:p_end])
        results.append({
            "child_text": child_text,
            "parent_text": parent_text
        })
        
    return results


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
        docs, augmented_docs = [], []
        n = 0
        for seg in segments:
            # Split segment text into table and non-table blocks
            blocks = []
            lines = seg["text"].splitlines()
            in_table = False
            current_block = []
            
            for line in lines:
                stripped = line.strip()
                if stripped.startswith('|') and stripped.endswith('|'):
                    if not in_table:
                        if current_block:
                            blocks.append(("text", "\n".join(current_block)))
                            current_block = []
                        in_table = True
                    current_block.append(line)
                else:
                    if in_table:
                        if current_block:
                            blocks.append(("table", "\n".join(current_block)))
                            current_block = []
                        in_table = False
                    current_block.append(line)
            if current_block:
                blocks.append(("table" if in_table else "text", "\n".join(current_block)))

            for b_type, b_content in blocks:
                if b_type == "table":
                    table_chunks = chunk_table_block(b_content, parent_chunk_size=300, child_chunk_size=80)
                    for tc in table_chunks:
                        docs.append({
                            "child_text": tc["child_text"],
                            "parent_text": tc["parent_text"],
                            "loc": seg["loc"]
                        })
                        loc_str = f" | Section: {seg['loc']}" if seg['loc'] else ""
                        augmented_chunk = f"Document: {source}{loc_str} | {tc['child_text']}"
                        augmented_docs.append(augmented_chunk)
                        n += 1
                else:
                    parent_chunks = _chunk_text_by_tokens(b_content, chunk_size=300, overlap_sents=1)
                    for parent_chunk in parent_chunks:
                        child_chunks = _chunk_text_by_tokens(parent_chunk, chunk_size=80, overlap_sents=1)
                        for child_chunk in child_chunks:
                            docs.append({
                                "child_text": child_chunk,
                                "parent_text": parent_chunk,
                                "loc": seg["loc"]
                            })
                            loc_str = f" | Section: {seg['loc']}" if seg['loc'] else ""
                            augmented_chunk = f"Document: {source}{loc_str} | {child_chunk}"
                            augmented_docs.append(augmented_chunk)
                            n += 1
        
        if not docs:
            print(f"[RAG.INDEX] No chunks generated for doc_id={doc_id}. Skipping database insert.")
            return 0
            
        print(f"[RAG.INDEX] Ready to embed {len(docs)} child chunks using augmented text to pgvector for doc_id={doc_id}.")
        embeddings = embed(augmented_docs)
        
        from .db import get_session
        with get_session() as session:
            for i, chunk_info in enumerate(docs):
                db_chunk = DocumentChunk(
                    doc_id=doc_id,
                    workspace_id=workspace_id,
                    text=chunk_info["child_text"].replace("\x00", ""),
                    parent_text=chunk_info["parent_text"].replace("\x00", ""),
                    loc=chunk_info["loc"].replace("\x00", ""),
                    embedding=embeddings[i].tolist()  # pgvector expects python list of floats
                )
                session.add(db_chunk)
            session.commit()
            
        print(f"[RAG.INDEX] Successfully indexed doc_id={doc_id} with {n} child chunks in Postgres.")
        return n
    except Exception as e:
        print(f"[RAG.INDEX] ERROR indexing doc_id={doc_id}: {e}")
        import traceback
        traceback.print_exc()
        raise e


def delete_document(doc_id: int) -> None:
    print(f"[RAG.DELETE] Deleting document ID {doc_id} from postgres...")
    from .db import get_session
    from sqlmodel import select
    try:
        with get_session() as session:
            chunks = session.exec(select(DocumentChunk).where(DocumentChunk.doc_id == doc_id)).all()
            for chunk in chunks:
                session.delete(chunk)
            session.commit()
        print(f"[RAG.DELETE] Document ID {doc_id} deleted successfully.")
    except Exception as e:
        print(f"[RAG.DELETE] ERROR deleting document ID {doc_id}: {e}")
        import traceback
        traceback.print_exc()
        raise e


def update_visibility(doc_id: int, visibility: str) -> None:
    # No-op because visibility is read directly from Document table via SQL joins in retrieve()
    pass


# --------------------------------------------------------------- retrieval ---
_ranker = None

def _get_ranker():
    global _ranker
    if _ranker is None:
        try:
            print("[RAG.RERANK] Initializing FlashRank Ranker ONNX model...")
            from flashrank import Ranker
            _ranker = Ranker()
            print("[RAG.RERANK] FlashRank Ranker initialized successfully.")
        except Exception as e:
            print(f"[RAG.RERANK] FlashRank Ranker failed to initialize: {e}")
    return _ranker


def rerank_chunks(question: str, chunks: list[dict], k: int = 5) -> list[dict]:
    print(f"[RAG.RERANK] Starting rerank_chunks for {len(chunks)} candidate passages...")
    if not chunks:
        return []
    
    try:
        ranker = _get_ranker()
        if ranker is not None:
            passages = []
            for i, c in enumerate(chunks):
                passages.append({
                    "id": i,
                    "text": c["text"],
                    "meta": c["meta"]
                })
            
            from flashrank import RerankRequest
            req = RerankRequest(query=question, passages=passages)
            print("[RAG.RERANK] Running ranker.rerank()...")
            results = ranker.rerank(req)
            
            reranked = []
            for res in results[:k]:
                idx = res["id"]
                original = chunks[idx]
                original["similarity"] = float(res["score"])
                reranked.append(original)
            
            print(f"[RAG.RERANK] FlashRank successfully reranked {len(chunks)} down to {len(reranked)}.")
            return reranked
    except Exception as e:
        print(f"[RAG.RERANK] flashrank reranking failed: {e}. Falling back to top {k} based on RRF rank.")
        
    return chunks[:k]


def retrieve(
    question: str,
    workspace_id: int,
    user_id: int,
    non_private_visibilities: list[str],
    user_department_id: int | None = None,
    search_scope: str | None = "workspace",
    k: int = 5,
    min_similarity: float | None = None,
) -> list[dict]:
    """Top-k chunks respecting workspace + visibility/role access, exact-match sparse lookup, RRF merging, and FlashRank reranking."""
    _t_start = time.perf_counter()
    floor = settings.min_similarity if min_similarity is None else min_similarity
    
    # 1. Acronym Expansion
    expanded_question = expand_acronyms(question)
    print(f"[RAG.RETRIEVE] Original Query: '{question}' | Expanded Query: '{expanded_question}'")
    print(f"[RAG.RETRIEVE] workspace_id={workspace_id}, user_id={user_id}, non_private={non_private_visibilities}, floor={floor}, dept={user_department_id}, scope={search_scope}")

    try:
        from .db import get_session
        from sqlmodel import select, or_, and_
        from .models import Document, DocumentLink

        # 2. Embed the original query
        q_emb = embed([question])[0]
        q_list = q_emb.tolist()

        with get_session() as session:
            is_sqlite = session.bind.dialect.name == "sqlite"
            
            # Build visibility clause
            is_admin_or_management = "management" in non_private_visibilities
            if is_admin_or_management:
                visibility_clause = or_(
                    Document.visibility.in_(non_private_visibilities + ["department"]),
                    and_(
                        Document.visibility == "private",
                        Document.uploader_id == user_id
                    )
                )
            else:
                visibility_clause = or_(
                    Document.visibility.in_(non_private_visibilities),
                    and_(
                        Document.visibility == "private",
                        Document.uploader_id == user_id
                    ),
                    and_(
                        Document.visibility == "department",
                        Document.department_id == user_department_id,
                        user_department_id != None
                    )
                )

            if is_sqlite:
                # SQLite fallback: fetch all chunks and calculate similarity locally
                query_stmt = (
                    select(DocumentChunk, Document)
                    .join(Document, DocumentChunk.doc_id == Document.id)
                    .where(Document.workspace_id == workspace_id)
                    .where(visibility_clause)
                )
                if search_scope == "department":
                    if user_department_id is not None:
                        query_stmt = query_stmt.where(Document.department_id == user_department_id)
                    else:
                        query_stmt = query_stmt.where(False)
                elif search_scope == "private":
                    query_stmt = query_stmt.where(Document.visibility == "private").where(Document.uploader_id == user_id)
                all_results = session.exec(query_stmt).all()
                dense_results = []
                if all_results:
                    chunk_embeddings = np.array([c.embedding for c, _ in all_results], dtype=np.float32)
                    norms = np.linalg.norm(chunk_embeddings, axis=1, keepdims=True)
                    norms[norms == 0] = 1.0
                    chunk_embeddings = chunk_embeddings / norms
                    
                    q_norm = np.linalg.norm(q_emb)
                    q_norm = q_norm if q_norm > 0 else 1.0
                    q_normalized = q_emb / q_norm
                    
                    similarities = chunk_embeddings @ q_normalized
                    for idx, (chunk, doc) in enumerate(all_results):
                        similarity = float(similarities[idx])
                        dense_results.append((chunk, doc, 1.0 - similarity))
                    
                    dense_results.sort(key=lambda x: x[2])
                    dense_results = dense_results[:15]
                print(f"[RAG.RETRIEVE] SQLite local dense search returned {len(dense_results)} hits.")
            else:
                # Postgres path: use native pgvector <=> operator
                distance_expr = DocumentChunk.embedding.cosine_distance(q_list)
                dense_stmt = (
                    select(DocumentChunk, Document, distance_expr.label("distance"))
                    .join(Document, DocumentChunk.doc_id == Document.id)
                    .where(Document.workspace_id == workspace_id)
                    .where(visibility_clause)
                )
                if search_scope == "department":
                    if user_department_id is not None:
                        dense_stmt = dense_stmt.where(Document.department_id == user_department_id)
                    else:
                        dense_stmt = dense_stmt.where(False)
                elif search_scope == "private":
                    dense_stmt = dense_stmt.where(Document.visibility == "private").where(Document.uploader_id == user_id)
                dense_stmt = dense_stmt.order_by("distance").limit(15)
                dense_results = session.exec(dense_stmt).all()
                print(f"[RAG.RETRIEVE] Postgres dense search returned {len(dense_results)} raw hits.")

            # Filter dense hits by floor
            dense_hits = []
            for chunk, doc, dist in dense_results:
                similarity = 1.0 - dist
                if similarity >= floor:
                    dense_hits.append((chunk, doc, similarity))
            print(f"[RAG.RETRIEVE] Dense hits clearing floor ({floor}): {len(dense_hits)}")

            # 4. Sparse Retrieval (exact keyword search)
            stopwords = {
                "what", "how", "when", "where", "who", "why", "the", "and", "for", "you", 
                "that", "this", "with", "are", "can", "our", "your",
                "is", "of", "in", "on", "at", "by", "to", "it", "an", "as", "be", "or", 
                "if", "my", "me", "do", "we", "us", "he", "up", "am", "re", "was", "were"
            }
            raw_keywords = re.findall(r"\b\w{2,}\b|\b\d\b", expanded_question)
            keywords = [w.lower() for w in raw_keywords if w.lower() not in stopwords]
            
            sparse_hits = []
            if keywords:
                print(f"[RAG.RETRIEVE] Sparse search keywords: {keywords}")
                conditions = []
                for kw in keywords:
                    conditions.append(or_(
                        DocumentChunk.text.ilike(f"%{kw}%"),
                        DocumentChunk.parent_text.ilike(f"%{kw}%")
                    ))
                
                sparse_stmt = (
                    select(DocumentChunk, Document)
                    .join(Document, DocumentChunk.doc_id == Document.id)
                    .where(Document.workspace_id == workspace_id)
                    .where(visibility_clause)
                )
                if search_scope == "department":
                    if user_department_id is not None:
                        sparse_stmt = sparse_stmt.where(Document.department_id == user_department_id)
                    else:
                        sparse_stmt = sparse_stmt.where(False)
                elif search_scope == "private":
                    sparse_stmt = sparse_stmt.where(Document.visibility == "private").where(Document.uploader_id == user_id)
                sparse_stmt = sparse_stmt.where(or_(*conditions))  # No arbitrary LIMIT — score all matches first
                sparse_results = session.exec(sparse_stmt).all()
                for chunk, doc in sparse_results:
                    full_chunk_text = f"{chunk.text} {getattr(chunk, 'parent_text', '')}".lower()
                    match_count = sum(1 for kw in keywords if kw in full_chunk_text)
                    score = match_count / len(keywords)
                    sparse_hits.append((chunk, doc, score))
                
                sparse_hits.sort(key=lambda x: x[2], reverse=True)
                sparse_hits = sparse_hits[:20]  # Keep only top 20 by keyword match score
                print(f"[RAG.RETRIEVE] Sparse search returned {len(sparse_hits)} raw hits.")

            # 5. Reciprocal Rank Fusion (RRF)
            rrf_scores = {}
            chunk_mapping = {}  # chunk_id -> (chunk, doc, dense_similarity)

            # Rank in dense
            for rank, (chunk, doc, similarity) in enumerate(dense_hits, start=1):
                chunk_mapping[chunk.id] = (chunk, doc, similarity)
                rrf_scores[chunk.id] = rrf_scores.get(chunk.id, 0.0) + (1.0 / (60.0 + rank))

            # Rank in sparse
            for rank, (chunk, doc, score) in enumerate(sparse_hits[:15], start=1):
                if chunk.id not in chunk_mapping:
                    chunk_mapping[chunk.id] = (chunk, doc, 0.0)
                rrf_scores[chunk.id] = rrf_scores.get(chunk.id, 0.0) + (1.0 / (60.0 + rank))

            # Sort candidate chunks by RRF score descending
            sorted_chunk_ids = sorted(rrf_scores.keys(), key=lambda cid: rrf_scores[cid], reverse=True)
            candidate_chunks = []
            seen_page_keys = set()  # (doc_id, loc) — one representative per page
            for cid in sorted_chunk_ids:
                chunk, doc, similarity = chunk_mapping[cid]
                text_to_rank = chunk.parent_text if getattr(chunk, "parent_text", "") else chunk.text
                
                # De-duplicate by page (doc_id, loc) to avoid collapsing adjacent pages
                # into one candidate. Each unique page gets one representative entry.
                page_key = (chunk.doc_id, chunk.loc)
                if page_key in seen_page_keys:
                    continue
                seen_page_keys.add(page_key)
                
                is_sparse = any(sh[0].id == chunk.id for sh in sparse_hits)
                candidate_chunks.append({
                    "text": text_to_rank,
                    "similarity": similarity,
                    "original_similarity": similarity,
                    "is_sparse": is_sparse,
                    "meta": {
                        "doc_id": chunk.doc_id,
                        "workspace_id": doc.workspace_id,
                        "uploader_id": doc.uploader_id,
                        "source": doc.source,
                        "loc": chunk.loc,
                        "visibility": doc.visibility,
                        "is_personal": doc.is_personal,
                        "parent_text": getattr(chunk, "parent_text", "")
                    }
                })
                if len(candidate_chunks) == 20:  # Expanded pool for better FlashRank coverage
                    break

            print(f"[RAG.RETRIEVE] Combined candidates after RRF: {len(candidate_chunks)}")

            # 6. FlashRank Reranking
            filtered_hits = rerank_chunks(expanded_question, candidate_chunks, k=k)
            print(f"[RAG.RETRIEVE] Reranking returned top {len(filtered_hits)} hits.")

            # 7. Multi-Hop Graph RAG enhancement (2-hop traversal)
            hit_doc_ids = list(set(h["meta"]["doc_id"] for h in filtered_hits))
            linked_doc_ids = set()
            if hit_doc_ids:
                print(f"[RAG.RETRIEVE] Found hit document IDs: {hit_doc_ids}. Executing 2-hop Graph RAG traversal...")
                frontier = set(hit_doc_ids)
                visited = set(hit_doc_ids)
                for hop in range(2):
                    if not frontier:
                        break
                    links = session.exec(
                        select(DocumentLink)
                        .where(DocumentLink.workspace_id == workspace_id)
                        .where(
                            or_(
                                DocumentLink.source_doc_id.in_(list(frontier)),
                                DocumentLink.target_doc_id.in_(list(frontier))
                            )
                        )
                    ).all()
                    next_frontier = set()
                    for l in links:
                        if l.source_doc_id not in visited:
                            next_frontier.add(l.source_doc_id)
                        if l.target_doc_id not in visited:
                            next_frontier.add(l.target_doc_id)
                    visited.update(next_frontier)
                    frontier = next_frontier

                linked_doc_ids = visited - set(hit_doc_ids)
                print(f"[RAG.RETRIEVE] 2-Hop Graph RAG found linked doc IDs: {list(linked_doc_ids)}")


            if linked_doc_ids:
                if is_sqlite:
                    # SQLite path: Fetch all chunks for linked documents, calculate similarity locally, take top 2
                    linked_stmt = (
                        select(DocumentChunk, Document)
                        .join(Document, DocumentChunk.doc_id == Document.id)
                        .where(Document.workspace_id == workspace_id)
                        .where(Document.id.in_(list(linked_doc_ids)))
                        .where(
                            or_(
                                Document.visibility.in_(non_private_visibilities),
                                and_(
                                    Document.visibility == "private",
                                    Document.uploader_id == user_id
                                )
                            )
                        )
                    )
                    all_linked = session.exec(linked_stmt).all()
                    linked_results = []
                    if all_linked:
                        chunk_embeddings = np.array([c.embedding for c, _ in all_linked], dtype=np.float32)
                        norms = np.linalg.norm(chunk_embeddings, axis=1, keepdims=True)
                        norms[norms == 0] = 1.0
                        chunk_embeddings = chunk_embeddings / norms
                        
                        q_norm = np.linalg.norm(q_emb)
                        q_norm = q_norm if q_norm > 0 else 1.0
                        q_normalized = q_emb / q_norm
                        
                        similarities = chunk_embeddings @ q_normalized
                        for idx, (chunk, doc) in enumerate(all_linked):
                            similarity = float(similarities[idx])
                            linked_results.append((chunk, doc, 1.0 - similarity))
                        linked_results.sort(key=lambda x: x[2])
                        linked_results = linked_results[:2]
                    print(f"[RAG.RETRIEVE] SQLite Graph RAG retrieved {len(linked_results)} linked hits.")
                else:
                    # Postgres path: use pgvector <=> cosine_distance
                    linked_query = (
                        select(DocumentChunk, Document, distance_expr.label("distance"))
                        .join(Document, DocumentChunk.doc_id == Document.id)
                        .where(Document.workspace_id == workspace_id)
                        .where(Document.id.in_(list(linked_doc_ids)))
                        .where(
                            or_(
                                Document.visibility.in_(non_private_visibilities),
                                and_(
                                    Document.visibility == "private",
                                    Document.uploader_id == user_id
                                )
                            )
                        )
                        .order_by("distance")
                        .limit(2)
                    )
                    linked_results = session.exec(linked_query).all()
                    print(f"[RAG.RETRIEVE] Postgres Graph RAG retrieved {len(linked_results)} linked hits.")
                for chunk, doc, dist in linked_results:
                    similarity = 1.0 - dist
                    print(f"[RAG.RETRIEVE] Linked Hit: doc_id={doc.id}, source={doc.source}, similarity={similarity:.4f}")
                    # Prevent adding duplicates
                    if similarity >= floor and not any(h["text"] == chunk.text for h in filtered_hits):
                        print(f"[RAG.RETRIEVE] Adding linked chunk from {doc.source} to hits.")
                        filtered_hits.append({
                            "text": chunk.text,
                            "similarity": similarity,
                            "meta": {
                                "doc_id": chunk.doc_id,
                                "workspace_id": doc.workspace_id,
                                "uploader_id": doc.uploader_id,
                                "source": doc.source,
                                "loc": chunk.loc,
                                "visibility": doc.visibility,
                                "is_personal": doc.is_personal,
                                "is_linked_context": True,
                                "parent_text": getattr(chunk, "parent_text", "")
                            }
                        })
            
            # Page-level Context Reconstruction:
            # Group hits by (doc_id, loc) and retrieve all chunks for each unique (doc_id, loc)
            # to construct the full page/section text in order.
            # Uses individual chunk.text (not parent_text, which is shared/truncated across siblings)
            # to ensure each chunk's unique content is included.
            # Also appends a few continuation chunks from the next sequential page to handle
            # cross-page content splits (e.g. a bullet list spanning two pages).
            page_texts = {}
            for h in filtered_hits:
                doc_id = h["meta"].get("doc_id")
                loc = h["meta"].get("loc")
                if doc_id is not None and loc is not None:
                    key = (doc_id, loc)
                    if key not in page_texts:
                        page_chunks_stmt = (
                            select(DocumentChunk)
                            .where(DocumentChunk.doc_id == doc_id)
                            .where(DocumentChunk.loc == loc)
                            .order_by(DocumentChunk.id)
                        )
                        page_chunks = session.exec(page_chunks_stmt).all()
                        seen_p_texts = set()
                        p_text_list = []
                        for pc in page_chunks:
                            # Use chunk.text (not parent_text) so each chunk contributes
                            # its own unique content. Parent_text is truncated and shared
                            # across sibling chunks, causing important tail content to be missed.
                            pt = pc.text if pc.text else (pc.parent_text if pc.parent_text else "")
                            if not pt:
                                continue
                            pt_norm = re.sub(r"\s+", " ", pt.lower()).strip()
                            if pt_norm not in seen_p_texts:
                                seen_p_texts.add(pt_norm)
                                p_text_list.append(pt)
                        
                        # Fetch up to 3 continuation chunks from the next sequential page
                        # to capture content that spills across page boundaries (e.g. long lists).
                        if page_chunks:
                            max_chunk_id = max(pc.id for pc in page_chunks)
                            continuation_stmt = (
                                select(DocumentChunk)
                                .where(DocumentChunk.doc_id == doc_id)
                                .where(DocumentChunk.id > max_chunk_id)
                                .where(DocumentChunk.loc != loc)
                                .order_by(DocumentChunk.id)
                                .limit(3)
                            )
                            continuation_chunks = session.exec(continuation_stmt).all()
                            for cc in continuation_chunks:
                                ct = cc.text if cc.text else (cc.parent_text if cc.parent_text else "")
                                if not ct:
                                    continue
                                ct_norm = re.sub(r"\s+", " ", ct.lower()).strip()
                                if ct_norm not in seen_p_texts:
                                    seen_p_texts.add(ct_norm)
                                    p_text_list.append(ct)
                        
                        page_texts[key] = "\n\n".join(p_text_list)

            for h in filtered_hits:
                doc_id = h["meta"].get("doc_id")
                loc = h["meta"].get("loc")
                key = (doc_id, loc) if (doc_id is not None and loc is not None) else None
                if key and key in page_texts:
                    h["text"] = page_texts[key]
                else:
                    p_text = h["meta"].get("parent_text", "")
                    if p_text:
                        h["text"] = p_text
                
                h["distance"] = 1.0 - h.get("similarity", 0.0)
                h["original_similarity"] = h.get("original_similarity", h.get("similarity", 0.0))
                h["is_sparse"] = h.get("is_sparse", False)

            # De-duplicate sentences across all retrieved chunks to prevent redundant context and machine-gun citations
            seen_sentences = set()
            deduped_hits = []
            for h in filtered_hits:
                chunk_sents = [s.strip() for s in _SENT.split(h["text"]) if s.strip()]
                new_sents = []
                for sent in chunk_sents:
                    sent_norm = re.sub(r"\s+", " ", sent.lower()).strip()
                    if sent_norm not in seen_sentences:
                        new_sents.append(sent)
                        seen_sentences.add(sent_norm)
                if new_sents:
                    h["text"] = " ".join(new_sents)
                    deduped_hits.append(h)
                    
            print(f"[RAG.RETRIEVE] De-duplicated hits from {len(filtered_hits)} down to {len(deduped_hits)}.")
            latency_ms = round((time.perf_counter() - _t_start) * 1000, 1)
            log.info(
                "rag.retrieve",
                extra={
                    "workspace_id": workspace_id,
                    "hits": len(deduped_hits),
                    "latency_ms": latency_ms,
                    "scope": search_scope,
                    "top_similarity": round(deduped_hits[0]["similarity"], 4) if deduped_hits else None,
                }
            )
            return deduped_hits
    except Exception as e:
        latency_ms = round((time.perf_counter() - _t_start) * 1000, 1)
        print(f"[RAG.RETRIEVE] ERROR during retrieval query (latency={latency_ms}ms): {e}")
        import traceback
        traceback.print_exc()
        raise e
