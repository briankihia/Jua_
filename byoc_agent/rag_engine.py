import asyncio
import logging
from typing import AsyncGenerator, Dict, List, Optional, Tuple

log = logging.getLogger("byoc_rag")


class LocalVectorStore:
    def __init__(self, storage_path: str = "./data"):
        self.storage_path = storage_path
        self.docs: List[Dict] = []

    def reset(self):
        self.docs = []

    def search(self, query_emb=None, k: int = 5, min_sim: float = 0.20, user_context: Optional[Dict] = None, scope: str = "workspace") -> List[Dict]:
        return []


class BYOCRAGEngine:
    def __init__(self, data_dir: str = "./data", docs_dir: str = "./private_docs"):
        self.data_dir = data_dir
        self.docs_dir = docs_dir
        self.vector_store = LocalVectorStore(data_dir)

    def scan_and_index_docs(self) -> int:
        return 0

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
        yield (
            "done",
            "",
            {
                "sources": [],
                "stats": {
                    "input_tokens": 0,
                    "output_tokens": 0,
                    "cost_usd": 0.0,
                    "latency_ms": 0,
                },
            },
        )
