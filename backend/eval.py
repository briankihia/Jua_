"""Retrieval eval harness.

Measures whether the right document is retrieved for a labelled set of questions,
plus that out-of-scope questions correctly return nothing (guardrail). Run from the
backend dir:  python eval.py
"""
import os
import tempfile

os.environ["CHROMA_DIR"] = tempfile.mkdtemp()

from app import rag  # noqa: E402

# (question, expected_source or None for "should retrieve nothing")
CASES = [
    ("what is the refund policy?", "onboarding_faq.md"),
    ("how long do I have to get a refund?", "onboarding_faq.md"),
    ("when are reimbursements paid?", "onboarding_faq.md"),
    ("when must investees submit financial updates?", "onboarding_faq.md"),
    ("can I access the office on weekends?", "onboarding_faq.md"),
    ("who do I contact about fellowship intros?", "onboarding_faq.md"),
    ("what is the capital of France?", None),  # out of scope -> guardrail
    ("how do I reset my Netflix password?", None),  # out of scope -> guardrail
]


def main() -> None:
    faq = open("../sample_docs/onboarding_faq.md", "rb").read()
    rag.index_document(1, 1, 10, "onboarding_faq.md", "workspace", False,
                       raw=faq, filename="onboarding_faq.md")

    passed = 0
    for q, expected in CASES:
        hits = rag.retrieve(q, 1, 12, ["workspace"], k=3)
        top = hits[0] if hits else None
        if expected is None:
            ok = top is None
            got = "nothing" if top is None else f'{top["meta"]["source"]} ({top["similarity"]:.2f})'
        else:
            ok = top is not None and top["meta"]["source"] == expected
            got = "nothing" if top is None else f'{top["meta"]["loc"]} ({top["similarity"]:.2f})'
        passed += ok
        print(f'[{"PASS" if ok else "FAIL"}] {q}\n        expected={expected} got={got}')

    print(f"\n{passed}/{len(CASES)} cases passed "
          f"({100 * passed / len(CASES):.0f}% retrieval accuracy)")


if __name__ == "__main__":
    main()
