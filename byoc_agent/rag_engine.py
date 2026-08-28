import asyncio
import json
import logging
import os
import re
import time
from typing import AsyncGenerator, Dict, List, Tuple
import numpy as np

log = logging.getLogger("byoc_rag")


def _normalize(m: np.ndarray) -> np.ndarray:
    norms = np.linalg.norm(m, axis=-1, keepdims=True)
    norms[norms == 0] = 1.0
    return m / norms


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

    def search(self, query_emb: np.ndarray, k: int = 5, min_sim: float = 0.25) -> List[Dict]:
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
            hits.append(hit)
            if len(hits) >= k:
                break
        return hits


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
        
        # Deterministic 256-dim embedding fallback for tests / standalone mode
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
        """Indexes all markdown and text files in docs_dir."""
        if not os.path.exists(self.docs_dir):
            os.makedirs(self.docs_dir, exist_ok=True)
            return len(self.vector_store.docs)

        new_chunks = []
        for root, _, files in os.walk(self.docs_dir):
            for file in files:
                if file.lower().endswith((".md", ".txt", ".json", ".csv")):
                    path = os.path.join(root, file)
                    rel_path = os.path.relpath(path, self.docs_dir)
                    try:
                        with open(path, "r", encoding="utf-8", errors="ignore") as f:
                            content = f.read()
                        
                        # Chunk per 300 words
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
                            })
                    except Exception as e:
                        log.warning(f"[BYOC.INGEST] Failed to read {rel_path}: {e}")

        if new_chunks:
            texts = [c["text"] for c in new_chunks]
            embs = self.embed(texts)
            self.vector_store = LocalVectorStore(self.data_dir) # fresh reload
            self.vector_store.add(new_chunks, embs)
            log.info(f"[BYOC.INGEST] Indexed {len(new_chunks)} chunks from {self.docs_dir}")

        return len(self.vector_store.docs)

    async def query_stream(
        self,
        question: str,
        user_context: dict,
        scope: str = "workspace",
        llm_provider: str = "anthropic",
        api_key: str = "",
        model_name: str = "claude-3-5-sonnet-20241022",
    ) -> AsyncGenerator[Tuple[str, str, Dict], None]:
        """
        Yields (event_type, payload_content, stats_or_sources)
        event_types: 'token', 'done', 'error'
        """
        start_time = time.time()
        q_emb = self.embed([question])[0]
        hits = self.vector_store.search(q_emb, k=5)

        sources = [
            {
                "n": idx + 1,
                "source": h.get("source", "Private Document"),
                "loc": h.get("loc", ""),
                "snippet": h.get("text", "")[:200],
                "similarity": round(float(h.get("similarity", 0.0)), 3),
            }
            for idx, h in enumerate(hits)
        ]

        if not hits:
            not_found_msg = (
                "I don't have anything about that in your private VPC knowledge base yet. "
                "Try placing documents into your customer runner docs directory."
            )
            for word in not_found_msg.split(" "):
                yield ("token", word + " ", {})
                await asyncio.sleep(0.02)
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
        if llm_provider == "anthropic" and api_key:
            try:
                import anthropic
                client = anthropic.Anthropic(api_key=api_key)
                with client.messages.stream(
                    model=model_name,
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
