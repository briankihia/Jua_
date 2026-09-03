# Kuzana-Brain (Jua 🧠) — Enterprise RAG, Knowledge Graphs & Autonomous Avalanche Payments

[![FastAPI](https://img.shields.io/badge/Backend-FastAPI-009688?style=flat&logo=fastapi)](https://fastapi.tiangolo.com)
[![React](https://img.shields.io/badge/Frontend-React_19_+_Vite-61DAFB?style=flat&logo=react)](https://react.dev)
[![Avalanche](https://img.shields.io/badge/Blockchain-Avalanche_Fuji-E84142?style=flat&logo=avalanche)](https://avax.network)
[![pgvector](https://img.shields.io/badge/Vector_Store-pgvector_HNSW-336791?style=flat&logo=postgresql)](https://github.com/pgvector/pgvector)
[![MCP](https://img.shields.io/badge/Protocol-Model_Context_Protocol_(MCP)-8A2BE2?style=flat)](https://modelcontextprotocol.io)
[![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

> **Kuzana-Brain** is a production-ready, multi-tenant enterprise intelligence platform. It transforms fragmented corporate documents into a cited, access-controlled institutional knowledge base, backed by zero-cost knowledge graphs, zero-trust private VPC agents (BYOC), and on-chain micro-metered payments on the **Avalanche Network**.

---

## 📑 Table of Contents
- [Key Architectural Highlights](#-key-architectural-highlights)
- [System Architecture](#-system-architecture)
- [Core Feature Deep Dive](#-core-feature-deep-dive)
  - [1. Advanced RAG & Dense-Sparse Retrieval](#1-advanced-rag--dense-sparse-retrieval)
  - [2. Zero-Cost Knowledge Graph & 2-Hop Graph RAG](#2-zero-cost-knowledge-graph--2-hop-graph-rag)
  - [3. 4-Tier Security, RBAC & Scoped Search](#3-4-tier-security-rbac--scoped-search)
  - [4. Bring Your Own Cloud (BYOC) Zero-Trust VPC Agent](#4-bring-your-own-cloud-byoc-zero-trust-vpc-agent)
  - [5. Avalanche Web3 Payments & Agent Autopay](#5-avalanche-web3-payments--agent-autopay)
  - [6. Integrations Ecosystem (MCP, Obsidian, Meta, Tally)](#6-integrations-ecosystem-mcp-obsidian-meta-tally)
- [Benchmark & Evaluation Harnesses](#-benchmark--evaluation-harnesses)
- [Quickstart Guide](#-quickstart-guide)
  - [Prerequisites](#prerequisites)
  - [1. Backend Setup](#1-backend-setup)
  - [2. Frontend Setup](#2-frontend-setup)
  - [3. BYOC VPC Agent (Optional)](#3-byoc-vpc-agent-optional)
- [60-Second Demo Script for Judges](#-60-second-demo-script-for-judges)
- [Project Structure](#-project-structure)
- [License](#-license)
=======
Built for **Jua x MiniHack Bounty 6 (Institutional Knowledge System)** and the
**Nights of Code — Payments on Avalanche** event in one product.

## Why this design
- **RAG with citations** — every answer shows which document **and section/page** it
  came from (e.g. `policy.docx › Travel Policy`).
- **Honest guardrail** — below a relevance threshold Jua says *"not in the
  knowledge base"* instead of hallucinating. (100% on the bundled eval set.)
- **Streaming answers** — responses stream token-by-token over SSE.
- **Real auth** — email+password (bcrypt) + JWT; sign-up creates a workspace.
- **Multi-tenant** — a *workspace* = a customer org; members have roles
  (`admin` / `management` / `member`).
- **Self-serve uploads** — anyone adds docs (`.pdf` / `.md` / `.txt` / `.docx`) with a
  visibility scope (`private` / `management` / `workspace` / `department`); admins **govern**
  (promote/remove) and see **usage analytics**.
- **Access control** — retrieval is filtered by role, visibility, and department.
- **PII masking** — chat/DM exports are **auto-detected**; their content is never
  surfaced — instead Jua suggests *"go talk to Kyle and Felicity"*.
- **Credit metering + Avalanche payments** — 1 credit = 1 grounded query; top up
  with USDC on Fuji (backend verifies the on-chain transfer, replay-protected).

## New: Department Permissions & Scoped Search
To support structured corporate access control and cut down search noise, Jua now features **Departments**:
* **Department Visibility**: Documents can be restricted to a specific department. Only members of that department (plus Admins/Management) can retrieve or view them.
* **Upload Security**: Members can only upload or edit documents under their *own* department (enforced by backend validation returning 403, and rendered as a read-only badge in the UI). Admins/Management bypass this restriction to categorize files globally.
* **Scoped Search**: Users can narrow down their search context in the query options bar:
  1. **🌐 Entire Workspace**: Search all accessible corporate, department, and private documents.
  2. **📁 My Department**: Pre-filters retrieval strictly to their department's docs, saving database resources and LLM context size.
  3. **🔒 My Private Space**: Restricts search exclusively to their private uploads/notes.
* **Admin Controls**: Workspace Admins can create new departments and assign colleagues to departments in the **Workspace Admin** panel.
* **Visual Knowledge Graph**: Documents are dynamically clustered in distinct spatial quadrants based on their visibility category and department, preventing overlapping or scattering. Department documents are colored Emerald Green (`#10B981`) on the graph. Hovering over a node displays a detailed tooltip showing the filename, visibility setting, and department scope, allowing teams to audit internal link networks within and across departments.


## Stack
- **Backend**: FastAPI + SQLModel (SQLite), model2vec embeddings + a numpy vector
  store (no native deps), Claude for answers, web3.py for payment verification.
- **Frontend**: Vite (React, TS) + viem for the wallet.
- **Contract**: `contracts/MockUSDC.sol` — 6-decimal ERC-20 with an open faucet.
>>>>>>> origin/main

---

## 🌟 Key Architectural Highlights

* **Precision Grounding & Source Citations**: Every answer streams token-by-token with exact page, section, and markdown anchor citations (e.g., `onboarding_faq.md › Refund policy`).
* **Zero-Hallucination Guardrail**: Employs a strict cosine confidence floor and cross-encoder validation. If data is missing from the knowledge base, it refuses to guess.
* **Hybrid Retrieval (Dense + Sparse + Cross-Encoder Reranking)**: Combines ultra-fast local embeddings (`model2vec/potion-base-8M`), sparse keyword matching (BM25-style), Reciprocal Rank Fusion (RRF), and FlashRank neural reranking (`ms-marco-TinyBERT-L-2-v2`).
* **Semantic Caching**: Sub-10ms response times for semantically equivalent queries using high-dimensional cosine similarity caching.
* **Zero-Cost Knowledge Graph**: Bidirectional wiki-linking (`[[doc.md]]`), spatial quadrant graph clustering, and automated 2-hop contextual graph expansions.
* **Bring Your Own Cloud (BYOC)**: Outbound-only encrypted WebSocket reverse tunnel enabling enterprises to query air-gapped VPC documents without uploading confidential data to external servers.
* **On-Chain Avalanche Micro-Billing**: 1 credit = 1 query. Topped up with USDC on Avalanche Fuji C-Chain with real-time on-chain transaction verification and replay protection.
* **Autonomous Agent Autopay**: Event-driven webhook subscriptions (`credits.low`) and Agent API Keys allowing AI agents to autonomously top up their balances via smart contracts.

---

## 🏛 System Architecture

```mermaid
flowchart TB
    subgraph Clients["Clients & Interfaces"]
        UI["Web UI (React 19 / Vite)"]
        MCP_IDE["IDE / Cursor / Claude (MCP Server)"]
        Obsidian["Obsidian Vault Sync / GitHub Action"]
        Webhooks["Meta Ads & Tally Webhooks"]
    end

    subgraph ControlPlane["Kuzana-Brain Control Plane (FastAPI)"]
        Auth["Auth & Multi-Tenant RBAC"]
        Router["Query & Dispatch Router"]
        Cache["Semantic Cache (Cosine > 0.96)"]
        HybridSearch["Hybrid Engine (Dense + Sparse + RRF)"]
        Reranker["FlashRank ONNX Cross-Encoder"]
        GraphEngine["2-Hop Graph RAG Traversal"]
        Web3Engine["Avalanche Payment Verifier"]
    end

    subgraph Storage["Data & Storage Layer"]
        PG["PostgreSQL / pgvector (HNSW)"]
        SQLite["Local SQLite / NumPy Store (Edge)"]
        GraphDB["Document Link Network"]
    end

    subgraph BYOC["Private VPC / On-Prem Agent"]
        TunnelClient["Reverse WebSocket Tunnel"]
        LocalRAG["Local Vector Store & Document Parser"]
        LocalDocs["Encrypted Enterprise Vault (PDF/DOCX/MD)"]
    end

    subgraph Avalanche["Avalanche Fuji C-Chain"]
        MockUSDC["MockUSDC ERC-20 Smart Contract"]
        Treasury["Treasury Vault"]
    end

    UI --> Router
    MCP_IDE --> Router
    Obsidian --> Router
    Webhooks --> Router

    Router --> Auth
    Router --> Cache
    Router --> HybridSearch
    HybridSearch --> Storage
    HybridSearch --> Reranker
    HybridSearch --> GraphEngine
    GraphEngine --> Storage

    Router <== "Encrypted WebSocket Tunnel" ==> TunnelClient
    TunnelClient --> LocalRAG
    LocalRAG --> LocalDocs

    Router --> Web3Engine
    Web3Engine <== "Verify Event Logs" ==> Avalanche
```

---

## 🚀 Core Feature Deep Dive

### 1. Advanced RAG & Dense-Sparse Retrieval
* **Sentence-Aligned Hierarchical Chunking**: Documents are split into parent context blocks and child retrieval chunks with preserved markdown header hierarchy.
* **Ultra-Fast Local Embeddings**: Powered by `minishlab/potion-base-8M` via `model2vec`. Zero external API costs, zero network latency during embedding generation.
* **Dual-Tier Storage**: PostgreSQL with `pgvector` HNSW indexes for cloud deployments, with an automatic, zero-dependency local SQLite/NumPy fallback.
* **Neural Cross-Encoder Reranking**: Candidate passages from dense and sparse search are fused using Reciprocal Rank Fusion (RRF) and reranked using FlashRank ONNX models to achieve top retrieval precision.
* **Semantic Caching**: High-dimensional vector caching matches incoming questions to previous answers if similarity exceeds $0.96$, eliminating LLM costs and delivering instant answers.

### 2. Zero-Cost Knowledge Graph & 2-Hop Graph RAG
* **Bidirectional Link Resolution**: Automatically extracts Obsidian-style wikilinks (`[[document_name.md]]`) and constructs interconnected document dependency graphs.
* **2-Hop Context Traversal**: When retrieving relevant document snippets, linked references within a 2-hop graph radius are pulled into the context window, giving the LLM complete architectural awareness.
* **Interactive UI Visualization**: Visual graph modal with spatial quadrant clustering by department, dynamic force simulation, and link tooltips.

### 3. 4-Tier Security, RBAC & Scoped Search
* **Access Control Tiers**:
  1. `workspace`: Company-wide visibility for all verified domain members.
  2. `department`: Restricted strictly to department members (Finance, HR, IT, Engineering) plus Admins.
  3. `management`: Confidential executive documents accessible only by leadership.
  4. `private`: User-only personal documents and notes.
* **PII & Chat Export Masking**: Automatically detects private DM/chat exports (e.g. WhatsApp, Slack), redacting conversational text and intelligently nudging the user to collaborate with the relevant domain experts (*"Go talk to Kyle and Felicity"*).
* **Multi-Tenant Domain Gating**: Corporate sign-ups enforce allowed email domains (e.g., `@jua.co`), pending user approval queues, and complete tenant data isolation.

### 4. Bring Your Own Cloud (BYOC) Zero-Trust VPC Agent
* **Zero Cloud Ingestion**: Enterprises with strict compliance needs can keep documents on-premises.
* **Outbound-Only WebSocket Tunnel**: The BYOC runner opens a secure outbound WebSocket connection (`/api/v1/byoc/ws`) to the control plane, requiring zero open inbound firewall ports.
* **Local Ingestion & Indexing**: Ingests `.pdf` (via `pypdf`), `.docx`, `.md`, and `.txt` files directly inside the VPC, parses YAML frontmatter metadata, and executes queries locally before returning token streams.

### 5. Avalanche Web3 Payments & Agent Autopay
* **Fuji C-Chain Micro-Billing**: Uses `MockUSDC.sol` (6-decimal ERC-20) to meter access ($1\text{ USDC} = 100\text{ query credits}$).
* **Cryptographic Replay Protection**: Verifies on-chain `Transfer(from, to, value)` transaction logs using `web3.py`, ensuring transaction hashes cannot be reused.
* **Autonomous Agent Autopay**:
  * AI Agents register API keys and subscribe to `credits.low` webhooks.
  * When credits hit low threshold, the agent listener receives a webhook, executes an autonomous USDC transfer on Avalanche, and tops up its own workspace balance seamlessly.

### 6. Integrations Ecosystem (MCP, Obsidian, Meta, Tally)
* **Model Context Protocol (MCP)**: Native JSON-RPC and SSE endpoints (`/mcp/sse`) allowing Claude Desktop, Cursor, and IDE extensions to query the company brain directly.
* **Obsidian Vault Sync**: CLI tool (`backend/kuzana-sync.py`) and automated GitHub Action to sync markdown vaults to the knowledge base on `git push`.
* **Meta Lead Ads Webhook**: Real-time webhook listener with deduplication that formats incoming Meta lead generation forms into searchable markdown docs.
* **Tally Forms Integration**: Webhook endpoint turning customer survey responses and bug reports into structured knowledge entries.

---

## 🧪 Benchmark & Evaluation Harnesses

Kuzana-Brain includes automated evaluation suites to guarantee retrieval accuracy, access control, and table understanding:

| Eval Suite | Test Target | Accuracy / Result |
| :--- | :--- | :--- |
| [`eval.py`](file:///c:/work/Kuzana-Brain/backend/eval.py) | Retrieval accuracy, out-of-scope guardrail, Graph RAG 2-hop link resolution | **100% (9/9 Passed)** |
| [`eval_tables.py`](file:///c:/work/Kuzana-Brain/backend/eval_tables.py) | Structured markdown table parsing, column/row associations, short hex codes | **100% (9/9 Passed)** |
| [`smoke_test.py`](file:///c:/work/Kuzana-Brain/backend/smoke_test.py) | E2E RAG, RBAC private doc isolation, PII detection, Peer collaboration | **100% Passed** |
| [`byoc_agent/test_rag_engine.py`](file:///c:/work/Kuzana-Brain/byoc_agent/test_rag_engine.py) | Hybrid frontmatter, manifest rules, subfolder metadata inference, null byte sanitizer | **100% Passed** |

Run evaluation suites:
```bash
cd backend
python eval.py
python eval_tables.py
python smoke_test.py
```

---

## ⚡ Quickstart Guide

### Prerequisites
- Python 3.11+
- Node.js 18+ & npm
- MetaMask or Core Wallet (connected to Avalanche Fuji Testnet)

---

### 1. Backend Setup

```bash
cd backend
python -m venv .venv
# On Windows:
.venv\Scripts\activate
# On Linux/macOS:
source .venv/bin/activate

pip install -r requirements.txt
cp .env.example .env
```

Configure your `.env`:
```ini
ANTHROPIC_API_KEY=sk-ant-...        # Or MISTRAL_API_KEY / OPENAI_API_KEY
FUJI_RPC_URL=https://api.avax-test.network/ext/bc/C/rpc
TREASURY_ADDRESS=0xYourTreasuryWalletAddress
USDC_CONTRACT_ADDRESS=0xYourMockUSDCAddress
JWT_SECRET=your-random-jwt-secret
DB_URL=sqlite:///jua.db             # Or PostgreSQL connection string
```

Start the FastAPI server:
```bash
python run.py
# API runs on http://localhost:8000 (Swagger docs at /docs)
```

---

### 2. Frontend Setup

```bash
cd frontend
npm install
cp .env.local.example .env.local
```

Configure `frontend/.env.local`:
```ini
NEXT_PUBLIC_API_BASE=http://localhost:8000
NEXT_PUBLIC_USDC_ADDRESS=0xYourMockUSDCAddress
NEXT_PUBLIC_TREASURY_ADDRESS=0xYourTreasuryWalletAddress
```

Start the Vite development server:
```bash
npm run dev
# Open http://localhost:3000
```

---

### 3. BYOC VPC Agent (Optional)

To run a zero-trust local agent connected to the control plane:

```bash
cd byoc_agent
pip install -r requirements.txt
python agent.py --token <YOUR_WORKSPACE_BYOC_TOKEN> --control-plane http://localhost:8000
```

Or deploy via Docker Compose:
```bash
docker-compose up -d
```

---

## 🎬 60-Second Demo Script for Judges

Sample documents and accounts are automatically seeded on startup:

1. **One-Click Demo Login**:
   - On the login screen, click **Kyle · member** (IT Department).
2. **Precision Grounded Retrieval with Citations**:
   - Ask: *"What is the refund policy?"*
   - ✨ Response streams with page & section citations (`onboarding_faq.md › Refund policy`).
3. **PII Masking & Peer Collaboration**:
   - Ask: *"Why is the cohort kickoff being delayed?"*
   - 🔒 Dialogue content is masked; system nudges: *"Go talk to Kyle and Felicity"*.
4. **Zero-Hallucination Guardrail**:
   - Ask: *"What is the capital of France?"*
   - 🛡️ Guardrail triggers: *"That's not in the knowledge base."* (No credits consumed).
5. **Avalanche Web3 Top-Up**:
   - Navigate to **Billing** $\rightarrow$ Connect Wallet (MetaMask/Core).
   - Click **Get Test USDC** $\rightarrow$ **Pay 1 USDC** on Fuji C-Chain.
   - ⚡ Credits update instantaneously after on-chain block verification.
6. **Knowledge Graph & Department Isolation**:
   - Switch search scope to **📁 IT Department** or open the interactive **Knowledge Graph** to explore interconnected links.
7. **Admin Governance & Super Admin Controls**:
   - Log in as **Ceez · admin** (Finance) to view department assignments, user approvals, and real-time usage analytics.

---

## 📂 Project Structure

```text
├── backend/
│   ├── app/
│   │   ├── auth.py              # Bcrypt hashing, JWT tokens, RBAC permissions
│   │   ├── byoc_router.py       # WebSocket reverse tunnel & VPC dispatch
│   │   ├── config.py            # Pydantic environment configuration
│   │   ├── db.py                # Database engine, schema migration & demo seed
│   │   ├── llm.py               # Multi-LLM provider abstraction & token streaming
│   │   ├── main.py              # Core FastAPI app & REST endpoints
│   │   ├── mcp_router.py        # Model Context Protocol SSE & JSON-RPC router
│   │   ├── meta_router.py       # Meta Lead Ads webhook receiver & deduplication
│   │   ├── models.py            # SQLModel database schema definitions
│   │   ├── payments.py          # Avalanche Fuji Web3 transaction verification
│   │   ├── rag.py               # Hybrid retrieval, RRF, FlashRank reranking
│   │   ├── semantic_cache.py    # High-dimensional cosine cache engine
│   │   ├── syncengine_sdk.py    # Health & latency telemetry SDK
│   │   └── tally_router.py      # Tally form submission parser
│   ├── eval.py                  # Retrieval accuracy evaluation harness
│   ├── eval_tables.py           # Structured table evaluation harness
│   ├── smoke_test.py            # End-to-end security & pipeline test suite
│   ├── mcp_server.py            # Standalone stdio MCP server for IDEs
│   ├── kuzana-sync.py           # Obsidian vault synchronization script
│   └── requirements.txt
├── byoc_agent/                  # Zero-Trust on-premises VPC runner
│   ├── agent.py                 # WebSocket agent client & heartbeat loop
│   ├── rag_engine.py            # Local PDF/DOCX/MD parser & search engine
│   ├── docker-compose.yml
│   └── test_rag_engine.py
├── contracts/
│   └── MockUSDC.sol             # Avalanche Fuji ERC-20 faucet & token contract
├── frontend/
│   ├── src/
│   │   ├── App.tsx              # Main dashboard, chat stream, knowledge graph
│   │   ├── Homepage.tsx         # Landing page
│   │   └── lib/
│   │       ├── api.ts           # Type-safe backend API client
│   │       └── chain.ts         # Viem Avalanche wallet client & contract calls
├── sample_docs/                 # Seed knowledge documents for demo
└── render.yaml                  # Production deployment configuration
```

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).
