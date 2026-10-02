"""LLM calling and answer generation logic removed."""
import logging
from dataclasses import dataclass

log = logging.getLogger(__name__)


@dataclass
class LLMCallStats:
    """Timing and cost stats."""
    provider: str = "none"
    model: str = "none"
    input_tokens: int = 0
    output_tokens: int = 0
    latency_ms: float = 0.0
    cost_usd: float = 0.0


def answer(question: str, hits: list[dict]) -> tuple[str, LLMCallStats]:
    return "", LLMCallStats()


def answer_stream(question: str, hits: list[dict]):
    yield LLMCallStats()
