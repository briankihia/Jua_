import { useEffect, useState } from "react";
import "./Homepage.css";

export default function Homepage({ onShowAuth }: { onShowAuth: (mode: "login" | "signup") => void }) {
  const [streamText, setStreamText] = useState("");
  const [showCite, setShowCite] = useState(false);
  const [showSource, setShowSource] = useState(false);
  const [usdcAmount, setUsdcAmount] = useState(0);
  const [txStatus, setTxStatus] = useState("");
  const [txSuccess, setTxSuccess] = useState(false);
  const [activeTab, setActiveTab] = useState<"drive" | "github" | "onedrive" | "agents" | "meta" | "tally">("drive");
  const [copiedText, setCopiedText] = useState("");

  // Department scope demo state
  const [activeScopeTab, setActiveScopeTab] = useState<"workspace" | "department" | "private">("department");

  // FAQ Accordion state
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  // Knowledge Graph simulator state
  const [selectedNode, setSelectedNode] = useState<{
    name: string;
    visibility: "workspace" | "department" | "management" | "private";
    department?: string;
    chunks: number;
    connections: string[];
  }>({
    name: "IT_Infrastructure_Spec.docx",
    visibility: "department",
    department: "IT Department",
    chunks: 14,
    connections: ["Onboarding_FAQ.md", "AWS_Cloud_Policy.md"]
  });

  const driveCode = `/**
 * Google Apps Script for syncing Google Drive markdown/text files and Google Docs to Jua-Brain.
 * 
 * Instructions:
 * 1. Open Google Sheets / Drive and create a new Google Apps Script.
 * 2. Paste this code into the editor.
 * 3. Replace the USER_EMAIL, USER_PASSWORD, and DRIVE_FOLDER_ID values below.
 * 4. Run \`syncVaultToJua\` manually to test.
 * 5. Add a Trigger (clock icon in left sidebar) to run \`syncVaultToJua\` hourly.
 */
const JUA_URL = "https://kuzana-2.onrender.com"; // Kuzana backend URL
const DRIVE_FOLDER_ID = "YOUR_DRIVE_FOLDER_ID"; // Replace with your folder ID

// Credentials of your Workspace admin user
const USER_EMAIL = "admin@company.com";     // e.g. "admin@company.com"
const USER_PASSWORD = "YOUR_PASSWORD"; // Your account password

function syncVaultToJua() {
  Logger.log("Starting Jua-Brain sync from Google Drive...");
  
  // 1. Log in programmatically to get a fresh token for Workspace
  let token;
  try {
    token = getAuthToken(USER_EMAIL, USER_PASSWORD);
    Logger.log("Authenticated successfully!");
  } catch (err) {
    Logger.log("Auth error: " + err.toString());
    return;
  }

  const folder = DriveApp.getFolderById(DRIVE_FOLDER_ID);
  const syncFiles = [];
  
  // Recursively collect markdown, text files, and Google Docs
  traverseFolder(folder, "", syncFiles);
  
  if (syncFiles.length === 0) {
    Logger.log("No notes found to sync.");
    return;
  }
  
  Logger.log("Found " + syncFiles.length + " files. Syncing to Jua...");
  
  const url = JUA_URL.replace(/\\/$/, "") + "/sync/vault";
  const payload = JSON.stringify({
    files: syncFiles
  });
  
  const options = {
    method: "post",
    contentType: "application/json",
    headers: {
      "Authorization": "Bearer " + token
    },
    payload: payload,
    muteHttpExceptions: true
  };
  
  try {
    const response = UrlFetchApp.fetch(url, options);
    const responseCode = response.getResponseCode();
    const responseText = response.getContentText();
    
    if (responseCode === 200) {
      const res = JSON.parse(responseText);
      Logger.log("Sync complete! Synced: " + res.synced_count + " files. Updated document IDs: " + JSON.stringify(res.updated_doc_ids));
    } else {
      Logger.log("Error syncing: HTTP " + responseCode + " - " + responseText);
    }
  } catch (err) {
    Logger.log("Execution error: " + err.toString());
  }
}

/**
 * Helper function to authenticate programmatically
 */
function getAuthToken(email, password) {
  const url = JUA_URL.replace(/\\/$/, "") + "/auth/login";
  const options = {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify({
      email: email,
      password: password
    }),
    muteHttpExceptions: true
  };
  
  const response = UrlFetchApp.fetch(url, options);
  const code = response.getResponseCode();
  if (code === 200) {
    const data = JSON.parse(response.getContentText());
    return data.token;
  } else {
    throw new Error("HTTP " + code + ": " + response.getContentText());
  }
}

/**
 * Helper function to walk folder structure recursively
 */
function traverseFolder(folder, currentPath, fileList) {
  // 1. Process files in current folder
  const files = folder.getFiles();
  while (files.hasNext()) {
    const file = files.next();
    const name = file.getName();
    const mime = file.getMimeType();
    
    // Check if markdown, text, or a Google Doc
    if (name.endsWith(".md") || name.endsWith(".txt") || name.endsWith(".markdown") || mime === "text/markdown" || mime === "text/plain" || mime === "application/vnd.google-apps.document") {
      
      let content;
      try {
        if (mime === "application/vnd.google-apps.document") {
          // Open the Google Doc and extract the text programmatically
          content = DocumentApp.openById(file.getId()).getBody().getText();
        } else {
          // Normal plain text / markdown file
          content = file.getAs("text/plain").getDataAsString();
        }
        
        const relativePath = currentPath ? currentPath + "/" + name : name;
        fileList.push({
          path: relativePath,
          content: content
        });
      } catch (fileErr) {
        Logger.log("Warning: Failed to read file '" + name + "': " + fileErr.toString());
      }
    }
  }
  
  // 2. Recurse into subfolders
  const subfolders = folder.getFolders();
  while (subfolders.hasNext()) {
    const subfolder = subfolders.next();
    const name = subfolder.getName();
    
    // Skip hidden folders (e.g. .obsidian config folders)
    if (!name.startsWith(".")) {
      const relativePath = currentPath ? currentPath + "/" + name : name;
      traverseFolder(subfolder, relativePath, fileList);
    }
  }
}`;

  const githubCode = `name: Sync Docs to Jua
on:
  push:
    branches: [ main ]
    paths:
      - 'docs/**'
      - 'README.md'

jobs:
  sync:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout Code
        uses: actions/checkout@v3

      - name: Sync Documents
        run: |
          FILES_JSON="[]"
          for file in \$(find docs -name "*.md" -o -name "*.txt"); do
            CONTENT=\$(cat "\$file" | jq -Rs .)
            FILES_JSON=\$(echo "\$FILES_JSON" | jq --arg path "\$file" --arg content "\$CONTENT" '. + [{path: \$path, content: \$content}]')
          done
          
          curl -X POST "https://kuzana-2.onrender.com/sync/vault" \\
            -H "Content-Type: application/json" \\
            -H "Authorization: Bearer \\\${{ secrets.JUA_API_TOKEN }}" \\
            -d "{\\"files\\": \$FILES_JSON}"`;

  const onedriveCode = `// Node.js OneDrive Sync Webhook Handler
const axios = require('axios');

async function handleOneDriveWebhook(notification) {
  const { resource, tenantId } = notification;
  
  // Authenticate using Client Credentials Flow
  const tokenRes = await axios.post(\`https://login.microsoftonline.com/\${tenantId}/oauth2/v2.0/token\`, 
    new URLSearchParams({
      client_id: process.env.AZURE_CLIENT_ID,
      client_secret: process.env.AZURE_CLIENT_SECRET,
      scope: 'https://graph.microsoft.com/.default',
      grant_type: 'client_credentials'
    })
  );
  
  const accessToken = tokenRes.data.access_token;
  
  // Retrieve file metadata
  const fileData = await axios.get(\`https://graph.microsoft.com/v1.0/\${resource}\`, {
    headers: { Authorization: \`Bearer \${accessToken}\` }
  });
  
  // Download content
  const contentRes = await axios.get(fileData.data['@microsoft.graph.downloadUrl']);
  
  // Sync to Kuzana API
  await axios.post('https://kuzana-2.onrender.com/sync/vault', {
    files: [{
      path: fileData.data.name,
      content: contentRes.data
    }]
  }, {
    headers: { Authorization: \`Bearer \${process.env.JUA_API_TOKEN}\` }
  });
}`;

  const backendBase = import.meta.env.NEXT_PUBLIC_API_BASE || (typeof window !== "undefined" ? window.location.origin : "https://kuzana-2.onrender.com");
  
  const agentsCode = `{
  "mcpServers": {
    "kuzana-brain": {
      "url": "${backendBase}/mcp/sse?token=YOUR_API_KEY"
    }
  }
}`;

  const metaCode = `// Meta Lead Ads & Webhook Endpoint Handler (FastAPI)
@router.post("/api/v1/integrations/meta/webhook")
async function handle_meta_webhook(request: Request):
    """
    Receives Meta Lead Ads & Webhook payload, formats fields into Markdown, 
    and indexes directly into the workspace RAG vector store.
    """
    payload = await request.json()
    
    # 1. Parse lead entry fields & timestamps
    leadgen_id = payload.get("leadgen_id")
    form_id = payload.get("form_id")
    field_data = payload.get("field_data", [])
    
    # 2. Format to clean Markdown document
    markdown_content = format_meta_lead_to_markdown(
        leadgen_id=leadgen_id, 
        form_id=form_id, 
        field_data=field_data
    )
    
    # 3. Store in vector database under Workspace scope
    doc = Document(
        source=f"Meta Lead #{leadgen_id}",
        content=markdown_content,
        visibility="workspace",
        workspace_id=workspace_id
    )
    rag.index_document(doc)
    return {"status": "success", "leadgen_id": leadgen_id}`;

  const tallyCode = `// Tally.so Webhook Handler (FastAPI)
@router.post("/api/v1/integrations/tally/webhook")
async function handle_tally_webhook(request: Request):
    """
    Ingests Tally.so form submissions, converts response fields to Markdown,
    and indexes into the workspace Knowledge Base with HMAC signature verification.
    """
    payload = await request.json()
    
    # 1. Extract form name, response ID, and question fields
    form_name, response_id, markdown_text = format_tally_payload_to_markdown(payload)
    
    # 2. Index into RAG vector database instantly
    doc = Document(
        source=f"Tally: {form_name} (#{response_id})",
        content=markdown_text,
        visibility="workspace",
        workspace_id=workspace_id
    )
    rag.index_document(doc)
    return {"status": "received", "response_id": response_id}`;

  const handleCopy = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedText(label);
    setTimeout(() => setCopiedText(""), 2000);
  };

  const fullAnswer = "International flights are reimbursed at economy rate, up to a fixed cap per trip.";

  function runDemo() {
    setStreamText("");
    setShowCite(false);
    setShowSource(false);
    let i = 0;
    const interval = setInterval(() => {
      setStreamText(fullAnswer.slice(0, i));
      i++;
      if (i > fullAnswer.length) {
        clearInterval(interval);
        setShowCite(true);
      }
    }, 18);
    return interval;
  }

  useEffect(() => {
    const interval = runDemo();
    return () => clearInterval(interval);
  }, []);

  function sendTx() {
    setTxSuccess(false);
    setTxStatus("Confirming on Avalanche C-Chain…");
    setTimeout(() => {
      setTxSuccess(true);
      setTxStatus("✓ Confirmed · tx 0x4a2f…9c11");
    }, 1100);
  }

  // reveal on scroll animation
  useEffect(() => {
    const reveals = document.querySelectorAll(".reveal");
    const obs = new IntersectionObserver((entries) => {
      entries.forEach(e => {
        if (e.isIntersecting) e.target.classList.add("in");
      });
    }, { threshold: 0.15 });
    
    reveals.forEach(el => obs.observe(el));
    return () => obs.disconnect();
  }, []);

  return (
    <div className="homepage-body">
      <nav>
        <div className="wrap">
          <div className="brand">
            <svg className="sunmark" viewBox="0 0 100 100" fill="none">
              <circle cx="50" cy="50" r="16" fill="#F5A623"/>
              <g stroke="#F5A623" strokeWidth="4" strokeLinecap="round">
                <line x1="50" y1="8" x2="50" y2="20"/>
                <line x1="50" y1="80" x2="50" y2="92"/>
                <line x1="8" y1="50" x2="20" y2="50"/>
                <line x1="80" y1="50" x2="92" y2="50"/>
                <line x1="20" y1="20" x2="28" y2="28"/>
                <line x1="72" y1="72" x2="80" y2="80"/>
                <line x1="20" y1="80" x2="28" y2="72"/>
                <line x1="72" y1="28" x2="80" y2="20"/>
              </g>
            </svg>
            Jua
          </div>
          <ul>
            <li><a href="#guardrail">Guardrails</a></li>
            <li><a href="#departments">Departments</a></li>
            <li><a href="#byoc">Private Cloud</a></li>
            <li><a href="#graph">Graph</a></li>
            <li><a href="#privacy">Privacy</a></li>
            <li><a href="#analytics">Analytics</a></li>
            <li><a href="#integrations">Integrations</a></li>
            <li><a href="#faq">FAQ</a></li>
            <li><a href="#wallet">Credits</a></li>
          </ul>
          <div className="nav-cta">
            <button className="btn btn-ghost" onClick={() => onShowAuth("login")}>Connect wallet</button>
            <button className="btn btn-primary" onClick={() => onShowAuth("login")}>Log in</button>
          </div>
        </div>
      </nav>

      <header className="hero">
        <div className="wrap hero-grid">
          <div>
            <div className="eyebrow"><span className="dot"></span> Backed by Avalanche C-Chain · paid in USDC</div>
            <h1 className="headline">Institutional knowledge,<br/><span className="accent">grounded</span> in truth.</h1>
            <p className="sub">Jua turns your company's documents into cited, streamed answers — and tells you plainly when it doesn't know. Metered in on-chain credits with strict department-level access control.</p>
            <div className="hero-actions">
              <button className="btn btn-primary" onClick={() => onShowAuth("signup")}>Connect Wallet</button>
              <button className="btn btn-ghost" onClick={() => onShowAuth("login")}>Log In</button>
            </div>
            <div className="hero-note">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: "14px", height: "14px" }}>
                <path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/>
              </svg>
              Every answer is traced to a document, a section, and a page — or Jua says so when it can't find one.
            </div>
          </div>

          <div className="demo-panel reveal in">
            <div className="demo-head">
              <div className="who"><span className="pulse"></span> Asking the workspace brain</div>
              <span className="mono" style={{ fontSize: "11px", color: "var(--muted-2)" }}>acme.com</span>
            </div>
            <div className="q-bubble">What's our policy on expensing international flights?</div>
            <div className="a-bubble">
              <span id="streamtext">{streamText}</span>
              <div className={`cite-pill ${showCite ? "show" : ""}`} id="citepill" onClick={() => setShowSource(!showSource)}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                  <path d="M14 2v6h6"/>
                </svg>
                Travel Policy.docx › Reimbursements, p.4
              </div>
              <div className={`source-expand ${showSource ? "open" : ""}`} id="sourceexpand">
                "International flights are reimbursed at economy rate; business class requires VP approval for trips over 6 hours."
              </div>
            </div>
            <div className="demo-foot">
              <button className="chip" onClick={runDemo}>Re-run question</button>
              <button className="chip" onClick={() => setShowSource(!showSource)}>Toggle source</button>
            </div>
          </div>
        </div>
      </header>

      {/* FEATURE GRID */}
      <section id="features">
        <div className="wrap">
          <div className="section-label">System capabilities</div>
          <h2>One brain, every document, always accountable.</h2>
          <p className="section-sub">Upload policies, onboarding guides, reports, Meta leads, and Tally form submissions. Jua indexes them privately with strict department visibility and cited answers.</p>
          <div className="grid-features">
            <div className="feature reveal">
              <svg className="fic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                <path d="M14 2v6h6"/>
                <path d="M9 13h6M9 17h6"/>
              </svg>
              <h3>Precise citations</h3>
              <p>Every answer points to the exact document, section, and page it came from — never a guess dressed up as fact.</p>
            </div>
            <div className="feature reveal">
              <svg className="fic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                <path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/>
              </svg>
              <h3>Honest guardrails</h3>
              <p>If it's not in the knowledge base, Jua says so — instead of inventing a plausible-sounding answer.</p>
            </div>
            <div className="feature reveal">
              <svg className="fic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                <path d="M4 6h16M4 12h16M4 18h7"/>
              </svg>
              <h3>Department Scoped Search</h3>
              <p>Filter retrieval strictly to 🌐 Entire Workspace, 📁 My Department, or 🔒 My Private Space to eliminate search noise.</p>
            </div>
            <div className="feature reveal">
              <svg className="fic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                <circle cx="12" cy="12" r="9"/>
                <path d="M12 3v18M3 12h18"/>
                <circle cx="17" cy="7" r="2" fill="var(--green)"/>
              </svg>
              <h3>Visual Knowledge Graph</h3>
              <p>Documents are dynamically clustered into spatial quadrants by visibility and department, with live inter-doc auditing.</p>
            </div>
            <div className="feature reveal">
              <svg className="fic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>
              </svg>
              <h3>Meta & Tally Webhooks</h3>
              <p>Instant ingestion of Meta Lead Ads, WhatsApp conversations, and Tally form submissions directly into Markdown docs.</p>
            </div>
            <div className="feature reveal">
              <svg className="fic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                <path d="M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0Z"/>
                <path d="M3 12h18M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18Z"/>
              </svg>
              <h3>PII-aware by default</h3>
              <p>Chat exports are detected automatically. Conversations stay private — Jua points you to the people, not the transcript.</p>
            </div>
            <div className="feature reveal">
              <svg className="fic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                <path d="M9 11V5a3 3 0 0 1 6 0v6M5 11h14l-1 9H6z"/>
              </svg>
              <h3>Governance & Permissions</h3>
              <p>Members upload within their department scope; Admins review, manage users, and promote docs into the workspace vault.</p>
            </div>
            <div className="feature reveal">
              <svg className="fic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                <circle cx="12" cy="12" r="10"/>
                <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
                <path d="M2 12h20"/>
              </svg>
              <h3>Agentic & MCP-ready</h3>
              <p>Connect your workspace directly to Claude Desktop, Cursor, or custom AI agents over a native SSE Model Context Protocol link.</p>
            </div>
            <div className="feature reveal">
              <svg className="fic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>
                <path d="M12 12v6m-3-3 3-3 3 3"/>
              </svg>
              <h3>Private Cloud (BYOC)</h3>
              <p>Keep confidential files and AI inside your own AWS, Azure, GCP, or office server with zero technical headache.</p>
            </div>
          </div>
        </div>
      </section>

      {/* DEPARTMENTS & SCOPED SEARCH SECTION */}
      <section id="departments" className="dept-section">
        <div className="wrap">
          <div className="section-label">Department Access Control</div>
          <h2>Search scoped to your team. Governed by department.</h2>
          <p className="section-sub">
            Cut down retrieval noise and enforce document access limits with built-in corporate <strong>Departments</strong>.
          </p>

          <div className="dept-scopes-demo reveal">
            <div className="scope-tabs-bar">
              <span className="scope-label">ACTIVE SEARCH SCOPE:</span>
              <button 
                className={`scope-pill ${activeScopeTab === "workspace" ? "active" : ""}`}
                onClick={() => setActiveScopeTab("workspace")}
              >
                🌐 Entire Workspace
              </button>
              <button 
                className={`scope-pill dept-pill ${activeScopeTab === "department" ? "active" : ""}`}
                onClick={() => setActiveScopeTab("department")}
              >
                📁 My Department (IT)
              </button>
              <button 
                className={`scope-pill ${activeScopeTab === "private" ? "active" : ""}`}
                onClick={() => setActiveScopeTab("private")}
              >
                🔒 My Private Space
              </button>
            </div>

            <div className="scope-preview-box">
              {activeScopeTab === "workspace" && (
                <div className="scope-pane">
                  <div className="pane-head">
                    <span className="badge badge-workspace">🌐 Workspace Scope</span>
                    <span className="mono" style={{ fontSize: "12px", color: "var(--muted)" }}>Search across all 14 corporate documents</span>
                  </div>
                  <div className="doc-list-preview">
                    <div className="doc-item">
                      <span className="icon">📄</span>
                      <div className="info">
                        <span className="title">Company_Travel_Policy.docx</span>
                        <span className="meta">Scope: Workspace Public · Chunks: 12</span>
                      </div>
                      <span className="tag tag-ws">Workspace</span>
                    </div>
                    <div className="doc-item">
                      <span className="icon">🛡️</span>
                      <div className="info">
                        <span className="title">IT_Infrastructure_Spec.docx</span>
                        <span className="meta">Scope: IT Department · Chunks: 14</span>
                      </div>
                      <span className="tag tag-dept">IT Department</span>
                    </div>
                    <div className="doc-item">
                      <span className="icon">📋</span>
                      <div className="info">
                        <span className="title">Onboarding_FAQ.md</span>
                        <span className="meta">Scope: HR Department · Chunks: 8</span>
                      </div>
                      <span className="tag tag-dept">HR Department</span>
                    </div>
                  </div>
                </div>
              )}

              {activeScopeTab === "department" && (
                <div className="scope-pane">
                  <div className="pane-head">
                    <span className="badge badge-dept">📁 My Department (IT) Scope</span>
                    <span className="mono" style={{ fontSize: "12px", color: "var(--green)" }}>Pre-filtered to IT documents only · Saves database & LLM context</span>
                  </div>
                  <div className="doc-list-preview">
                    <div className="doc-item highlighted">
                      <span className="icon">⚡</span>
                      <div className="info">
                        <span className="title">IT_Infrastructure_Spec.docx</span>
                        <span className="meta">Uploaded by Kyle (IT Member) · Department Visibility Enforced</span>
                      </div>
                      <span className="tag tag-dept">IT Department</span>
                    </div>
                    <div className="doc-item highlighted">
                      <span className="icon">🔒</span>
                      <div className="info">
                        <span className="title">AWS_Cloud_Security_Policy.md</span>
                        <span className="meta">Restricted to IT Team + Workspace Admins</span>
                      </div>
                      <span className="tag tag-dept">IT Department</span>
                    </div>
                  </div>
                </div>
              )}

              {activeScopeTab === "private" && (
                <div className="scope-pane">
                  <div className="pane-head">
                    <span className="badge badge-private">🔒 My Private Space Scope</span>
                    <span className="mono" style={{ fontSize: "12px", color: "var(--red)" }}>Isolated search strictly within your personal uploads</span>
                  </div>
                  <div className="doc-list-preview">
                    <div className="doc-item">
                      <span className="icon">📝</span>
                      <div className="info">
                        <span className="title">my_private_notes.txt</span>
                        <span className="meta">Visible only to you · Uploader ID #104</span>
                      </div>
                      <span className="tag tag-personal">Private Note</span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="dept-features-grid">
              <div className="dept-card">
                <h4>🔒 Upload Security Enforcement</h4>
                <p>Backend validation blocks non-department uploads with standard <code>HTTP 403 Forbidden</code>, rendered as read-only badges in the user interface.</p>
              </div>
              <div className="dept-card">
                <h4>🎯 Scoped Retrieval Performance</h4>
                <p>Department pre-filtering restricts vector search directly to relevant department chunks, eliminating false positives and lowering latency.</p>
              </div>
              <div className="dept-card">
                <h4>👥 Admin Controls</h4>
                <p>Workspace Admins create departments, assign colleagues, and promote high-value department documents to workspace-wide visibility.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* BYOC / PRIVATE CLOUD SECTION */}
      <section id="byoc" className="byoc-section">
        <div className="wrap">
          <div className="section-label">Enterprise Privacy · BYOC</div>
          <h2>Your files, your cloud — 100% in your control.</h2>
          <p className="section-sub">
            Whether you want instant zero-setup cloud search or complete in-house data custody, Jua gives you the freedom to choose.
          </p>

          <div className="byoc-grid reveal">
            {/* Mode 1: Cloud Managed */}
            <div className="byoc-mode-card">
              <div>
                <span className="byoc-mode-badge standard">☁️ Cloud-Managed (Standard)</span>
                <h3>Instant Zero-Setup</h3>
                <p>
                  Upload your policies and guides directly in your web browser. Jua securely indexes your documents in our multi-tenant cloud so your team can ask questions right away.
                </p>
                <ul className="byoc-features-list">
                  <li>
                    <svg viewBox="0 0 24 24" fill="none" stroke="var(--gold)" strokeWidth="2.5" style={{ width: 16, height: 16 }}>
                      <path d="M20 6L9 17l-5-5"/>
                    </svg>
                    Ready in 30 seconds — no IT setup needed
                  </li>
                  <li>
                    <svg viewBox="0 0 24 24" fill="none" stroke="var(--gold)" strokeWidth="2.5" style={{ width: 16, height: 16 }}>
                      <path d="M20 6L9 17l-5-5"/>
                    </svg>
                    Automatic updates and lightning-fast search
                  </li>
                  <li>
                    <svg viewBox="0 0 24 24" fill="none" stroke="var(--gold)" strokeWidth="2.5" style={{ width: 16, height: 16 }}>
                      <path d="M20 6L9 17l-5-5"/>
                    </svg>
                    Pay-as-you-go with on-chain USDC credits
                  </li>
                </ul>
              </div>
              <div style={{ marginTop: 10 }}>
                <span style={{ fontSize: 12, color: "var(--muted-2)" }}>Best for: Startups, SMEs & fast-moving teams</span>
              </div>
            </div>

            {/* Mode 2: Private Cloud / BYOC */}
            <div className="byoc-mode-card featured">
              <div>
                <span className="byoc-mode-badge highlight">🏢 Private Cloud (BYOC)</span>
                <h3>100% In-House Data Custody</h3>
                <p>
                  Run our lightweight runner inside your own AWS, Azure, GCP, or company server. All document searches and AI answers happen privately on your machines — raw files never leave your network.
                </p>
                <ul className="byoc-features-list">
                  <li>
                    <svg viewBox="0 0 24 24" fill="none" stroke="var(--green)" strokeWidth="2.5" style={{ width: 16, height: 16 }}>
                      <path d="M20 6L9 17l-5-5"/>
                    </svg>
                    <span><strong>Zero data leaves your network</strong> (Confidential & HIPAA ready)</span>
                  </li>
                  <li>
                    <svg viewBox="0 0 24 24" fill="none" stroke="var(--green)" strokeWidth="2.5" style={{ width: 16, height: 16 }}>
                      <path d="M20 6L9 17l-5-5"/>
                    </svg>
                    <span><strong>Zero open firewall ports</strong> — secure outbound tunnel</span>
                  </li>
                  <li>
                    <svg viewBox="0 0 24 24" fill="none" stroke="var(--green)" strokeWidth="2.5" style={{ width: 16, height: 16 }}>
                      <path d="M20 6L9 17l-5-5"/>
                    </svg>
                    <span>Same clean web dashboard for all your employees</span>
                  </li>
                </ul>
              </div>
              <div style={{ marginTop: 10 }}>
                <span style={{ fontSize: 12, color: "var(--green)" }}>Best for: Enterprises, Legal, Healthcare & Finance</span>
              </div>
            </div>
          </div>

          {/* 3 Step Onboarding Card */}
          <div className="byoc-steps-container reveal">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
              <div>
                <h3 style={{ margin: "0 0 4px", fontSize: 18, fontWeight: 700 }}>How to use Private Cloud (BYOC)</h3>
                <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Three simple steps to connect your company's private cloud to Jua:</p>
              </div>
              <button className="btn btn-primary" style={{ padding: "8px 16px", fontSize: 13 }} onClick={() => onShowAuth("login")}>
                Try in Dashboard →
              </button>
            </div>

            <div className="byoc-steps-grid">
              <div className="byoc-step-box">
                <div className="byoc-step-num">1</div>
                <div className="byoc-step-content">
                  <h4>Switch to Private Cloud</h4>
                  <p>In your <strong>Workspace Admin</strong> settings, select "Private Cloud (BYOC)" as your deployment mode.</p>
                </div>
              </div>

              <div className="byoc-step-box">
                <div className="byoc-step-num">2</div>
                <div className="byoc-step-content">
                  <h4>Get Your Secret Key</h4>
                  <p>Click "Generate Agent Token" to create a private, encrypted access key for your company runner.</p>
                </div>
              </div>

              <div className="byoc-step-box">
                <div className="byoc-step-num">3</div>
                <div className="byoc-step-content">
                  <h4>Start Your Runner</h4>
                  <p>Launch our 1-line Docker command on your server. Your private knowledge base is now live and fully protected!</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* VISUAL KNOWLEDGE GRAPH SECTION */}
      <section id="graph" className="graph-section">
        <div className="wrap">
          <div className="section-label">Interactive Audit Tool</div>
          <h2>Visual Knowledge Graph</h2>
          <p className="section-sub">
            Documents are dynamically clustered in distinct spatial quadrants based on visibility and department scope. Department documents are highlighted in <strong>Emerald Green</strong> (<code>#10B981</code>).
          </p>

          <div className="graph-demo-container reveal">
            <div className="graph-canvas-mock">
              <div className="quadrant q-top-left">
                <span className="q-label">🔒 PRIVATE SPACE</span>
                <div 
                  className={`graph-node node-private ${selectedNode.name === "my_private_notes.txt" ? "active" : ""}`}
                  onClick={() => setSelectedNode({
                    name: "my_private_notes.txt",
                    visibility: "private",
                    chunks: 4,
                    connections: ["IT_Infrastructure_Spec.docx"]
                  })}
                >
                  <span className="dot"></span>
                  <span className="label">my_private_notes.txt</span>
                </div>
              </div>

              <div className="quadrant q-top-right">
                <span className="q-label">👥 MANAGEMENT SCOPE</span>
                <div 
                  className={`graph-node node-mgmt ${selectedNode.name === "Q4_Financial_Audit.pdf" ? "active" : ""}`}
                  onClick={() => setSelectedNode({
                    name: "Q4_Financial_Audit.pdf",
                    visibility: "management",
                    chunks: 18,
                    connections: ["Company_Travel_Policy.docx"]
                  })}
                >
                  <span className="dot"></span>
                  <span className="label">Q4_Financial_Audit.pdf</span>
                </div>
              </div>

              <div className="quadrant q-bottom-left">
                <span className="q-label">🌐 WORKSPACE PUBLIC</span>
                <div 
                  className={`graph-node node-ws ${selectedNode.name === "Company_Travel_Policy.docx" ? "active" : ""}`}
                  onClick={() => setSelectedNode({
                    name: "Company_Travel_Policy.docx",
                    visibility: "workspace",
                    chunks: 12,
                    connections: ["Q4_Financial_Audit.pdf"]
                  })}
                >
                  <span className="dot"></span>
                  <span className="label">Company_Travel_Policy.docx</span>
                </div>
              </div>

              <div className="quadrant q-bottom-right">
                <span className="q-label">🏢 DEPARTMENT SCOPE</span>
                <div 
                  className={`graph-node node-dept ${selectedNode.name === "IT_Infrastructure_Spec.docx" ? "active" : ""}`}
                  onClick={() => setSelectedNode({
                    name: "IT_Infrastructure_Spec.docx",
                    visibility: "department",
                    department: "IT Department",
                    chunks: 14,
                    connections: ["AWS_Cloud_Policy.md"]
                  })}
                >
                  <span className="dot"></span>
                  <span className="label">IT_Infrastructure_Spec.docx</span>
                </div>
                <div 
                  className={`graph-node node-dept ${selectedNode.name === "AWS_Cloud_Policy.md" ? "active" : ""}`}
                  style={{ marginTop: "16px", marginLeft: "28px" }}
                  onClick={() => setSelectedNode({
                    name: "AWS_Cloud_Policy.md",
                    visibility: "department",
                    department: "IT Department",
                    chunks: 9,
                    connections: ["IT_Infrastructure_Spec.docx"]
                  })}
                >
                  <span className="dot"></span>
                  <span className="label">AWS_Cloud_Policy.md</span>
                </div>
              </div>

              {/* Connecting line simulation */}
              <svg className="graph-lines-svg" viewBox="0 0 600 320">
                <line x1="450" y1="210" x2="480" y2="260" stroke="#10B981" strokeWidth="1.5" strokeDasharray="4,4" />
                <line x1="450" y1="210" x2="180" y2="240" stroke="rgba(255,255,255,0.15)" strokeWidth="1" />
              </svg>
            </div>

            <div className="graph-inspector-panel">
              <div className="panel-title">
                <span className="pulse-dot"></span> Node Inspector
              </div>
              <div className="node-detail-card">
                <h4 className="node-name">{selectedNode.name}</h4>
                <div className="node-meta-row">
                  <span className="meta-key">Visibility:</span>
                  <span className={`meta-val badge-${selectedNode.visibility}`}>{selectedNode.visibility.toUpperCase()}</span>
                </div>
                {selectedNode.department && (
                  <div className="node-meta-row">
                    <span className="meta-key">Department:</span>
                    <span className="meta-val highlight-dept">{selectedNode.department}</span>
                  </div>
                )}
                <div className="node-meta-row">
                  <span className="meta-key">Vector Chunks:</span>
                  <span className="meta-val mono">{selectedNode.chunks} chunks</span>
                </div>
                <div className="node-meta-row">
                  <span className="meta-key">Linked Nodes:</span>
                  <span className="meta-val mono">{selectedNode.connections.join(", ")}</span>
                </div>
                <p className="node-tip">
                  Click any document node on the graph to audit internal link networks and visibility boundaries across departments.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* GUARDRAIL SECTION */}
      <section id="guardrail">
        <div className="wrap">
          <div className="section-label">The hallucination guardrail</div>
          <h2>Most LLMs would rather guess than admit they don't know.</h2>
          <p className="section-sub">Jua applies a strict relevance threshold against your own documents. If the match isn't there, it tells you — instead of writing something confident and wrong.</p>
          <div className="guardrail-wrap reveal">
            <div className="gr-pane bad">
              <span className="gr-tag bad">Generic AI assistant</span>
              <div className="gr-q">"What's our parental leave policy in Singapore?"</div>
              <div className="gr-a">Most companies offer <span className="fab">12–16 weeks</span> of paid leave with optional extensions — your policy likely follows a <span className="fab">similar standard structure</span>.</div>
            </div>
            <div className="gr-pane good">
              <span className="gr-tag good">Jua</span>
              <div className="gr-q">"What's our parental leave policy in Singapore?"</div>
              <div className="gr-a">I don't have anything about that in the knowledge base. The closest match is "Global Benefits Overview.docx," which doesn't break out Singapore specifically — want me to flag this for HR to upload?</div>
            </div>
          </div>
        </div>
      </section>

      {/* PRIVACY SECTION */}
      <section id="privacy">
        <div className="wrap privacy-grid">
          <div>
            <div className="section-label">Enterprise privacy</div>
            <h2>Conversations stay between the people who had them.</h2>
            <p className="section-sub" style={{ marginBottom: 0 }}>When Slack exports or chat logs are uploaded, Jua masks the contents automatically and routes you to the source instead of surfacing the transcript.</p>
            <div className="visibility-rows">
              <div className="vis-row"><span className="vis-dot" style={{ background: "var(--red)" }}></span><span className="lab">Private</span><span className="desc">Visible only to the person who uploaded it.</span></div>
              <div className="vis-row"><span className="vis-dot" style={{ background: "var(--gold)" }}></span><span className="lab">Management</span><span className="desc">Shared with a team's leads, not the whole workspace.</span></div>
              <div className="vis-row"><span className="vis-dot" style={{ background: "var(--green)" }}></span><span className="lab">Workspace</span><span className="desc">Promoted by an admin into the shared knowledge base.</span></div>
            </div>
          </div>
          <div className="slack-mock">
            <div className="slack-line">
              <div className="slack-avatar" style={{ background: "#E84142" }}>K</div>
              <div style={{ flex: 1 }}><div className="slack-redact"></div><div className="slack-redact" style={{ width: "55%", marginTop: "8px" }}></div></div>
            </div>
            <div className="slack-line">
              <div className="slack-avatar" style={{ background: "#F5A623" }}>F</div>
              <div style={{ flex: 1 }}><div className="slack-redact" style={{ width: "62%" }}></div></div>
            </div>
            <div className="jua-nudge">This topic came up in a conversation between Kyle and Felicity. Want to talk to them directly?</div>
          </div>
        </div>
      </section>

      {/* ANALYTICS SECTION */}
      <section id="analytics">
        <div className="wrap">
          <div className="section-label">Workspace Analytics</div>
          <h2>Monitor query volumes, cache performance, and user activity.</h2>
          <p className="section-sub">Gain deep insights into your workspace usage. Track search queries, source coverage, user leaderboards, and on-chain credit consumption in real-time.</p>
          
          <div className="analytics-home-grid reveal">
            <div className="mini-analytics-card">
              <div className="mac-kpis">
                <div className="mac-kpi">
                  <span className="label">Total Queries</span>
                  <span className="val">14,802</span>
                  <span className="trend positive">↑ 12.4%</span>
                </div>
                <div className="mac-kpi">
                  <span className="label">Cache Hit Rate</span>
                  <span className="val">42.8%</span>
                  <span className="trend positive">↑ 3.1%</span>
                </div>
                <div className="mac-kpi">
                  <span className="label">Active Users</span>
                  <span className="val">184</span>
                  <span className="trend positive">↑ 8.2%</span>
                </div>
                <div className="mac-kpi">
                  <span className="label">USDC Saved</span>
                  <span className="val">2,492</span>
                  <span className="trend positive">↑ 15.0%</span>
                </div>
              </div>
              
              <div className="mac-chart-container">
                <div className="mac-chart-header">
                  <span>Query Ingestion vs Cache Hits (Last 7 Days)</span>
                  <div className="legend">
                    <span className="leg-item"><span className="leg-dot total"></span>Total Queries</span>
                    <span className="leg-item"><span className="leg-dot cache"></span>Cache Hits</span>
                  </div>
                </div>
                <div className="mac-svg-wrap">
                  <svg viewBox="0 0 500 120" className="mac-svg-chart" fill="none" stroke="currentColor">
                    <defs>
                      <linearGradient id="totalGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--red)" stopOpacity="0.25" />
                        <stop offset="100%" stopColor="var(--red)" stopOpacity="0.0" />
                      </linearGradient>
                      <linearGradient id="cacheGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--gold)" stopOpacity="0.2" />
                        <stop offset="100%" stopColor="var(--gold)" stopOpacity="0.0" />
                      </linearGradient>
                    </defs>
                    
                    {/* Dotted gridlines */}
                    <line x1="0" y1="30" x2="500" y2="30" stroke="var(--glass-border)" strokeDasharray="3,3" />
                    <line x1="0" y1="60" x2="500" y2="60" stroke="var(--glass-border)" strokeDasharray="3,3" />
                    <line x1="0" y1="90" x2="500" y2="90" stroke="var(--glass-border)" strokeDasharray="3,3" />
                    
                    {/* Area fills */}
                    <path d="M 0,110 L 80,85 L 160,95 L 240,45 L 320,60 L 400,30 L 480,20 L 480,120 L 0,120 Z" fill="url(#totalGrad)" />
                    <path d="M 0,115 L 80,100 L 160,105 L 240,80 L 320,88 L 400,70 L 480,62 L 480,120 L 0,120 Z" fill="url(#cacheGrad)" />
                    
                    {/* Paths */}
                    <path d="M 0,110 L 80,85 L 160,95 L 240,45 L 320,60 L 400,30 L 480,20" stroke="var(--red)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M 0,115 L 80,100 L 160,105 L 240,80 L 320,88 L 400,70 L 480,62" stroke="var(--gold)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    
                    {/* Highlighting dots */}
                    <circle cx="240" cy="45" r="4.5" fill="var(--red)" stroke="var(--ink)" strokeWidth="1.5" />
                    <circle cx="400" cy="30" r="4.5" fill="var(--red)" stroke="var(--ink)" strokeWidth="1.5" />
                    <circle cx="480" cy="20" r="4.5" fill="var(--red)" stroke="var(--ink)" strokeWidth="1.5" />
                  </svg>
                </div>
                <div className="mac-chart-labels">
                  <span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span><span>Sun</span>
                </div>
              </div>
            </div>
            
            <div className="analytics-details">
              <div className="detail-item">
                <h4>Granular Tenant Boundaries</h4>
                <p>Company Admins only see metrics for their own workspace. Super Admins retain global visibility across all tenants, powered by secured queries.</p>
              </div>
              <div className="detail-item">
                <h4>Cache Performance Tuning</h4>
                <p>Maximize credit efficiency by tracking hits on repeated queries. Jua caches verified documents locally, slashing latency down to milliseconds.</p>
              </div>
              <div className="detail-item">
                <h4>User Activity Feed & Knowledge Gaps</h4>
                <p>Audit search patterns, identify popular documents, and detect knowledge gaps where answers could not be found in the workspace vault.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section id="how">
        <div className="wrap">
          <div className="section-label">Getting started</div>
          <h2>Three steps, then your team is asking questions.</h2>
          <p className="section-sub">Sign-up is restricted on purpose: companies are pre-authorized, and email domains are checked against the workspace before anyone gets in.</p>
          <div className="steps">
            <div className="step reveal"><span className="num">1</span><h3>Connect your company</h3><p>The first person from a domain (like acme.com) to sign up becomes the workspace admin. Everyone after them waits for approval.</p></div>
            <div className="step reveal"><span className="num">2</span><h3>Fund on Avalanche</h3><p>Connect MetaMask or Core Wallet and top up query credits in USDC. Sub-second finality, no recurring card charges.</p></div>
            <div className="step reveal"><span className="num">3</span><h3>Query with citations</h3><p>Ask in plain language. Every answer streams in with the document, section, and page it came from.</p></div>
          </div>
        </div>
      </section>

      {/* ENTERPRISE INTEGRATIONS HUB SECTION */}
      <section id="integrations">
        <div className="wrap">
          <div className="section-label">Enterprise Sync Hub</div>
          <h2>Connect your company folders, forms, and social channels.</h2>
          <p className="section-sub">Sync documents dynamically from Google Drive, GitHub, Microsoft OneDrive, Meta Platforms, Tally.so Forms, or AI Agents via MCP.</p>
          
          <div className="integration-tabs-card reveal">
            <div className="tabs-header">
              <button 
                className={`tab-link ${activeTab === "drive" ? "active" : ""}`}
                onClick={() => setActiveTab("drive")}
              >
                Google Drive
              </button>
              <button 
                className={`tab-link ${activeTab === "github" ? "active" : ""}`}
                onClick={() => setActiveTab("github")}
              >
                GitHub Repos
              </button>
              <button 
                className={`tab-link ${activeTab === "onedrive" ? "active" : ""}`}
                onClick={() => setActiveTab("onedrive")}
              >
                MS OneDrive
              </button>
              <button 
                className={`tab-link ${activeTab === "agents" ? "active" : ""}`}
                onClick={() => setActiveTab("agents")}
              >
                🤖 AI Agents (MCP)
              </button>
              <button 
                className={`tab-link ${activeTab === "meta" ? "active" : ""}`}
                onClick={() => setActiveTab("meta")}
              >
                📲 Meta Webhooks
              </button>
              <button 
                className={`tab-link ${activeTab === "tally" ? "active" : ""}`}
                onClick={() => setActiveTab("tally")}
              >
                📋 Tally.so Forms
              </button>
            </div>
            
            <div className="tab-content">
              {activeTab === "drive" && (
                <div className="tab-pane">
                  <div className="pane-info">
                    <h3>Sync via Google Drive Apps Script</h3>
                    <p>
                      Automate document ingestion from your company Google Drive. This integration runs on a recurring trigger to sync a folder's files directly to Jua.
                    </p>
                    <p style={{ marginTop: "12px" }}>
                      <strong>Supported Formats:</strong> Markdown (<code>.md</code>, <code>.markdown</code>), plain text (<code>.txt</code>), Word documents (<code>.docx</code>), PDFs (<code>.pdf</code>), and native Google Docs — all extracted and parsed automatically.
                    </p>
                    <p style={{ marginTop: "12px" }}>
                      <strong>Automatic Updates:</strong> You do not need to create new files to push updates. Modifying an existing file in Google Drive updates the document in Jua.
                    </p>
                    
                    <div className="setup-steps" style={{ marginTop: "20px" }}>
                      <div className="s-step"><span className="dot"></span> Create/choose a Google Drive folder and copy its ID from the browser URL.</div>
                      <div className="s-step"><span className="dot"></span> Go to <code>script.google.com</code> and click "New Project".</div>
                      <div className="s-step"><span className="dot"></span> Paste the Google Apps Script code snippet on the right.</div>
                      <div className="s-step"><span className="dot"></span> Configure your credentials: set <code>USER_EMAIL</code>, <code>USER_PASSWORD</code>, and <code>DRIVE_FOLDER_ID</code>.</div>
                      <div className="s-step"><span className="dot"></span> In Apps Script, click the clock icon (Triggers) and add a Time-driven trigger to run <code>syncVaultToJua</code> hourly.</div>
                    </div>
                  </div>
                  
                  <div className="code-box-container">
                    <div className="code-box-header">
                      <span>Google Apps Script Snippet</span>
                      <button className="copy-btn" onClick={() => handleCopy(driveCode, "drive")}>
                        {copiedText === "drive" ? "✓ Copied" : "Copy Code"}
                      </button>
                    </div>
                    <pre className="code-box"><code>{driveCode}</code></pre>
                  </div>
                </div>
              )}
              
              {activeTab === "github" && (
                <div className="tab-pane">
                  <div className="pane-info">
                    <h3>Sync via GitHub Actions Workflow</h3>
                    <p>
                      Keep repository readme files and team wiki docs automatically aligned with your Jua Vault using a simple GitHub Actions CI/CD trigger.
                    </p>
                    <p style={{ marginTop: "12px" }}>
                      <strong>Supported Formats:</strong> Markdown (<code>.md</code>, <code>.markdown</code>), plain text (<code>.txt</code>), Word documents (<code>.docx</code>), and PDFs (<code>.pdf</code>) committed anywhere in your repository.
                    </p>
                    <p style={{ marginTop: "12px" }}>
                      <strong>Incremental Updates:</strong> When files are modified and pushed to your branch, the GitHub Action automatically sends the updated contents. Jua tracks file paths to refresh existing documents in place.
                    </p>
                    
                    <div className="setup-steps" style={{ marginTop: "20px" }}>
                      <div className="s-step"><span className="dot"></span> In your Jua profile settings, copy your API credentials token.</div>
                      <div className="s-step"><span className="dot"></span> Navigate to GitHub settings and add <code>JUA_API_TOKEN</code> as a Repository Secret.</div>
                      <div className="s-step"><span className="dot"></span> Create a workflow file at <code>.github/workflows/jua-sync.yml</code> in your codebase.</div>
                      <div className="s-step"><span className="dot"></span> Paste the YAML code snippet. Adjust the branch or paths (e.g. <code>docs/**</code>) if needed.</div>
                      <div className="s-step"><span className="dot"></span> Push the workflow file. Any future commit updates the corresponding documents in Jua automatically.</div>
                    </div>
                  </div>
                  
                  <div className="code-box-container">
                    <div className="code-box-header">
                      <span>GitHub Actions Workflow (YAML)</span>
                      <button className="copy-btn" onClick={() => handleCopy(githubCode, "github")}>
                        {copiedText === "github" ? "✓ Copied" : "Copy Code"}
                      </button>
                    </div>
                    <pre className="code-box"><code>{githubCode}</code></pre>
                  </div>
                </div>
              )}
              
              {activeTab === "onedrive" && (
                <div className="tab-pane">
                  <div className="pane-info">
                    <h3>Sync via Microsoft OneDrive Webhook</h3>
                    <p>
                      Integrate with Microsoft 365. Receive real-time push notifications when documents change in your team's OneDrive or SharePoint library.
                    </p>
                    <p style={{ marginTop: "12px" }}>
                      <strong>Supported Formats:</strong> Markdown (<code>.md</code>, <code>.markdown</code>), plain text (<code>.txt</code>), Word documents (<code>.docx</code>), and PDFs (<code>.pdf</code>) located inside your shared OneDrive folders.
                    </p>
                    <p style={{ marginTop: "12px" }}>
                      <strong>Seamless Sync:</strong> Only modified files are processed and synced. When a collaborator edits a shared file in OneDrive, Microsoft Graph triggers a webhook.
                    </p>
                    
                    <div className="setup-steps" style={{ marginTop: "20px" }}>
                      <div className="s-step"><span className="dot"></span> Register a new Application in the Microsoft Entra ID (Azure AD) portal.</div>
                      <div className="s-step"><span className="dot"></span> Grant Application Permissions for <code>Files.Read.All</code> and <code>Sites.Read.All</code>.</div>
                      <div className="s-step"><span className="dot"></span> Host the provided Node.js sync webhook script on a serverless function or public server.</div>
                      <div className="s-step"><span className="dot"></span> Create a Microsoft Graph Subscription for change notifications on your folder path.</div>
                      <div className="s-step"><span className="dot"></span> Edits made to your OneDrive documents will instantly update in Jua in the background.</div>
                    </div>
                  </div>
                  
                  <div className="code-box-container">
                    <div className="code-box-header">
                      <span>Node.js / Express Sync Webhook</span>
                      <button className="copy-btn" onClick={() => handleCopy(onedriveCode, "onedrive")}>
                        {copiedText === "onedrive" ? "✓ Copied" : "Copy Code"}
                      </button>
                    </div>
                    <pre className="code-box"><code>{onedriveCode}</code></pre>
                  </div>
                </div>
              )}

              {activeTab === "agents" && (
                <div className="tab-pane">
                  <div className="pane-info">
                    <h3>Model Context Protocol (MCP) Integration</h3>
                    <p>
                      Give external AI agents (like Claude Desktop, Cursor, or custom script bots) direct access to your workspace. Agents can fetch citations, write documents, and run semantic queries.
                    </p>
                    <p style={{ marginTop: "12px" }}>
                      <strong>Zero Local Setup:</strong> Kuzana-Brain runs a native Server-Sent Events (SSE) transport for MCP. Agents connect directly over the internet using a secure credentials token.
                    </p>
                    <p style={{ marginTop: "12px" }}>
                      <strong>Granular Scoping:</strong> Generate scoped API keys. A <code>read</code>-only token prevents agents from making edits, while keys created by regular members automatically inherit user access limits.
                    </p>
                    
                    <div className="setup-steps" style={{ marginTop: "20px" }}>
                      <div className="s-step"><span className="dot"></span> Go to your user dashboard and navigate to <b>Agent API Keys</b>.</div>
                      <div className="s-step"><span className="dot"></span> Click <b>Create API Key</b>, select your scopes, and copy the secret token.</div>
                      <div className="s-step"><span className="dot"></span> Paste the Claude Desktop configuration on the right in your config file.</div>
                      <div className="s-step"><span className="dot"></span> Restart Claude Desktop. It will instantly gain access to the <code>query_brain</code> and <code>sync_document</code> tools!</div>
                    </div>
                  </div>
                  
                  <div className="code-box-container">
                    <div className="code-box-header">
                      <span>Claude Desktop Config (JSON)</span>
                      <button className="copy-btn" onClick={() => handleCopy(agentsCode, "agents")}>
                        {copiedText === "agents" ? "✓ Copied" : "Copy Code"}
                      </button>
                    </div>
                    <pre className="code-box"><code>{agentsCode}</code></pre>
                  </div>
                </div>
              )}

              {activeTab === "meta" && (
                <div className="tab-pane">
                  <div className="pane-info">
                    <h3>Sync via Meta Lead Ads & Webhooks</h3>
                    <p>
                      Capture customer inquiries, lead submissions, and social messaging logs from Meta Platforms (Facebook Lead Ads, Instagram, and WhatsApp Business).
                    </p>
                    <p style={{ marginTop: "12px" }}>
                      <strong>Automatic Formatting:</strong> Webhook payloads are automatically parsed and formatted into structured Markdown documents complete with timestamps and response fields.
                    </p>
                    <p style={{ marginTop: "12px" }}>
                      <strong>Real-Time Indexing:</strong> As soon as a user submits a Meta Lead Form, the webhook triggers, generating embeddings and storing the submission directly in your workspace knowledge base.
                    </p>
                    
                    <div className="setup-steps" style={{ marginTop: "20px" }}>
                      <div className="s-step"><span className="dot"></span> Open your Meta Developer App and navigate to Webhooks.</div>
                      <div className="s-step"><span className="dot"></span> Copy your Jua Webhook verification URL: <code>/api/v1/integrations/meta/webhook</code>.</div>
                      <div className="s-step"><span className="dot"></span> Set your verify token and subscribe to <code>leadgen</code> events.</div>
                      <div className="s-step"><span className="dot"></span> Submissions automatically transform into cited Markdown documents in your knowledge base.</div>
                    </div>
                  </div>
                  
                  <div className="code-box-container">
                    <div className="code-box-header">
                      <span>Meta Webhook Handler (Python / FastAPI)</span>
                      <button className="copy-btn" onClick={() => handleCopy(metaCode, "meta")}>
                        {copiedText === "meta" ? "✓ Copied" : "Copy Code"}
                      </button>
                    </div>
                    <pre className="code-box"><code>{metaCode}</code></pre>
                  </div>
                </div>
              )}

              {activeTab === "tally" && (
                <div className="tab-pane">
                  <div className="pane-info">
                    <h3>Sync via Tally.so Webhooks</h3>
                    <p>
                      Turn Tally.so form responses, employee surveys, feedback, and client requests into instantly searchable corporate knowledge.
                    </p>
                    <p style={{ marginTop: "12px" }}>
                      <strong>HMAC Signature Verification:</strong> Webhooks are secured with SHA-256 HMAC signatures to guarantee authentic payload verification.
                    </p>
                    <p style={{ marginTop: "12px" }}>
                      <strong>Instant Markdown Translation:</strong> Complex Tally form questions, multi-select checkboxes, and text areas are structured into readable Markdown documents.
                    </p>
                    
                    <div className="setup-steps" style={{ marginTop: "20px" }}>
                      <div className="s-step"><span className="dot"></span> Open your Tally.so form settings and click Webhooks.</div>
                      <div className="s-step"><span className="dot"></span> Add webhook endpoint URL: <code>/api/v1/integrations/tally/webhook</code>.</div>
                      <div className="s-step"><span className="dot"></span> Paste your workspace signing secret.</div>
                      <div className="s-step"><span className="dot"></span> Form submissions will automatically create grounded Markdown entries in Jua.</div>
                    </div>
                  </div>
                  
                  <div className="code-box-container">
                    <div className="code-box-header">
                      <span>Tally.so Webhook Handler (Python / FastAPI)</span>
                      <button className="copy-btn" onClick={() => handleCopy(tallyCode, "tally")}>
                        {copiedText === "tally" ? "✓ Copied" : "Copy Code"}
                      </button>
                    </div>
                    <pre className="code-box"><code>{tallyCode}</code></pre>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* FREQUENTLY ASKED QUESTIONS SECTION */}
      <section id="faq" className="faq-section">
        <div className="wrap">
          <div className="section-label">Frequently Asked Questions</div>
          <h2>Got questions? We've got answers.</h2>
          <p className="section-sub">Everything you need to know about Jua's enterprise security, department permissions, live sync, and AI agent integrations.</p>
          
          <div className="faq-accordion reveal">
            {/* BYOC FAQ ITEM */}
            <div className={`faq-item ${openFaq === 0 ? "active" : ""}`}>
              <button className="faq-question" onClick={() => setOpenFaq(openFaq === 0 ? null : 0)}>
                <span>Can we keep all our confidential files and AI inside our own private cloud?</span>
                <svg className="faq-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M6 9l6 6 6-6"/>
                </svg>
              </button>
              <div className="faq-answer">
                <div className="faq-answer-inner">
                  <p>
                    <strong>Yes, absolutely!</strong> With our new <strong>Private Cloud (BYOC)</strong> feature, your organization can run our lightweight runner container inside your own AWS, Azure, Google Cloud, or on-premise server.
                  </p>
                  <p style={{ marginTop: "10px" }}>
                    All document indexing, vector searches, and AI answers happen 100% inside your private network. Raw files never leave your infrastructure, while your team still gets the same clean, cited Jua web dashboard.
                  </p>
                </div>
              </div>
            </div>

            {/* ITEM 1 */}
            <div className={`faq-item ${openFaq === 1 ? "active" : ""}`}>
              <button className="faq-question" onClick={() => setOpenFaq(openFaq === 1 ? null : 1)}>
                <span>Can't our company just use a Claude Skill or Custom GPT?</span>
                <svg className="faq-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M6 9l6 6 6-6"/>
                </svg>
              </button>
              <div className="faq-answer">
                <div className="faq-answer-inner">
                  <p>
                    Standard chat prompts, Claude Skills, and Custom GPTs run inside a single user's ephemeral chat window. They lack <strong>corporate role permissions</strong> (<code>admin</code> / <code>management</code> / <code>member</code>), <strong>department access boundaries</strong> (e.g., IT vs HR), database-level enforcement (<code>HTTP 403</code>), and automated background sync webhooks.
                  </p>
                  <p style={{ marginTop: "10px" }}>
                    Jua provides the governed enterprise backend required for organizational deployment — while allowing AI agents (like Claude Desktop and Cursor) to safely connect into it as clients.
                  </p>
                </div>
              </div>
            </div>

            {/* ITEM 2 */}
            <div className={`faq-item ${openFaq === 2 ? "active" : ""}`}>
              <button className="faq-question" onClick={() => setOpenFaq(openFaq === 2 ? null : 2)}>
                <span>How does department-level privacy and scoped search work?</span>
                <svg className="faq-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M6 9l6 6 6-6"/>
                </svg>
              </button>
              <div className="faq-answer">
                <div className="faq-answer-inner">
                  <p>
                    Jua enforces strict corporate department boundaries. Users can scope their search strictly to 🌐 <strong>Entire Workspace</strong>, 📁 <strong>My Department</strong> (e.g. IT or HR), or 🔒 <strong>My Private Space</strong>.
                  </p>
                  <p style={{ marginTop: "10px" }}>
                    Members can only upload files under their assigned department. Non-department members are blocked at the vector database layer with <code>HTTP 403 Forbidden</code>, eliminating search noise and preventing internal data leaks.
                  </p>
                </div>
              </div>
            </div>

            {/* ITEM 3 */}
            <div className={`faq-item ${openFaq === 3 ? "active" : ""}`}>
              <button className="faq-question" onClick={() => setOpenFaq(openFaq === 3 ? null : 3)}>
                <span>How does continuous vault sync keep our knowledge updated in real-time?</span>
                <svg className="faq-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M6 9l6 6 6-6"/>
                </svg>
              </button>
              <div className="faq-answer">
                <div className="faq-answer-inner">
                  <p>
                    Unlike manual file drops in raw chat tools, Jua runs automated background sync pipelines for <strong>Google Drive</strong>, <strong>GitHub Actions</strong>, <strong>Microsoft OneDrive</strong>, <strong>Meta (WhatsApp & Leads)</strong>, and <strong>Tally Forms</strong>.
                  </p>
                  <p style={{ marginTop: "10px" }}>
                    When a policy or document is updated anywhere in your company, Jua re-indexes the changes incrementally without manual re-uploads.
                  </p>
                </div>
              </div>
            </div>

            {/* ITEM 4 */}
            <div className={`faq-item ${openFaq === 4 ? "active" : ""}`}>
              <button className="faq-question" onClick={() => setOpenFaq(openFaq === 4 ? null : 4)}>
                <span>How do Avalanche USDC credit payments work for organizations?</span>
                <svg className="faq-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M6 9l6 6 6-6"/>
                </svg>
              </button>
              <div className="faq-answer">
                <div className="faq-answer-inner">
                  <p>
                    Query usage is metered in on-chain credits on the Avalanche C-Chain (1 USDC = 10 credits). Backend payment verification validates on-chain transfers with replay protection.
                  </p>
                  <p style={{ marginTop: "10px" }}>
                    This provides organizations with transparent, pay-as-you-go metered billing without credit card lock-in contracts or recurring subscription fees.
                  </p>
                </div>
              </div>
            </div>

            {/* ITEM 5 */}
            <div className={`faq-item ${openFaq === 5 ? "active" : ""}`}>
              <button className="faq-question" onClick={() => setOpenFaq(openFaq === 5 ? null : 5)}>
                <span>Can admins audit search activity and detect knowledge gaps?</span>
                <svg className="faq-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M6 9l6 6 6-6"/>
                </svg>
              </button>
              <div className="faq-answer">
                <div className="faq-answer-inner">
                  <p>
                    Yes. Jua gives Workspace Admins complete telemetry, including total query volumes, cache hit rate performance, active user leaderboards, and <strong>Knowledge Gap Detection</strong>.
                  </p>
                  <p style={{ marginTop: "10px" }}>
                    If employees ask questions that cannot be answered from the existing document vault, Jua flags these gaps for management to review and upload missing policy docs.
                  </p>
                </div>
              </div>
            </div>

            {/* ITEM 6 */}
            <div className={`faq-item ${openFaq === 6 ? "active" : ""}`}>
              <button className="faq-question" onClick={() => setOpenFaq(openFaq === 6 ? null : 6)}>
                <span>How does Jua integrate with Claude Desktop and Cursor via MCP?</span>
                <svg className="faq-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M6 9l6 6 6-6"/>
                </svg>
              </button>
              <div className="faq-answer">
                <div className="faq-answer-inner">
                  <p>
                    Instead of being replaced by Claude, <strong>Jua powers Claude</strong>. Jua runs a native Model Context Protocol (MCP) server over SSE (<code>/mcp/sse</code>).
                  </p>
                  <p style={{ marginTop: "10px" }}>
                    Claude Desktop and Cursor connect directly to Jua as clients using scoped API keys. Claude uses Jua as its secure, cited institutional memory while Jua remains the authoritative retrieval engine and access gatekeeper.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* AVALANCHE CREDITS SECTION */}
      <section id="wallet">
        <div className="wrap wallet-grid">
          <div>
            <div className="section-label">Paid on avalanche</div>
            <h2>Top up credits directly. No subscriptions, no middlemen.</h2>
            <p className="section-sub" style={{ marginBottom: "28px" }}>Push USDC to the treasury on Avalanche C-Chain and credits land instantly — verified on-chain, so balances can't be double-spent or charged back.</p>
            <div className="collab-strip">
              <div className="avatars">
                <div className="av" style={{ background: "#E84142" }}>C</div>
                <div className="av" style={{ background: "#F5A623" }}>M</div>
              </div>
              <div style={{ fontSize: "13.5px", color: "var(--muted)" }}>👥 <strong style={{ color: "var(--paper)" }}>Ceez (Finance Admin)</strong> has researched something similar — worth a quick sync?</div>
            </div>
          </div>

          <div className="wallet-card reveal">
            <div className="wallet-row">
              <span className="wallet-label">CREDIT BALANCE</span>
              <span className="mono" style={{ fontSize: "11.5px", color: "var(--green)" }}>● Fuji testnet</span>
            </div>
            <div className="balance" id="balanceDisplay">
              {(1240 + usdcAmount * 10).toLocaleString()}
              <span className="unit">credits</span>
            </div>
            <div className="slider-row">
              <input
                type="range"
                min="0"
                max="500"
                value={usdcAmount}
                onChange={(e) => updateWallet(Number(e.target.value))}
                id="usdcSlider"
              />
            </div>
            <div className="wallet-meta">
              <span id="usdcLabel">{usdcAmount} USDC</span>
              <span>1 USDC = 10 credits</span>
            </div>
            <button className="btn btn-primary full-btn" onClick={sendTx}>Connect Wallet &amp; Top Up</button>
            <div className={`tx-status ${txSuccess ? "ok" : ""}`} id="txStatus" style={{ marginTop: "14px" }}>
              {txStatus}
            </div>
          </div>
        </div>
      </section>

      <footer>
        <div className="wrap foot-grid">
          <div className="left">
            <div className="brand" style={{ fontSize: "17px" }}>
              <svg className="sunmark" viewBox="0 0 100 100" fill="none" width="18" height="18">
                <circle cx="50" cy="50" r="16" fill="#F5A623"/>
                <g stroke="#F5A623" strokeWidth="4" strokeLinecap="round">
                  <line x1="50" y1="8" x2="50" y2="20"/>
                  <line x1="50" y1="80" x2="50" y2="92"/>
                  <line x1="8" y1="50" x2="20" y2="50"/>
                  <line x1="80" y1="50" x2="92" y2="50"/>
                  <line x1="20" y1="20" x2="28" y2="28"/>
                  <line x1="72" y1="72" x2="80" y2="80"/>
                  <line x1="20" y1="80" x2="28" y2="72"/>
                  <line x1="72" y1="28" x2="80" y2="20"/>
                </g>
              </svg>
              Jua
            </div>
            <p style={{ color: "var(--muted-2)", fontSize: "13px", marginTop: "8px", maxWidth: "340px" }}>The institutional brain. Grounded answers, department access control, paid on Avalanche.</p>
          </div>
          <div className="foot-links">
            <a href="#guardrail">Guardrails</a>
            <a href="#departments">Departments</a>
            <a href="#graph">Knowledge Graph</a>
            <a href="#privacy">Privacy</a>
            <a href="#analytics">Analytics</a>
            <a href="#integrations">Integrations</a>
            <a href="#faq">FAQ</a>
            <a href="#wallet">Credits</a>
          </div>
        </div>
      </footer>
    </div>
  );

  function updateWallet(v: number) {
    setUsdcAmount(v);
  }
}
