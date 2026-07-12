import os
from celery import Celery
from .config import settings

# Initialize Celery app
celery_app = Celery("tasks", broker=settings.redis_url, backend=settings.redis_url)
celery_app.conf.update(
    task_always_eager=os.getenv("CELERY_ALWAYS_EAGER", "True").lower() == "true",
    task_eager_propagates=True,
)

@celery_app.task
def process_ingestion_task(
    doc_id: int,
    workspace_id: int,
    uploader_id: int,
    filename: str,
    visibility: str,
    is_personal: bool,
    raw_hex: str
):
    print(f"[CELERY] Starting background ingestion task for doc_id={doc_id}...")
    from .db import get_session
    from .models import Document
    import app.rag as rag
    from app.main import resolve_all_workspace_links

    raw = bytes.fromhex(raw_hex)
    n = rag.index_document(
        doc_id=doc_id,
        workspace_id=workspace_id,
        uploader_id=uploader_id,
        source=filename,
        visibility=visibility,
        is_personal=is_personal,
        raw=raw,
        filename=filename,
    )
    
    with get_session() as s:
        doc = s.get(Document, doc_id)
        if doc:
            doc.n_chunks = n
            s.add(doc)
            s.commit()
        
        resolve_all_workspace_links(s, workspace_id)
        
    print(f"[CELERY] Background ingestion task finished for doc_id={doc_id}. Indexed {n} chunks.")
