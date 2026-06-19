# Kuzana Brain 🧠 — institutional knowledge, paid for on Avalanche

An internal "company Brain": ask plain-language questions, get **cited** answers
grounded in your organisation's documents. Usage is metered in **credits**, and
credits are topped up by paying **USDC stablecoin on Avalanche (Fuji testnet)**.

Built for **Kuzana x MiniHack Bounty 6 (Institutional Knowledge System)** and the
**Nights of Code — Payments on Avalanche** event in one product.

## Why this design
- **RAG with citations** — every answer shows which document **and section/page** it
  came from (e.g. `policy.docx › Travel Policy`).
- **Honest guardrail** — below a relevance threshold the Brain says *"not in the
  knowledge base"* instead of hallucinating. (100% on the bundled eval set.)
- **Streaming answers** — responses stream token-by-token over SSE.
- **Real auth** — email+password (bcrypt) + JWT; sign-up creates a workspace.
- **Multi-tenant** — a *workspace* = a customer org; members have roles
  (`admin` / `management` / `member`).
- **Self-serve uploads** — anyone adds docs (`.pdf` / `.md` / `.txt` / `.docx`) with a
  visibility scope (`private` / `management` / `workspace`); admins **govern**
  (promote/remove) and see **usage analytics**.
- **Access control** — retrieval is filtered by role + visibility.
- **PII masking** — chat/DM exports are **auto-detected**; their content is never
  surfaced — instead the Brain suggests *"go talk to Kyle and Felicity"*.
- **Credit metering + Avalanche payments** — 1 credit = 1 grounded query; top up
  with USDC on Fuji (backend verifies the on-chain transfer, replay-protected).

## Stack
- **Backend**: FastAPI + SQLModel (SQLite), model2vec embeddings + a numpy vector
  store (no native deps), Claude for answers, web3.py for payment verification.
- **Frontend**: Next.js (App Router, TS) + viem for the wallet.
- **Contract**: `contracts/MockUSDC.sol` — 6-decimal ERC-20 with an open faucet.

## Run it

### 1. Contract (Fuji)
Deploy `contracts/MockUSDC.sol` on Fuji (Remix is easiest). Note the contract
address and your treasury wallet address.

### 2. Backend
```bash
cd backend
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # fill ANTHROPIC_API_KEY, TREASURY_ADDRESS, USDC_CONTRACT_ADDRESS
uvicorn app.main:app --reload --port 8000
```

### 3. Frontend
```bash
cd frontend
npm install
cp .env.local.example .env.local   # fill NEXT_PUBLIC_USDC_ADDRESS, NEXT_PUBLIC_TREASURY_ADDRESS
npm run dev
```
Open http://localhost:3000.

## Demo script (the 60-second recording)
Sample docs are auto-seeded on first run, so you can start asking immediately.
1. On the login screen, click **Kyle · member** (one-click demo login).
2. Ask *"What is the refund policy?"* → streamed, cited answer (`onboarding_faq.md › Refund policy`).
3. Ask *"Why is the cohort kickoff being delayed?"* → content masked + **"talk to Kyle, Felicity"**.
4. Ask *"What is the weather in Tokyo?"* → guardrail: *"not in the knowledge base"* (no credit charged).
5. Keep asking until credits hit 0 → blocked.
6. Connect wallet → **Get test USDC** → **Pay 1 USDC** → credits jump → ask again.
7. (Optional) Log in as **Ceez · admin** to show document governance + usage analytics.

## Notes
- `sample_docs/` has demo content; `backend/eval.py` measures retrieval accuracy.
- Demo accounts (password `demo1234`): Ceez (admin), Felicity (management), Kyle (member).
  Sign up to create your own workspace.
- Next rail for production: **M-Pesa (Daraja)** for Kenyan SMEs.
