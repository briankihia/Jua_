# Kuzana Brain — Architecture

## System overview

```mermaid
flowchart TD
    subgraph Client["Frontend — Next.js + viem"]
        UI["Chat UI · upload · admin · wallet"]
    end

    subgraph API["Backend — FastAPI"]
        AUTH["Auth\nJWT + bcrypt"]
        INGEST["Ingestion\nparse → chunk → embed"]
        QUERY["Query\nretrieve → guard → answer"]
        PAY["Payments\ntx verification"]
        ADMIN["Admin\ngovernance + usage"]
    end

    subgraph Data["Storage"]
        SQL["SQLite\nusers · workspaces · docs · credits · usage"]
        VEC["Vector store\nnumpy + model2vec embeddings"]
    end

    CLAUDE["Claude API\ngrounded answers (streamed)"]
    CHAIN["Avalanche Fuji\nUSDC ERC-20 + treasury"]

    UI -->|"Bearer JWT"| AUTH
    UI -->|upload| INGEST
    UI -->|"question (SSE)"| QUERY
    UI -->|tx hash| PAY
    UI -->|"manage docs"| ADMIN

    INGEST --> VEC
    INGEST --> SQL
    QUERY -->|"top-k, access-filtered"| VEC
    QUERY -->|"context + question"| CLAUDE
    QUERY -->|"deduct credit"| SQL
    PAY -->|"verify transfer"| CHAIN
    PAY -->|"add credits (replay-guarded)"| SQL
    ADMIN --> SQL
    ADMIN --> VEC
```

## Query flow (the core loop)
1. User asks a question (frontend opens an SSE stream to `/query/stream`).
2. Backend checks the workspace credit balance (402 if empty).
3. Retrieve top-k chunks from the vector store, **filtered by workspace + role/visibility**.
4. **Guardrail:** drop chunks below the similarity floor. If nothing relevant → "I don't
   have that in the knowledge base" and **don't charge**.
5. **PII:** if a personal-conversation doc is among the top hits, don't use its content —
   append a "go talk to <participants>" nudge instead.
6. Stream the grounded, cited answer from Claude; deduct 1 credit; persist history.

## Payment flow (Avalanche)
1. User pays USDC to the treasury address on Fuji (wallet via viem).
2. Frontend sends the tx hash to `/topup/verify`.
3. Backend reads the on-chain receipt (web3.py), confirms a successful USDC `Transfer` to
   the treasury, decodes the amount → credits. The tx hash is stored to prevent replay.

## Key design choices
| Decision | Why |
|---|---|
| model2vec + numpy store | Fast, free, offline embeddings; no GPU/compiler/API key for retrieval. |
| Similarity floor + "don't know" | The brief's #1 pitfall is confident wrong answers. |
| Section/page-level citations | Trust — users can verify the source. |
| Auto-detect chat exports | Privacy by default, even if the uploader forgets to flag it. |
| On-chain verification (not client-trust) | Can't be spoofed; replay-guarded. |

## Production next steps
- Swap the numpy store for pgvector/Qdrant at multi-org scale.
- Add the **M-Pesa (Daraja)** rail alongside USDC for Kenyan SMEs.
- Background ingestion for large/many documents; per-token credit weighting.
