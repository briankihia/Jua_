/**
 * Homepage copy. The spine and its wording come from jua-redesign-v2.html;
 * the sections the mock has no slot for are carried over from the previous
 * homepage, rewritten to the voice in CLAUDE.md §12 — plain sentences,
 * sentence case, no exclamation marks, and none of the emoji that used to
 * carry meaning in the copy (§2).
 */

export type Seg = { t: string; s?: number };
export type Demo = { q: string; seg: Seg[]; src: string[] };

/** The ask demo. Verbatim from the mock. */
export const DEMOS: Demo[] = [
  {
    q: "What is our notice period for enterprise clients?",
    seg: [
      { t: "Enterprise agreements carry a " },
      { t: "90-day written notice period", s: 0 },
      { t: " for termination without cause. Two contracts deviate: " },
      { t: "Stephenson Harwood at 60 days", s: 1 },
      { t: ", and the " },
      { t: "2024 Meridian renewal at 120 days", s: 2 },
      { t: ", tied to the annual commitment clause." },
    ],
    src: ["MSA_Enterprise_v4 · §12.2", "SH_Amendment_2024 · p.3", "Meridian_Renewal · §8"],
  },
  {
    q: "Which suppliers have no signed DPA?",
    seg: [
      { t: "Three of eleven active suppliers have no countersigned DPA on file: " },
      { t: "Northgate, Vell Logistics and Corbin & Ward", s: 0 },
      { t: ". " },
      { t: "Northgate was chased twice in March", s: 1 },
      { t: " and has not responded since." },
    ],
    src: ["Supplier_Register · row 14", "Procurement_Log_Q1 · p.7"],
  },
  {
    q: "What did we agree on data residency?",
    seg: [
      { t: "All customer data must remain " },
      { t: "within EU regions, including for inference", s: 0 },
      { t: ". Because the deployment sits in " },
      { t: "your own tenancy", s: 1 },
      { t: ", residency is satisfied by the account region rather than by vendor attestation." },
    ],
    src: ["Bank_Security_Annex · §4.1", "BYOC_Deployment_Note"],
  },
];

export const PROBLEMS = [
  {
    n: "01 / Scattered",
    h: "It's in forty places at once.",
    p: "Policies, contracts, form responses and half-remembered decisions sit across Drive, inboxes, wikis and threads nobody finds twice.",
  },
  {
    n: "02 / Untraceable",
    h: "A confident answer with nothing behind it.",
    p: "General AI tools will tell you anything. An answer you can't follow back to a document isn't knowledge — it's a guess in a nice voice.",
  },
  {
    n: "03 / Off-limits",
    h: "And the obvious fix is the one thing legal won't sign.",
    p: "Uploading your document estate to somebody else's cloud ends the conversation before it starts. That's the objection everything below answers.",
  },
];

export const STEPS = [
  { n: "01", h: "Connect", p: "Point Jua at Tally, Meta, or any MCP server your team already runs." },
  { n: "02", h: "Index", p: "Documents are chunked and embedded — into storage inside your own account." },
  { n: "03", h: "Ask", p: "Anyone in the business asks in plain language. No query syntax, no training." },
  { n: "04", h: "Know", p: "The answer comes back tied to the documents it was drawn from. You can check it." },
];

export const FEATURES = [
  {
    g: "C",
    h: "Precise citations",
    p: "Every answer points to the exact document, section and page it came from — never a guess dressed up as fact.",
  },
  {
    g: "G",
    h: "Honest guardrails",
    p: "If it isn't in the knowledge base, Jua says so instead of inventing a plausible-sounding answer.",
  },
  {
    g: "S",
    h: "Scoped search",
    p: "Retrieval narrows to the whole workspace, your department, or your private space — so the noise goes away.",
  },
  {
    g: "K",
    h: "Knowledge graph",
    p: "Documents cluster by visibility and department, and every connection between them can be followed to the document itself.",
  },
  {
    g: "W",
    h: "Webhook ingestion",
    p: "Meta lead ads, WhatsApp conversations and Tally submissions land as documents the moment they arrive.",
  },
  {
    g: "P",
    h: "PII-aware by default",
    p: "Chat exports are detected automatically. Conversations stay private — Jua points you to the people, not the transcript.",
  },
  {
    g: "R",
    h: "Roles and departments",
    p: "Members upload within their department. Admins review, manage people, and promote a document to the workspace.",
  },
  {
    g: "M",
    h: "MCP native",
    p: "Claude Desktop, Cursor or your own agent connects over MCP with a scoped key, inside the same access rules.",
  },
  {
    g: "B",
    h: "Your own cloud",
    p: "Run the agent in your AWS, Azure, GCP or office server. Documents, embeddings and model calls stay inside your network.",
  },
];

export const CONNECTORS = [
  {
    g: "T",
    h: "Tally Forms",
    p: "Every submission becomes answerable the moment it lands — no export, no re-upload.",
  },
  {
    g: "M",
    h: "Meta Business",
    p: "Lead forms and WhatsApp conversations are ingested as they arrive, with PII handling applied.",
  },
  {
    g: "+",
    h: "Any MCP server",
    p: "Jua speaks the Model Context Protocol in both directions. Point it at a server you already run.",
  },
];

export const FAQ = [
  {
    q: "Can we keep all our confidential files and AI inside our own private cloud?",
    a: [
      "Yes. With Private Cloud, your organisation runs a lightweight agent container inside your own AWS, Azure, Google Cloud or on-premise server.",
      "Indexing, vector search and model calls all happen inside your private network. Raw files never leave your infrastructure, and your team still gets the same cited Jua dashboard.",
    ],
  },
  {
    q: "Can't our company just use a Claude Skill or a custom GPT?",
    a: [
      "Those run inside one person's chat window. They have no corporate roles, no department boundaries enforced at the database layer, and no background sync.",
      "Jua is the governed backend that organisations need — and agents like Claude Desktop and Cursor connect into it as clients rather than replacing it.",
    ],
  },
  {
    q: "How does department-level privacy and scoped search work?",
    a: [
      "Retrieval can be narrowed to the entire workspace, your own department, or your private space.",
      "Members may only upload under their assigned department. Anyone outside it is refused at the retrieval layer, which removes search noise and prevents internal leaks.",
    ],
  },
  {
    q: "How does sync keep our knowledge up to date?",
    a: [
      "Jua runs background pipelines for Meta lead ads and WhatsApp, Tally forms, and anything reachable over MCP.",
      "When a policy or document changes anywhere in the company, the changes are re-indexed incrementally — nobody has to re-upload anything.",
    ],
  },
  {
    q: "How do Avalanche USDC credit payments work?",
    a: [
      "Usage is metered in credits on the Avalanche C-Chain. The backend verifies each on-chain transfer before crediting, and replays are rejected.",
      "That gives you transparent, pay-as-you-go billing without a card on file or a lock-in contract.",
    ],
  },
  {
    q: "Can admins audit search activity and see what's missing?",
    a: [
      "Yes. Admins see total answers given, who is asking, which documents get cited most, and a full audit trail.",
      "When people ask questions the library can't answer, those gaps are surfaced so management knows what to upload next.",
    ],
  },
  {
    q: "How does Jua work with Claude Desktop and Cursor?",
    a: [
      "Jua runs a native Model Context Protocol server. Claude Desktop and Cursor connect to it as clients using scoped agent keys.",
      "Jua stays the retrieval engine and the access gatekeeper — an agent can never retrieve what the person behind the key couldn't.",
    ],
  },
];
