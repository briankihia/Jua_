"""Retrieval eval harness.

Measures whether the right document is retrieved for a labelled set of questions,
plus that out-of-scope questions correctly return nothing (guardrail). Run from the
backend dir:  python eval.py
"""
import os
import tempfile

os.environ["CHROMA_DIR"] = tempfile.mkdtemp()
os.environ["DB_URL"] = f"sqlite:///{os.path.join(tempfile.mkdtemp(), 'eval_jua.db')}"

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
    ("what is modularity?", "principles.md"),
]


def main() -> None:
    from app.db import init_db, get_session
    from app.models import Document
    init_db()

    faq = open("../sample_docs/onboarding_faq.md", "rb").read()
    
    with get_session() as s:
        doc1 = Document(
            id=1,
            workspace_id=1,
            uploader_id=10,
            source="onboarding_faq.md",
            visibility="workspace",
            is_personal=False,
            content=faq.decode("utf-8", errors="ignore")
        )
        s.add(doc1)
        
        doc3_content = """# Software Engineering Principles
These are the core principles of software development:
o Modularity: Breaking down a system into smaller, self-contained modules that can be developed and tested independently.
o Abstraction: Hiding internal implementation details and exposing only the necessary interface to the user.
o Encapsulation: Bundling data and methods that operate on that data together inside a single unit or class."""
        doc3 = Document(
            id=3,
            workspace_id=1,
            uploader_id=10,
            source="principles.md",
            visibility="workspace",
            is_personal=False,
            content=doc3_content
        )
        s.add(doc3)
        s.commit()

    rag.index_document(1, 1, 10, "onboarding_faq.md", "workspace", False,
                       raw=faq, filename="onboarding_faq.md")
    rag.index_document(3, 1, 10, "principles.md", "workspace", False,
                       text=doc3_content)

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

    # Graph RAG link test
    print("\n--- Running Graph RAG Link Resolution Test ---")
    from app.main import resolve_all_workspace_links
    
    with get_session() as s:
        doc2 = Document(
            id=2,
            workspace_id=1,
            uploader_id=10,
            source="keycard_instructions.md",
            visibility="workspace",
            is_personal=False,
            content="To get a keycard for office access, please refer to [[onboarding_faq.md]] which contains all workplace policies."
        )
        s.add(doc2)
        s.commit()
        
        # Index doc2
        rag.index_document(2, 1, 10, "keycard_instructions.md", "workspace", False,
                           text=doc2.content)
                           
        # Resolve workspace links
        resolve_all_workspace_links(s, 1)
        
    graph_hits = rag.retrieve("office access keycard instructions", 1, 10, ["workspace"], k=2)
    has_faq = any(h["meta"]["source"] == "onboarding_faq.md" for h in graph_hits)
    has_keycard = any(h["meta"]["source"] == "keycard_instructions.md" for h in graph_hits)
    
    if has_faq and has_keycard:
        print("[PASS] Graph RAG retrieved linked onboarding_faq.md context alongside keycard_instructions.md!")
    else:
        print(f"[FAIL] Graph RAG failed. Hits retrieved: {[h['meta']['source'] for h in graph_hits]}")


if __name__ == "__main__":
    main()
