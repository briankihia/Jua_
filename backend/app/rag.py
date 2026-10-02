"""Document processing and metadata extraction (no chunking, embedding, or RAG retrieval)."""
import io
import re
import logging

log = logging.getLogger(__name__)


def parse_frontmatter(text: str) -> tuple[dict, str]:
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
            return fm, parts[2].strip()
    return {}, text


def extract_wiki_links(text: str) -> list[str]:
    return list(set(re.findall(r"\[\[(.*?)\]\]", text)))


def extract_key_entities(text: str) -> list[str]:
    if not text:
        return []
    pattern = r'\b([A-Z][a-zA-Z0-9]+(?:\s+[A-Z][a-zA-Z0-9]+)+|[A-Z]{2,}[0-9]*)\b'
    matches = re.findall(pattern, text)
    stopwords = {"The", "This", "That", "There", "Here", "What", "When", "Where", "Which", "With", "From", "Your", "Have", "User", "Document", "Section", "Page", "Note", "Privacy", "Public"}
    entities = set()
    for m in matches:
        m_clean = m.strip()
        if len(m_clean) >= 2 and m_clean not in stopwords:
            entities.add(m_clean)
    return list(entities)


def get_full_text(filename: str, raw: bytes) -> str:
    name = filename.lower()
    if name.endswith(".pdf"):
        try:
            from pypdf import PdfReader
            reader = PdfReader(io.BytesIO(raw))
            pages = [page.extract_text() or "" for page in reader.pages]
            return "\n\n".join(pages)
        except Exception:
            return ""
    elif name.endswith(".docx"):
        try:
            from docx import Document as Docx
            doc = Docx(io.BytesIO(raw))
            return "\n".join(p.text for p in doc.paragraphs)
        except Exception:
            return ""
    else:
        return raw.decode("utf-8", errors="ignore")


def extract_segments(filename: str, raw: bytes) -> list[dict]:
    full_text = get_full_text(filename, raw)
    if not full_text:
        return []
    return [{"loc": "", "text": full_text}]


# ----------------------------------------------------- personal detection ---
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
    is_personal = len(speakers) >= 3 or (name_hint and len(speakers) >= 1)
    participants = list(dict.fromkeys(speakers))
    return is_personal, participants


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
    """Document upload tracking without chunking or vector embedding."""
    return 0


def delete_document(doc_id: int) -> None:
    pass


def update_visibility(doc_id: int, visibility: str) -> None:
    pass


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
    """Retrieval logic removed."""
    return []

