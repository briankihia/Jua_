import os
import tempfile
import sys

# Redirect database and chroma paths to temporary folders for evaluation
os.environ["CHROMA_DIR"] = tempfile.mkdtemp()
os.environ["DB_URL"] = f"sqlite:///{os.path.join(tempfile.mkdtemp(), 'eval_tables_jua.db')}"

from app import rag
from app.db import init_db, get_session
from app.models import Document

# 1. Setup the mock document representing the problematic elements in the Playbook
PLAYBOOK_CONTENT = """# Kuzana Playbook (Evaluation Copy)

## Brand Identity & Design
Our design guidelines emphasize high data-to-ink ratio.
Remove ● 3D effects, ● background images, ● shadow effects, ● unnecessary borders, ● unnecessary grid lines.

### Brand Colors
- Primary Color: #4a6290
- Accent Color: #fe7272
- Warning Color: #fdc469

## Ingestion Pipeline Stages
We use a structured process to evaluate and onboard new investees:

| Stage | Purpose | Deadline |
|---|---|---|
| Screening App | Get email | Wk 1 |
| Full App | Get financial details to screen | Wk 1 |
| Call | Assess needs, screen for personality, computer literacy | Wk 2 |
| Ask for Docs | Request documents (last year's management accounts, CR12) | Wk 2 |
| DD Visit | Verify on-ground operations, match bank statements | Wk 3 |
| Reference Check | Speak with 3 creditors, run credit checks | Wk 3 |
| Finance Check | Financial Controller Review tax compliance | Wk 4 |

## Internal Communication Rules
● Respond quickly, in 24 hours. Quick response signals competence. Acceptable responses are:
1. The answer
2. When you will send it
3. Or that it's unknowable

## Information Security Tiers
Information we store is classified into tiers based on sensitivity:
- Tier 1: Public info
- Tier 2: Internal info
- Tier 3: Management restricted
- Tier 4: Personal Information (Phone numbers, personal emails, family information, addresses, medical issues)

## Our "Finding Answers" Algorithm
The 5-step algorithm for finding answers when you get stuck:
1. Search the wiki
2. Ask the peer group
3. Search slack
4. Ask in the department channel
5. Go ask Kyle (use as a last resort, else it's a cardinal sin)
"""

CASES = [
    # Hex Color Codes
    ("what is the hex code for primary brand color?", "#4a6290"),
    ("what is the fe7272 color?", "#fe7272"),
    # Visual elements to remove
    ("what visual elements should I remove?", "3D effects"),
    # Table parsing & header association (Week 2, Call, Ask for Docs)
    ("what is the purpose of Call in week 2?", "Call"),
    ("what happens in week 2?", "Wk 2"),
    ("when is Ask for Docs deadline?", "Wk 2"),
    # 24-hour response rule
    ("what is the 24-hour email response rule?", "24 hours"),
    # Tier 4 examples
    ("give me examples of Tier 4 personal info", "Tier 4"),
    # Finding Answers algorithm
    ("what is the 5-step finding answers algorithm?", "Finding Answers"),
]

def main():
    sys.stdout.reconfigure(encoding='utf-8')
    init_db()
    
    # Save document in sqlite and index it
    with get_session() as s:
        doc = Document(
            id=1,
            workspace_id=1,
            uploader_id=10,
            source="kuzana_playbook_eval.md",
            visibility="workspace",
            is_personal=False,
            content=PLAYBOOK_CONTENT
        )
        s.add(doc)
        s.commit()
        
    rag.index_document(1, 1, 10, "kuzana_playbook_eval.md", "workspace", False, text=PLAYBOOK_CONTENT)
    
    passed = 0
    print("\n--- Running Structured Table & Short Keyword Retrieval Evaluation ---")
    for q, expected_substring in CASES:
        hits = rag.retrieve(q, 1, 12, ["workspace"], k=3)
        top_hit = hits[0] if hits else None
        
        ok = False
        got = "nothing"
        if top_hit:
            got = top_hit["text"]
            # Check if either child text (hit['text']) or parent text contains the substring
            parent_text = top_hit["meta"].get("parent_text", "")
            ok = (expected_substring.lower() in got.lower()) or (expected_substring.lower() in parent_text.lower())
            
        passed += ok
        status = "PASS" if ok else "FAIL"
        snippet = got.replace('\n', ' [NL] ')[:120]
        print(f"[{status}] Query: '{q}'\n       Expected Substring: '{expected_substring}' | Got: '{snippet}...'")
        print("-" * 60)
        
    print(f"\n{passed}/{len(CASES)} cases passed "
          f"({100 * passed / len(CASES):.0f}% retrieval accuracy)")
          
    if passed == len(CASES):
        print("\n[SUCCESS] All table-aware and short-keyword queries succeeded perfectly!")
        sys.exit(0)
    else:
        print(f"\n[FAILURE] Only {passed}/{len(CASES)} queries succeeded.")
        sys.exit(1)

if __name__ == "__main__":
    main()
