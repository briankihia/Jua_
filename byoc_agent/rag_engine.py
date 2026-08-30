import asyncio
import fnmatch
import json
import logging
import os
import re
import time
from typing import AsyncGenerator, Dict, List, Optional, Tuple
import numpy as np

log = logging.getLogger("byoc_rag")


def _normalize(m: np.ndarray) -> np.ndarray:
    norms = np.linalg.norm(m, axis=-1, keepdims=True)
    norms[norms == 0] = 1.0
    return m / norms


def parse_frontmatter(content: str) -> Tuple[Dict, str]:
    """
    Extracts YAML/key-value frontmatter if present at the start of markdown/text content.
    Returns (metadata_dict, stripped_content).
    """
    if not content.startswith("---"):
        return {}, content

    match = re.match(r"^---\s*\r?\n(.*?)\r?\n(?:---|...)\s*\r?\n(.*)$", content, re.DOTALL)
    if not match:
        return {}, content

    raw_header, stripped_content = match.group(1), match.group(2)
    meta = {}

    for line in raw_header.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if ":" in line:
            k, v = line.split(":", 1)
            k = k.strip().lower()
            v = v.strip().strip("'\"")
            if v.isdigit():
                meta[k] = int(v)
            else:
                meta[k] = v

    return meta, stripped_content


def load_manifest(docs_dir: str) -> Dict:
    """Loads manifest.json from docs_dir if present."""
    manifest_path = os.path.join(docs_dir, "manifest.json")
    if os.path.exists(manifest_path):
        try:
            with open(manifest_path, "r", encoding="utf-8") as f:
                data = json.load(f)
                log.info(f"[BYOC.MANIFEST] Loaded manifest rules from {manifest_path}")
                return data
        except Exception as e:
            log.warning(f"[BYOC.MANIFEST] Could not load {manifest_path}: {e}")
    return {}


def match_manifest_rules(rel_path: str, manifest: Dict) -> Optional[Dict]:
    """Matches a relative file path against manifest overrides and wildcard rules."""
    if not manifest:
        return None

    normalized_path = rel_path.replace("\\", "/")
    filename = os.path.basename(normalized_path)

    # 1. Exact overrides (full path or filename)
    overrides = manifest.get("overrides", {})
    if normalized_path in overrides:
        return dict(overrides[normalized_path])
    if filename in overrides:
        return dict(overrides[filename])

    # 2. Wildcard pattern rules
    rules = manifest.get("rules", [])
    for rule in rules:
        pattern = rule.get("pattern", "")
        if not pattern:
            continue
        if fnmatch.fnmatch(normalized_path.lower(), pattern.lower()) or fnmatch.fnmatch(filename.lower(), pattern.lower()):
            return dict(rule)

    return None


def infer_subfolder_metadata(rel_path: str) -> Optional[Dict]:
    """Infers visibility and department from directory subfolders."""
    normalized = rel_path.replace("\\", "/")
    parts = [p for p in normalized.split("/") if p]

    if len(parts) > 1:
        top = parts[0].lower()
        if top in ("departments", "department", "dept"):
            dept_name = parts[1]
            return {"visibility": "department", "department": dept_name}
        elif top in ("management", "mgmt", "exec", "executive", "admin"):
            return {"visibility": "management"}
        elif top in ("users", "user", "personal", "private"):
            sub = parts[1]
            if sub.startswith("user_") and sub[5:].isdigit():
                return {"visibility": "private", "uploader_id": int(sub[5:])}
            elif "@" in sub:
                return {"visibility": "private", "owner_email": sub.lower()}
            return {"visibility": "private"}
        elif top in ("workspace", "public", "company", "shared"):
            return {"visibility": "workspace"}

    return None


def resolve_hybrid_metadata(rel_path: str, content: str, manifest: Dict) -> Tuple[Dict, str]:
    """
    4-Tier Fallback Hierarchy:
    1. YAML Frontmatter (Highest Priority)
    2. manifest.json Rules & Overrides
    3. Subfolder Path Extraction
    4. Workspace Default (Company-wide)
    """
    # Tier 1: YAML Frontmatter
    fm, clean_content = parse_frontmatter(content)
    if fm and any(k in fm for k in ("visibility", "department", "department_id", "uploader_id", "owner_email", "owner")):
        res = dict(fm)
        if "owner" in res and "owner_email" not in res:
            res["owner_email"] = res["owner"]
        if "visibility" not in res:
            if "department" in res or "department_id" in res:
                res["visibility"] = "department"
            elif "uploader_id" in res or "owner_email" in res:
                res["visibility"] = "private"
            else:
                res["visibility"] = "workspace"
        return res, clean_content

    # Tier 2: manifest.json Rules & Overrides
    manifest_match = match_manifest_rules(rel_path, manifest)
    if manifest_match:
        res = dict(manifest_match)
        if "owner" in res and "owner_email" not in res:
            res["owner_email"] = res["owner"]
        if "visibility" not in res:
            res["visibility"] = "department" if "department" in res else "workspace"
        return res, clean_content

    # Tier 3: Subfolder Path Extraction
    subfolder_match = infer_subfolder_metadata(rel_path)
    if subfolder_match:
        return subfolder_match, clean_content

    # Tier 4: Workspace Default
    return {"visibility": "workspace"}, clean_content


