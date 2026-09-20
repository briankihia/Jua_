"""Semantic cache logic removed."""
from __future__ import annotations
from typing import Any


def get_cached_answer(
    r,
    workspace_id: int,
    question: str,
    question_embedding: Any = None,
) -> dict[str, Any] | None:
    return None


def set_cached_answer(
    r,
    workspace_id: int,
    question: str,
    question_embedding: Any = None,
    answer: str = "",
    sources: list[dict] | None = None,
    ttl: int = 86400,
) -> None:
    pass

