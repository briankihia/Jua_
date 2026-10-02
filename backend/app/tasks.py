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
    from .db import get_session
    from .models import Document

    with get_session() as s:
        doc = s.get(Document, doc_id)
        if doc:
            doc.n_chunks = 0
            s.add(doc)
            s.commit()