def is_chunk_authorized(chunk: Dict, user_context: Dict, scope: str = "workspace") -> bool:
    """
    Enforces RBAC security boundaries and active search scope at retrieval time.
    """
    user_id = user_context.get("user_id")
    role = str(user_context.get("role") or "member").lower()
    user_dept_id = user_context.get("department_id")
    user_dept_name = str(user_context.get("department_name") or "").strip().lower()
    user_email = str(user_context.get("email") or "").strip().lower()
    is_admin_or_mgmt = role in ("admin", "management", "super_admin")

    vis = str(chunk.get("visibility") or "workspace").lower()
    doc_dept = str(chunk.get("department") or "").strip().lower()
    doc_dept_id = chunk.get("department_id")
    doc_uploader_id = chunk.get("uploader_id")
    doc_owner_email = str(chunk.get("owner_email") or "").strip().lower()

    # 1. Private check: Must be the owner/uploader
    if vis == "private":
        is_owner = False
        if doc_uploader_id is not None and user_id is not None and doc_uploader_id == user_id:
            is_owner = True
        elif doc_owner_email and user_email and doc_owner_email == user_email:
            is_owner = True
        if not is_owner:
            return False

    # 2. Management check: Must have admin or management role
    if vis == "management":
        if not is_admin_or_mgmt:
            return False

    # 3. Department check: Must match department or be admin/management
    if vis == "department":
        if not is_admin_or_mgmt:
            dept_matches = False
            if doc_dept_id is not None and user_dept_id is not None and doc_dept_id == user_dept_id:
                dept_matches = True
            elif doc_dept and user_dept_name and doc_dept == user_dept_name:
                dept_matches = True
            if not dept_matches:
                return False

    # 4. Active Scope Filter ("scope")
    if scope == "department":
        dept_matches = False
        if doc_dept_id is not None and user_dept_id is not None and doc_dept_id == user_dept_id:
            dept_matches = True
        elif doc_dept and user_dept_name and doc_dept == user_dept_name:
            dept_matches = True
        elif is_admin_or_mgmt and (doc_dept_id is not None or doc_dept):
            dept_matches = True
        if not (vis == "department" and dept_matches):
            return False

    elif scope == "private":
        if vis != "private":
            return False

    return True


class LocalVectorStore:
    def __init__(self, storage_path: str = "./data"):
        self.storage_path = storage_path
        os.makedirs(storage_path, exist_ok=True)
        self.doc_file = os.path.join(storage_path, "docs.json")
        self.vec_file = os.path.join(storage_path, "vectors.npy")
        self.docs: List[Dict] = []
        self.vectors: np.ndarray = np.zeros((0, 256), dtype=np.float32)
        self._load()

    def _load(self):
        if os.path.exists(self.doc_file) and os.path.exists(self.vec_file):
            try:
                with open(self.doc_file, "r", encoding="utf-8") as f:
                    self.docs = json.load(f)
                self.vectors = np.load(self.vec_file)
                log.info(f"[BYOC.VEC] Loaded {len(self.docs)} chunks from {self.storage_path}")
            except Exception as e:
                log.warning(f"[BYOC.VEC] Could not load vector store: {e}")
                self.docs = []
                self.vectors = np.zeros((0, 256), dtype=np.float32)

    def _save(self):
        try:
            with open(self.doc_file, "w", encoding="utf-8") as f:
                json.dump(self.docs, f)
            np.save(self.vec_file, self.vectors)
        except Exception as e:
            log.error(f"[BYOC.VEC] Failed to save vector store: {e}")

    def reset(self):
        """Clears in-memory and on-disk vector store data."""
        self.docs = []
        self.vectors = np.zeros((0, 256), dtype=np.float32)
        if os.path.exists(self.doc_file):
            try:
                os.remove(self.doc_file)
            except Exception:
                pass
        if os.path.exists(self.vec_file):
            try:
                os.remove(self.vec_file)
            except Exception:
                pass

    def set(self, docs: List[Dict], embeddings: np.ndarray):
        """Replaces the vector store with new documents and saves to disk."""
        if not docs:
            self.reset()
            return
        emb_norm = _normalize(embeddings.astype(np.float32))
        self.vectors = emb_norm
        self.docs = list(docs)
        self._save()

    def add(self, docs: List[Dict], embeddings: np.ndarray):
        if not docs:
            return
        emb_norm = _normalize(embeddings.astype(np.float32))
        if self.vectors.size == 0:
            self.vectors = emb_norm
        else:
            self.vectors = np.vstack([self.vectors, emb_norm])
        self.docs.extend(docs)
        self._save()

    def search(self, query_emb: np.ndarray, k: int = 5, min_sim: float = 0.20, user_context: Optional[Dict] = None, scope: str = "workspace") -> List[Dict]:
        if not self.docs or self.vectors.shape[0] == 0:
            return []
        q_norm = _normalize(query_emb.reshape(1, -1).astype(np.float32))[0]
        sims = self.vectors @ q_norm
        order = np.argsort(-sims)
        hits = []
        for idx in order:
            sim = float(sims[idx])
            if sim < min_sim:
                break
            hit = dict(self.docs[idx])
            hit["similarity"] = sim

            # Enforce RBAC filtering if user_context is provided
            if user_context is not None:
                if not is_chunk_authorized(hit, user_context, scope):
                    continue

            hits.append(hit)
            if len(hits) >= k:
                break
        return hits


