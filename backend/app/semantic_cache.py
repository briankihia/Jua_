"""Semantic query cache backed by Redis.

How it works:
  1. On every query, embed the question with the same model2vec embedder used by RAG.
  2. Scan the per-workspace cache index in Redis (a small JSON list of {key, embedding}).
  3. If any stored question's cosine similarity >= SIMILARITY_THRESHOLD, return the
     cached answer immediately — no LLM call needed.
  4. On cache miss, the caller stores the answer with set_cached_answer() so future
     semantically-equivalent questions are served instantly.

Cache keys:
  semantic_cache:{workspace_id}:index  -> JSON list of {key, embedding}
  semantic_cache:{workspace_id}:{key}  -> JSON {question, answer, sources}

TTL: 24 hours (configurable). The index itself is refreshed on every write.
Thread-safe: all Redis ops are atomic at the key level; the index update uses a
  simple get-mutate-set pattern which is safe enough for low-concurrency workloads.
"""
from __future__ import annotations

import hashlib
import json
import logging
import time
import numpy as np
from typing import Any

log = logging.getLogger(__name__)

SIMILARITY_THRESHOLD = 0.97  # cosine similarity required to serve a cached answer
CACHE_TTL_SECONDS = 86_400   # 24 hours
INDEX_KEY_TMPL = "semantic_cache:{workspace_id}:index"
ENTRY_KEY_TMPL = "semantic_cache:{workspace_id}:{key}"


def _cosine(a: np.ndarray, b: np.ndarray) -> float:
    na = np.linalg.norm(a)
    nb = np.linalg.norm(b)
    if na == 0 or nb == 0:
        return 0.0
    return float(np.dot(a, b) / (na * nb))


def get_cached_answer(
    r,  # redis.Redis client (or None if unavailable)
    workspace_id: int,
    question: str,
    question_embedding: np.ndarray,
) -> dict[str, Any] | None:
    """Return cached {answer, sources} if a semantically equivalent question was
    answered before; None otherwise.

    Args:
        r: Redis client. If None, the cache is a no-op.
        workspace_id: Scopes the cache so different workspaces never share answers.
        question: Raw question string (used only for logging).
        question_embedding: Already-computed embedding vector for the question.
    """
    if r is None:
        return None

    t0 = time.perf_counter()
    try:
        index_key = INDEX_KEY_TMPL.format(workspace_id=workspace_id)
        raw = r.get(index_key)
        if not raw:
            return None

        index: list[dict] = json.loads(raw)
        best_sim = 0.0
        best_entry_key: str | None = None

        for item in index:
            stored_emb = np.array(item["embedding"], dtype=np.float32)
            sim = _cosine(question_embedding, stored_emb)
            if sim > best_sim:
                best_sim = sim
                best_entry_key = item["key"]

        if best_sim >= SIMILARITY_THRESHOLD and best_entry_key:
            entry_key = ENTRY_KEY_TMPL.format(workspace_id=workspace_id, key=best_entry_key)
            cached = r.get(entry_key)
            if cached:
                latency_ms = round((time.perf_counter() - t0) * 1000, 1)
                log.info(
                    "semantic_cache.hit",
                    extra={
                        "workspace_id": workspace_id,
                        "similarity": round(best_sim, 4),
                        "latency_ms": latency_ms,
                    },
                )
                return json.loads(cached)

    except Exception as exc:
        log.warning("semantic_cache.get_error", extra={"error": str(exc)})

    return None


def set_cached_answer(
    r,  # redis.Redis client (or None)
    workspace_id: int,
    question: str,
    question_embedding: np.ndarray,
    answer: str,
    sources: list[dict],
    ttl: int = CACHE_TTL_SECONDS,
) -> None:
    """Store the answer in the semantic cache for future near-duplicate questions.

    Args:
        r: Redis client. If None, this is a no-op.
        workspace_id: Workspace scope.
        question: The original question text.
        question_embedding: Pre-computed embedding for the question.
        answer: The generated answer text.
        sources: List of source dicts (serialisable).
        ttl: Cache entry lifetime in seconds.
    """
    if r is None:
        return

    try:
        # Derive a short stable key from the question text
        key = hashlib.sha256(question.encode("utf-8")).hexdigest()[:16]
        index_key = INDEX_KEY_TMPL.format(workspace_id=workspace_id)
        entry_key = ENTRY_KEY_TMPL.format(workspace_id=workspace_id, key=key)

        # Store the answer payload
        payload = json.dumps({"question": question, "answer": answer, "sources": sources})
        r.setex(entry_key, ttl, payload)

        # Update the index (get-mutate-set)
        raw = r.get(index_key)
        index: list[dict] = json.loads(raw) if raw else []
        # Remove any existing entry for this key (dedup)
        index = [item for item in index if item.get("key") != key]
        index.append({"key": key, "embedding": question_embedding.tolist()})
        # Cap index size at 500 entries to bound memory
        if len(index) > 500:
            index = index[-500:]
        r.setex(index_key, ttl, json.dumps(index))

        log.info(
            "semantic_cache.set",
            extra={"workspace_id": workspace_id, "key": key, "index_size": len(index)},
        )
    except Exception as exc:
        log.warning("semantic_cache.set_error", extra={"error": str(exc)})
