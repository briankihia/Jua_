# Submission Form — Draft Answers (Bounty 6: Kuzana Brain)

> ⚠️ **Honesty matters and it's 25% of the score.** The user-research answers below are
> scaffolds — you MUST fill them with your *real* conversation with Ceez (the brief says
> you can just talk to Ceez for this bounty). Do not invent quotes. Judges can tell.

---

## What you built (solution summary)
Kuzana Brain — an internal knowledge assistant. Anyone on the team asks a question in
plain English and gets an answer **grounded in the org's own documents, with citations
down to the section/page**. It refuses to guess: below a relevance threshold it says
"that's not in the knowledge base." Documents are multi-tenant and access-controlled by
role; chat/DM exports are auto-detected and their content is masked — instead of leaking a
private conversation, the Brain points you to the people involved. Usage is metered in
credits, topped up with **USDC on Avalanche** (so it doubles as a payments product).

**Stack:** FastAPI + model2vec embeddings + a numpy vector store + Claude for answers;
Next.js + viem frontend; JWT/bcrypt auth; web3.py verifies on-chain top-ups.

## Who I spoke to (REQUIRED — fill with real people)
List 2–5 stakeholders and the single key insight from each. Example structure:
- **Ceez (Kuzana CEO)** — <what he said the real bottleneck is; e.g. "new hires DM me
  the same operational questions every week">
- **<Name, role>** — <key insight>
- **<Name, role>** — <key insight>

## What surprised you during research (REQUIRED — real)
Write the one thing you did NOT expect. Strong candidates to look for in your interviews:
- That the painful part isn't search, it's *trust* — people don't ask because they're not
  sure the answer is current/authoritative. (If this comes up, it validates the citation +
  "I don't know" guardrail being the core, not the chat UI.)
- That a lot of real knowledge lives in WhatsApp, which is exactly why the privacy-masking
  feature matters. (Only claim this if a stakeholder actually says it.)

## What you learned that you didn't expect / changed your build
Tie a research insight to a concrete product decision you made. Example:
"Because <stakeholder> said wrong answers would destroy trust, I prioritised retrieval
accuracy and a 'don't guess' guardrail over UI polish — and built an eval harness
(`backend/eval.py`, currently 100% on the test set) to keep it honest."

## Solution quality — could Kuzana deploy it this week?
Yes. It has real auth + workspaces, self-serve uploads with access control, admin
governance, and runs on a free local embedding model (no per-query embedding cost). The
only external dependency is the Claude API key. Limitations to be upfront about: vector
store is single-node (fine for one org), and the M-Pesa rail is documented but not yet
built.

## User feedback (REQUIRED — real)
Have ≥1 real person use it. Record: what they asked, whether the answer was right, and one
quote. Add screenshots or the recording.

## Execution / repeatability
- Full README with run steps; `.env.example` for both services.
- `backend/eval.py` measures retrieval accuracy; `backend/smoke_test.py` checks the
  pipeline + access control + PII end to end.
- Architecture documented in `submission/architecture.md`.

## Links
- Repo: <link>
- 1-min recording: <link>
- Live demo (if hosted): <link>