def extract_file_content(path: str) -> str:
    """Extracts human-readable text from PDF, DOCX, Markdown, and text-based files."""
    ext = os.path.splitext(path)[1].lower()

    if ext == ".pdf":
        try:
            import pypdf
            reader = pypdf.PdfReader(path)
            pages = [page.extract_text() or "" for page in reader.pages]
            return "\n\n".join(p for p in pages if p.strip()).replace("\x00", "")
        except Exception as e:
            log.warning(f"[BYOC.PDF] Could not extract PDF text from {path}: {e}")
            return ""

    if ext == ".docx":
        try:
            import docx
            doc = docx.Document(path)
            paragraphs = [p.text for p in doc.paragraphs if p.text.strip()]
            return "\n\n".join(paragraphs).replace("\x00", "")
        except Exception:
            try:
                import zipfile
                import xml.etree.ElementTree as ET
                with zipfile.ZipFile(path) as z:
                    xml_content = z.read("word/document.xml")
                    tree = ET.fromstring(xml_content)
                    texts = [node.text for node in tree.iter() if node.text]
                    return " ".join(texts).replace("\x00", "")
            except Exception as e:
                log.warning(f"[BYOC.DOCX] Could not extract DOCX from {path}: {e}")
                return ""

    try:
        with open(path, "r", encoding="utf-8", errors="ignore") as f:
            return f.read().replace("\x00", "")
    except Exception as e:
        log.warning(f"[BYOC.INGEST] Failed to read text file {path}: {e}")
        return ""


