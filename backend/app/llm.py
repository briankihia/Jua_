"""Grounded answer generation with inline [n] citations.

Provider is auto-detected: OpenAI if OPENAI_API_KEY is set, otherwise Anthropic
(Claude). If neither is configured, an offline fallback echoes the top passage so
the pipeline stays testable.
"""
import re
from .config import settings

SYSTEM = (
    "You are Jua, an internal knowledge assistant. Answer the question using "
    "ONLY the numbered context passages provided. Cite the passages you use with inline "
    "markers like [1], [2] embedded WITHIN your answer text.\n\n"
    "CRITICAL ANSWERING RULES:\n"
    "1. Complete Answers: Always write a clear, helpful response in plain English with embedded citations.\n"
    "2. Helpful Partial Synthesis: If the context contains related information (e.g. NDA policy, contact methods, board workflows) but does not define the exact sub-detail asked (e.g. a specific dollar fine penalty), DO NOT start with 'I don't have that information in the knowledge base'. Instead, directly explain what detail is not specified AND explicitly state the related policy or facts that ARE in the context with citations.\n"
    "   Example: 'The document does not specify a financial penalty for breaching an NDA. However, it states that Kuzana typically does not sign NDAs, though if an applicant requests one, a standard template link is provided [5].'\n"
    "3. Full Refusal (Only when zero context exists): ONLY say 'I don't have that information in the knowledge base' if the context passages contain NO related facts or policy whatsoever about the topic.\n"
    "4. Concise & Grounded: Never invent facts. Keep answers concise and direct.\n"
    "5. Formatting: Do NOT append any bibliography or list of sources at the end."
)

# Mistral and OpenAI share the same (OpenAI) wire format, so one client covers both.
if settings.mistral_api_key:
    from openai import OpenAI

    PROVIDER = "openai_compatible"
    _client = OpenAI(api_key=settings.mistral_api_key, base_url="https://api.mistral.ai/v1")
    _model = settings.mistral_model
elif settings.openai_api_key:
    from openai import OpenAI

    PROVIDER = "openai_compatible"
    _client = OpenAI(api_key=settings.openai_api_key)
    _model = settings.openai_model
elif settings.anthropic_api_key:
    from anthropic import Anthropic

    PROVIDER = "anthropic"
    _client = Anthropic(api_key=settings.anthropic_api_key)
    _model = settings.answer_model
else:
    PROVIDER = "offline"
    _client = None
    _model = ""


def _label(meta: dict) -> str:
    src = meta.get("source", "unknown")
    loc = meta.get("loc", "")
    return f"{src} › {loc}" if loc else src


def build_context(hits: list[dict]) -> str:
    label_to_num = {}
    blocks = []
    for h in hits:
        lbl = _label(h["meta"])
        if lbl not in label_to_num:
            label_to_num[lbl] = len(label_to_num) + 1
        num = label_to_num[lbl]
        blocks.append(f"[{num}] (source: {lbl})\n{h['text']}")
    return "\n\n".join(blocks)


def _prompt(question: str, hits: list[dict]) -> str:
    return f"Context passages:\n\n{build_context(hits)}\n\nQuestion: {question}"


def _extractive(hits: list[dict]) -> str:
    """No-LLM fallback: return the most relevant passages verbatim, grounded + cited."""
    blocks = [h["text"].strip() for h in hits[:2]]
    return "Here's the most relevant information I found:\n\n" + "\n\n".join(blocks)


_BARE_CITATION_RE = re.compile(r"^\s*(\[\d+\]\s*)+$")


def _is_bare_citation(text: str) -> bool:
    """Return True if the LLM response is nothing but citation markers like [1] or [1][2]."""
    return bool(_BARE_CITATION_RE.match(text.strip()))


def answer(question: str, hits: list[dict]) -> str:
    if not hits:
        return "I don't have anything in the knowledge base about that yet."
    prompt = _prompt(question, hits)

    if PROVIDER == "openai_compatible":
        resp = _client.chat.completions.create(
            model=_model,
            max_tokens=600,
            messages=[{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt}],
        )
        result = resp.choices[0].message.content or ""
        # If the LLM returned only a bare citation (e.g. "[1]"), retry once with an
        # explicit instruction to provide a text answer.
        if _is_bare_citation(result):
            retry_prompt = prompt + "\n\nIMPORTANT: Write a complete sentence or list answering the question above. Do NOT respond with just a citation number."
            resp2 = _client.chat.completions.create(
                model=_model,
                max_tokens=600,
                messages=[{"role": "system", "content": SYSTEM}, {"role": "user", "content": retry_prompt}],
            )
            result = resp2.choices[0].message.content or ""
        # Final fallback: if still bare citation after retry, use extractive
        if _is_bare_citation(result):
            return _extractive(hits)
        return result

    if PROVIDER == "anthropic":
        msg = _client.messages.create(
            model=_model, max_tokens=600, system=SYSTEM,
            messages=[{"role": "user", "content": prompt}],
        )
        return "".join(b.text for b in msg.content if b.type == "text")

    return _extractive(hits)


def answer_stream(question: str, hits: list[dict]):
    """Yield the grounded answer incrementally.

    Uses the configured LLM; if it's unavailable or fails before producing any
    tokens (e.g. no key, or quota exceeded), falls back to returning the most
    relevant passages verbatim so the product still gives a useful, cited answer.
    """
    if not hits:
        yield "I don't have anything in the knowledge base about that yet."
        return
    prompt = _prompt(question, hits)
    produced = False
    collected = []

    try:
        if PROVIDER == "openai_compatible":
            stream = _client.chat.completions.create(
                model=_model, max_tokens=600, stream=True,
                messages=[{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt}],
            )
            for chunk in stream:
                delta = chunk.choices[0].delta.content
                if delta:
                    produced = True
                    collected.append(delta)
                    yield delta
            # Post-stream check: if only bare citations were produced, emit extractive fallback
            full_response = "".join(collected)
            if _is_bare_citation(full_response):
                yield "\n\n"
                for word in _extractive(hits).split(" "):
                    yield word + " "
            return
        if PROVIDER == "anthropic":
            with _client.messages.stream(
                model=_model, max_tokens=600, system=SYSTEM,
                messages=[{"role": "user", "content": prompt}],
            ) as stream:
                for text in stream.text_stream:
                    produced = True
                    yield text
            return
    except Exception:
        if produced:
            raise  # partial answer already sent; let the caller surface the error

    # Offline, or the LLM failed before emitting anything -> extractive fallback.
    for word in _extractive(hits).split(" "):
        yield word + " "


