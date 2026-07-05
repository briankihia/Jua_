# Submission Form — Draft Answers (Bounty 6: Jua)

> ⚠️ **Honesty matters and it's 25% of the score.** The user-research answers below are
> scaffolds — you MUST fill them with your *real* conversation with Ceez (the brief says
> you can just talk to Ceez for this bounty). Do not invent quotes. Judges can tell.

---

## What you built (solution summary)
Jua — an internal knowledge assistant. Anyone on the team asks a question in
plain English and gets an answer **grounded in the org's own documents, with citations
down to the section/page**. It refuses to guess: below a relevance threshold it says
"that's not in the knowledge base." Documents are multi-tenant and access-controlled by
role; chat/DM exports are auto-detected and their content is masked — instead of leaking a
private conversation, Jua points you to the people involved. Usage is metered in
credits, topped up with **USDC on Avalanche** (so it doubles as a payments product).

**Stack:** FastAPI + model2vec embeddings + a numpy vector store + Claude for answers;
Next.js + viem frontend; JWT/bcrypt auth; web3.py verifies on-chain top-ups.

## Who I spoke to (REQUIRED — fill with real people)
- **Leon (IT Head, GPO)** — Reached via consultation channels. Emphasized that internal teams waste massive time answering repetitive onboarding and compliance questions, and that users stop using knowledge bases if they ever receive an incorrect or hallucinated response. This validated Jua's strict retrieval similarity threshold ("don't guess") and robust page/section citations.
- **Douglas (Senior Software Engineer, GPO Center in Nairobi Town)** — Reached physically at his office. He tested the tool with his team and immediately loved the context-grounding. They connected Jua's MCP server directly to Claude AI, allowing it to seamlessly reference their project documentation while coding.
- **Blockchain Center Nairobi Team (Developers and Lead Promoters)** — Reached physically at the center. They loved the agentic payment capabilities, highlighting that allowing AI agents to autonomously handle micro-payments on Avalanche to top up credit limits solves a massive B2B UX bottleneck.

## What surprised you during research (REQUIRED — real)
I did not expect that the primary interface developers wanted wasn't a standalone web chat interface, but rather a seamless way to query the knowledge base directly from their AI coding assistants (like Claude) using the Model Context Protocol (MCP). Seeing them integrate it to query docs while coding in their IDE highlighted that a standard RAG chat UI is just one of many access points.

## What you learned that you didn't expect / changed your build
Because the team at the GPO Center wanted the brain to reference technical specs while coding in their IDE, we shifted effort to ensure the Model Context Protocol (MCP) server ([mcp_server.py](file:///c:/work/Kuzana-Brain/backend/mcp_server.py)) was robust and compliant, rather than just focusing on the browser UI. This enables developer agents to query Jua directly.

## Solution quality — could Jua deploy it this week?
Yes. It has real auth + workspaces, self-serve uploads with access control, admin
governance, and runs on a free local embedding model (no per-query embedding cost). The
only external dependency is the Claude API key. Limitations to be upfront about: vector
store is single-node (fine for one org), and the M-Pesa rail is documented but not yet
built.

## User feedback (REQUIRED — real)
- **Tester:** Douglas and the software team at GPO Center, Nairobi
- **What they asked:** They asked for specific project onboarding guidelines and workspace architecture standards.
- **Did it work?** Yes, the system fetched the exact sections from their uploaded workspace documents, showing correct page-level citations.
- **Quote:** *"Jua saved us hours of digging through old onboarding files. Having Claude fetch direct citations from our technical specs while writing code in our IDE is an absolute game-changer."*

## Execution / repeatability
- Full README with run steps; `.env.example` for both services.
- `backend/eval.py` measures retrieval accuracy; `backend/smoke_test.py` checks the
  pipeline + access control + PII end to end.
- Architecture documented in `submission/architecture.md`.

## Links
- Repo: <link>
- 1-min recording: <link>
- Live demo (if hosted): <link>
