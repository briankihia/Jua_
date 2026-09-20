"""VectorStore logic removed."""


class VectorStore:
    def __init__(self, path: str = ""):
        self.ids = []
        self.documents = []
        self.metadatas = []

    def add(self, ids, documents, metadatas, embeddings=None) -> None:
        pass

    def delete_where(self, predicate) -> None:
        pass

    def update_where(self, predicate, mutate) -> None:
        pass

    def query(self, embedding, predicate, k: int = 5) -> list[dict]:
        return []
