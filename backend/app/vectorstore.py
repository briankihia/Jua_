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
        print("[VECTORSTORE] Loading vector store from DB...")
        try:
            from .db import engine
            from .models import VectorStoreState
            from sqlmodel import Session, select
            import io
            
            with Session(engine) as session:
                state = session.exec(select(VectorStoreState).where(VectorStoreState.key == "global_vector_store")).first()
                if state:
                    blob = json.loads(state.meta_json)
                    self.ids = blob["ids"]
                    self.documents = blob["documents"]
                    self.metadatas = blob["metadatas"]
                    
                    if state.vectors_blob:
                        bio = io.BytesIO(state.vectors_blob)
                        self.vectors = np.load(bio)
                    else:
                        self.vectors = np.zeros((0, 0), dtype=np.float32)
                    print(f"[VECTORSTORE] Loaded {len(self.ids)} items from DB state. Vectors shape: {self.vectors.shape}")
                else:
                    self.ids = []
                    self.documents = []
                    self.metadatas = []
                    self.vectors = np.zeros((0, 0), dtype=np.float32)
                    print("[VECTORSTORE] No existing vector store state found in DB. Initialized empty.")
        except Exception as e:
            print(f"[VECTORSTORE] Error loading VectorStore from DB (using empty fallback): {e}")
            self.ids = []
            self.documents = []
            self.metadatas = []
            self.vectors = np.zeros((0, 0), dtype=np.float32)

    def _save(self) -> None:
        print(f"[VECTORSTORE] Saving vector store to DB... (items: {len(self.ids)}, vectors shape: {self.vectors.shape})")
        try:
            from .db import engine
            from .models import VectorStoreState
            from sqlmodel import Session, select
            import io
            
            vectors_bytes = b""
            if self.vectors.size > 0:
                bio = io.BytesIO()
                np.save(bio, self.vectors)
                vectors_bytes = bio.getvalue()
                
            meta_str = json.dumps({
                "ids": self.ids,
                "documents": self.documents,
                "metadatas": self.metadatas
            })
            
            with Session(engine) as session:
                state = session.exec(select(VectorStoreState).where(VectorStoreState.key == "global_vector_store")).first()
                if not state:
                    state = VectorStoreState(
                        key="global_vector_store",
                        vectors_blob=vectors_bytes,
                        meta_json=meta_str
                    )
                    session.add(state)
                else:
                    state.vectors_blob = vectors_bytes
                    state.meta_json = meta_str
                    session.add(state)
                session.commit()
            print("[VECTORSTORE] Save successful.")
        except Exception as e:
            print(f"[VECTORSTORE] Error saving VectorStore to DB: {e}")

    def add(self, ids, documents, metadatas, embeddings: np.ndarray) -> None:
        print(f"[VECTORSTORE] Adding {len(ids)} items to vector store (current size: {len(self.ids)}, incoming embeddings shape: {embeddings.shape})...")
        with _LOCK:
            emb = _normalize(embeddings.astype(np.float32))
            if self.vectors.size == 0:
                self.vectors = emb
            else:
                self.vectors = np.vstack([self.vectors, emb])
            self.ids += list(ids)
            self.documents += list(documents)
            self.metadatas += list(metadatas)
            print(f"[VECTORSTORE] Added items to local lists. New vectors shape: {self.vectors.shape}. Triggering save...")
            self._save()

    def delete_where(self, predicate) -> None:
        print("[VECTORSTORE] delete_where called.")
        with _LOCK:
            keep = [i for i, m in enumerate(self.metadatas) if not predicate(m)]
            deleted_count = len(self.metadatas) - len(keep)
            print(f"[VECTORSTORE] delete_where matched {deleted_count} items to delete. Keeping {len(keep)} items.")
            self._reindex(keep)

    def update_where(self, predicate, mutate) -> None:
        print("[VECTORSTORE] update_where called.")
        with _LOCK:
            updated_count = 0
            for m in self.metadatas:
                if predicate(m):
                    mutate(m)
                    updated_count += 1
            print(f"[VECTORSTORE] update_where mutated {updated_count} items. Saving...")
            self._save()

    def _reindex(self, keep: list[int]) -> None:
        print(f"[VECTORSTORE] Reindexing list with {len(keep)} items...")
        self.ids = [self.ids[i] for i in keep]
        self.documents = [self.documents[i] for i in keep]
        self.metadatas = [self.metadatas[i] for i in keep]
        self.vectors = self.vectors[keep] if keep else np.zeros((0, 0), dtype=np.float32)
        print(f"[VECTORSTORE] Reindexed. New vectors shape: {self.vectors.shape}. Saving...")
        self._save()

    def query(self, embedding: np.ndarray, predicate, k: int = 5) -> list[dict]:
        print(f"[VECTORSTORE] Querying vector store (k={k}, total items: {len(self.ids)})...")
        if not self.ids:
            print("[VECTORSTORE] Query returned empty because vector store is empty.")
            return []
        q = _normalize(embedding.reshape(1, -1).astype(np.float32))[0]
        sims = self.vectors @ q
        order = np.argsort(-sims)
        hits = []
        skipped_by_predicate = 0
        for idx in order:
            meta = self.metadatas[idx]
            if not predicate(meta):
                skipped_by_predicate += 1
                continue
            hits.append(
                {"text": self.documents[idx], "meta": meta, "distance": float(1 - sims[idx])}
            )
            if len(hits) >= k:
                break
        print(f"[VECTORSTORE] Query finished. Found {len(hits)} hits, skipped {skipped_by_predicate} items by predicate.")
        return hits


def _normalize(m: np.ndarray) -> np.ndarray:
    norms = np.linalg.norm(m, axis=1, keepdims=True)
    norms[norms == 0] = 1.0
    return m / norms