class BYOCRAGEngine:
    def __init__(self, data_dir: str = "./data", docs_dir: str = "./private_docs"):
        self.data_dir = data_dir
        self.docs_dir = docs_dir
        self.vector_store = LocalVectorStore(data_dir)
        self._embedder = None
        self._init_embedder()

    def _init_embedder(self):
        try:
            from model2vec import StaticModel
            self._embedder = StaticModel.from_pretrained("minishlab/potion-base-8M")
            log.info("[BYOC.RAG] Loaded StaticModel('minishlab/potion-base-8M')")
        except Exception as e:
            log.warning(f"[BYOC.RAG] Model2vec not available ({e}), using fast hash-based embedding fallback.")
            self._embedder = None

    def embed(self, texts: List[str]) -> np.ndarray:
        if self._embedder:
            return np.asarray(self._embedder.encode(texts), dtype=np.float32)

        # Deterministic 256-dim embedding fallback for standalone mode / tests
        embs = []
        for text in texts:
            vec = np.zeros(256, dtype=np.float32)
            for word in text.lower().split():
                h = abs(hash(word)) % 256
                vec[h] += 1.0
            norm = np.linalg.norm(vec)
            if norm > 0:
                vec /= norm
            embs.append(vec)
        return np.array(embs, dtype=np.float32)

    def scan_and_index_docs(self) -> int:
        """
        Indexes all enterprise documents in docs_dir using 4-tier Hybrid Classification:
        Frontmatter -> manifest.json -> Subfolders -> Workspace Default.
        """
        if not os.path.exists(self.docs_dir):
            os.makedirs(self.docs_dir, exist_ok=True)
            return len(self.vector_store.docs)

        manifest = load_manifest(self.docs_dir)
        new_chunks = []

        for root, _, files in os.walk(self.docs_dir):
            for file in files:
                # Skip manifest itself and hidden files
                if file.lower() == "manifest.json" or file.startswith("."):
                    continue

                if file.lower().endswith((".md", ".txt", ".json", ".csv", ".pdf", ".docx", ".xlsx", ".log")):
                    path = os.path.join(root, file)
                    rel_path = os.path.relpath(path, self.docs_dir)
                    try:
                        raw_content = extract_file_content(path)
                        if not raw_content.strip():
                            continue

                        # Resolve hybrid metadata & clean content
                        meta, content = resolve_hybrid_metadata(rel_path, raw_content, manifest)

                        words = content.split()
                        chunk_size = 250
                        for i in range(0, max(1, len(words)), chunk_size):
                            chunk_text = " ".join(words[i : i + chunk_size])
                            if not chunk_text.strip():
                                continue
                            new_chunks.append({
                                "source": rel_path,
                                "loc": f"Section {i // chunk_size + 1}",
                                "text": chunk_text,
                                "visibility": str(meta.get("visibility") or "workspace").lower(),
                                "department": meta.get("department"),
                                "department_id": meta.get("department_id"),
                                "uploader_id": meta.get("uploader_id"),
                                "owner_email": str(meta.get("owner_email") or "").lower() or None,
                            })
                    except Exception as e:
                        log.warning(f"[BYOC.INGEST] Failed to read {rel_path}: {e}")

        if new_chunks:
            texts = [c["text"] for c in new_chunks]
            embs = self.embed(texts)
            self.vector_store.set(new_chunks, embs)
            log.info(f"[BYOC.INGEST] Clean indexed {len(new_chunks)} chunks from {self.docs_dir} with hybrid classification.")
        else:
            self.vector_store.reset()

        return len(self.vector_store.docs)

    async def query_stream(
        self,
        question: str,
        user_context: dict,
        scope: str = "workspace",
        llm_provider: str = "mistral",
        api_key: str = "",
        model_name: str = "",
        base_url: str = "",
    ) -> AsyncGenerator[Tuple[str, str, Dict], None]:
        """
        Executes query against the local vector store with strict RBAC enforcement.
        Yields (event_type, payload_content, stats_or_sources).
        """
        start_time = time.time()
        q_emb = self.embed([question])[0]

        # Search with RBAC authorization filtering
        hits = self.vector_store.search(
            q_emb,
            k=5,
            min_sim=0.20,
            user_context=user_context,
            scope=scope,
        )

        sources = [
            {
                "n": idx + 1,
                "source": str(h.get("source", "Private Document")).replace("\x00", ""),
                "loc": str(h.get("loc", "")).replace("\x00", ""),
                "snippet": str(h.get("text", "")).replace("\x00", "")[:200],
                "similarity": round(float(h.get("similarity", 0.0)), 3),
                "visibility": h.get("visibility", "workspace"),
                "department": h.get("department"),
            }
            for idx, h in enumerate(hits)
        ]

        if not hits:
            not_found_msg = (
                f"I couldn't find any relevant information in your permitted documents for search scope '{scope}'. "
                "Ensure your documents are placed in the runner's docs directory and assigned appropriate permissions."
            )
            for word in not_found_msg.split(" "):
                yield ("token", word + " ", {})
                await asyncio.sleep(0.015)
            latency_ms = int((time.time() - start_time) * 1000)
            yield ("done", "", {"sources": [], "stats": {"input_tokens": 0, "output_tokens": 0, "cost_usd": 0.0, "latency_ms": latency_ms}})
            return

        # Context assembly
        context_blocks = []
        for s in sources:
            context_blocks.append(f"[{s['n']}] {s['source']} ({s['loc']}):\n{s['snippet']}")
        context_str = "\n\n".join(context_blocks)

        prompt = f"""You are a secure internal AI assistant answering questions grounded in private enterprise documents.

Context:
{context_str}

User Question: {question}

Answer concisely with numbered citation brackets e.g. [1] referencing the sources above."""

        input_tokens = len(prompt.split())
        output_tokens = 0

        # LLM streaming execution
        provider = (llm_provider or "mistral").lower()
        if provider == "mistral" and api_key:
            try:
                import httpx
                headers = {
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                }
                payload = {
                    "model": model_name or "mistral-small-latest",
                    "messages": [{"role": "user", "content": prompt}],
                    "stream": True,
                }
                endpoint = base_url.rstrip("/") + "/chat/completions" if base_url else "https://api.mistral.ai/v1/chat/completions"
                async with httpx.AsyncClient(timeout=60.0) as client:
                    async with client.stream("POST", endpoint, headers=headers, json=payload) as response:
                        if response.status_code != 200:
                            err_body = await response.aread()
                            log.error(f"[BYOC.LLM] Mistral API error ({response.status_code}): {err_body.decode('utf-8', errors='ignore')}")
                            yield ("error", f"Mistral API error ({response.status_code}): {err_body.decode('utf-8', errors='ignore')}", {})
                            return
                        async for line in response.aiter_lines():
                            line = line.strip()
                            if not line or not line.startswith("data:"):
                                continue
                            data_str = line[5:].strip()
                            if data_str == "[DONE]":
                                break
                            try:
                                chunk = json.loads(data_str)
                                delta = chunk.get("choices", [{}])[0].get("delta", {})
                                text_token = delta.get("content", "")
                                if text_token:
                                    output_tokens += len(text_token.split())
                                    yield ("token", text_token, {})
                            except Exception:
                                continue
            except Exception as e:
                log.error(f"[BYOC.LLM] Mistral streaming failed: {e}")
                yield ("error", f"Private LLM call failed: {str(e)}", {})
                return

        elif provider in ("openai", "ollama", "groq") and (api_key or provider == "ollama"):
            try:
                import httpx
                headers = {
                    "Content-Type": "application/json",
                }
                if api_key:
                    headers["Authorization"] = f"Bearer {api_key}"
                payload = {
                    "model": model_name or ("llama3" if provider == "ollama" else "gpt-4o-mini"),
                    "messages": [{"role": "user", "content": prompt}],
                    "stream": True,
                }
                default_url = "http://localhost:11434/v1/chat/completions" if provider == "ollama" else "https://api.openai.com/v1/chat/completions"
                endpoint = base_url.rstrip("/") + "/chat/completions" if base_url else default_url
                async with httpx.AsyncClient(timeout=60.0) as client:
                    async with client.stream("POST", endpoint, headers=headers, json=payload) as response:
                        if response.status_code != 200:
                            err_body = await response.aread()
                            log.error(f"[BYOC.LLM] {provider} API error ({response.status_code}): {err_body.decode('utf-8', errors='ignore')}")
                            yield ("error", f"{provider} API error ({response.status_code}): {err_body.decode('utf-8', errors='ignore')}", {})
                            return
                        async for line in response.aiter_lines():
                            line = line.strip()
                            if not line or not line.startswith("data:"):
                                continue
                            data_str = line[5:].strip()
                            if data_str == "[DONE]":
                                break
                            try:
                                chunk = json.loads(data_str)
                                delta = chunk.get("choices", [{}])[0].get("delta", {})
                                text_token = delta.get("content", "")
                                if text_token:
                                    output_tokens += len(text_token.split())
                                    yield ("token", text_token, {})
                            except Exception:
                                continue
            except Exception as e:
                log.error(f"[BYOC.LLM] {provider} streaming failed: {e}")
                yield ("error", f"Private LLM call failed: {str(e)}", {})
                return

        elif provider == "anthropic" and api_key:
            try:
                import anthropic
                client = anthropic.Anthropic(api_key=api_key)
                with client.messages.stream(
                    model=model_name or "claude-3-5-sonnet-20241022",
                    max_tokens=1024,
                    messages=[{"role": "user", "content": prompt}],
                ) as stream:
                    for text in stream.text_stream:
                        output_tokens += len(text.split())
                        yield ("token", text, {})
            except Exception as e:
                log.error(f"[BYOC.LLM] Anthropic call failed: {e}")
                yield ("error", f"Private LLM call failed: {str(e)}", {})
                return
        else:
            # Standalone / simulated stream for private runners or test runs
            simulated_response = f"Based on your internal documents, here is the information regarding '{question}':\n\n"
            for s in sources:
                simulated_response += f"• According to **{s['source']}** ({s['loc']}), the documentation notes: \"{s['snippet']}\" [{s['n']}].\n"
            simulated_response += "\n*This query was executed securely inside your private cloud VPC without transferring raw documents outside.*"

            for token in simulated_response.split(" "):
                output_tokens += 1
                yield ("token", token + " ", {})
                await asyncio.sleep(0.015)

        latency_ms = int((time.time() - start_time) * 1000)
        cost_usd = (input_tokens * 0.000003) + (output_tokens * 0.000015)

        yield (
            "done",
            "",
            {
                "sources": sources,
                "stats": {
                    "input_tokens": input_tokens,
                    "output_tokens": output_tokens,
                    "cost_usd": round(cost_usd, 6),
                    "latency_ms": latency_ms,
                },
            },
        )

