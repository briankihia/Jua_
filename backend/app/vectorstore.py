"""Tiny numpy-backed vector store (no native deps).

Holds normalized embeddings in memory with parallel id / document / metadata
arrays, persisted to disk as .npy + .json. Cosine similarity is a single matmul,
which is more than fast enough for a single-org knowledge base.
"""
import json
import os
import threading

import numpy as np

_LOCK = threading.Lock()


class VectorStore:
    def __init__(self, path: str):
        self.path = path
        self.vec_file = os.path.join(path, "vectors.npy")
        self.meta_file = os.path.join(path, "meta.json")
        os.makedirs(path, exist_ok=True)
        self.ids: list[str] = []
        self.documents: list[str] = []
        self.metadatas: list[dict] = []
        self.vectors: np.ndarray = np.zeros((0, 0), dtype=np.float32)
        self._load()

    def _load(self) -> None:
        if os.path.exists(self.meta_file) and os.path.exists(self.vec_file):
            with open(self.meta_file) as f:
                blob = json.load(f)
            self.ids = blob["ids"]
            self.documents = blob["documents"]
            self.metadatas = blob["metadatas"]
            self.vectors = np.load(self.vec_file)

    def _save(self) -> None:
        np.save(self.vec_file, self.vectors)
        with open(self.meta_file, "w") as f:
            json.dump(
                {"ids": self.ids, "documents": self.documents, "metadatas": self.metadatas}, f
            )

    def add(self, ids, documents, metadatas, embeddings: np.ndarray) -> None:
        with _LOCK:
            emb = _normalize(embeddings.astype(np.float32))
            if self.vectors.size == 0:
                self.vectors = emb
            else:
                self.vectors = np.vstack([self.vectors, emb])
            self.ids += list(ids)
            self.documents += list(documents)
            self.metadatas += list(metadatas)
            self._save()

    def delete_where(self, predicate) -> None:
        with _LOCK:
            keep = [i for i, m in enumerate(self.metadatas) if not predicate(m)]
            self._reindex(keep)

    def update_where(self, predicate, mutate) -> None:
        with _LOCK:
            for m in self.metadatas:
                if predicate(m):
                    mutate(m)
            self._save()

    def _reindex(self, keep: list[int]) -> None:
        self.ids = [self.ids[i] for i in keep]
        self.documents = [self.documents[i] for i in keep]
        self.metadatas = [self.metadatas[i] for i in keep]
        self.vectors = self.vectors[keep] if keep else np.zeros((0, 0), dtype=np.float32)
        self._save()

    def query(self, embedding: np.ndarray, predicate, k: int = 5) -> list[dict]:
        if not self.ids:
            return []
        q = _normalize(embedding.reshape(1, -1).astype(np.float32))[0]
        sims = self.vectors @ q
        order = np.argsort(-sims)
        hits = []
        for idx in order:
            meta = self.metadatas[idx]
            if not predicate(meta):
                continue
            hits.append(
                {"text": self.documents[idx], "meta": meta, "distance": float(1 - sims[idx])}
            )
            if len(hits) >= k:
                break
        return hits


def _normalize(m: np.ndarray) -> np.ndarray:
    norms = np.linalg.norm(m, axis=1, keepdims=True)
    norms[norms == 0] = 1.0
    return m / norms
