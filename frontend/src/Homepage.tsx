import { useEffect, useState } from "react";
import "./Homepage.css";

export default function Homepage({ onShowAuth }: { onShowAuth: (mode: "login" | "signup") => void }) {
  const [streamText, setStreamText] = useState("");
  const [showCite, setShowCite] = useState(false);
  const [showSource, setShowSource] = useState(false);
  const [usdcAmount, setUsdcAmount] = useState(0);
  const [txStatus, setTxStatus] = useState("");
  const [txSuccess, setTxSuccess] = useState(false);
  const [activeTab, setActiveTab] = useState<"drive" | "github" | "onedrive" | "agents">("drive");
  const [copiedText, setCopiedText] = useState("");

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
            <li><a href="#privacy">Privacy</a></li>
            <li><a href="#analytics">Analytics</a></li>
            <li><a href="#integrations">Integrations</a></li>
            <li><a href="#how">How it works</a></li>
            <li><a href="#wallet">Avalanche credits</a></li>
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
            <p className="sub">Jua turns your company's documents into cited, streamed answers — and tells you plainly when it doesn't know. No credit cards. Usage is metered in on-chain credits, topped up with stablecoins.</p>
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

      <section id="features">
        <div className="wrap">
          <div className="section-label">What jua does</div>
          <h2>One brain, every document, always accountable.</h2>
          <p className="section-sub">Upload policies, onboarding guides, reports, and chat exports. Jua indexes them privately and answers in plain language — never without a source.</p>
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
                <path d="M13 2 3 14h7l-1 8 11-12h-7z"/>
              </svg>
              <h3>Streamed, not stalled</h3>
              <p>Answers arrive token by token over a live connection, so the workspace brain feels as fast as a teammate.</p>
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
              <h3>Governance, not chaos</h3>
              <p>Anyone can upload. Admins review and promote what belongs in the shared knowledge base, and retire what doesn't.</p>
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
          </div>
        </div>
      </section>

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
                <h4>User Activity Feed</h4>
                <p>Audit search patterns, identify popular documents, and detect knowledge gaps where answers could not be found in the workspace vault.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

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

      <section id="integrations">
        <div className="wrap">
          <div className="section-label">Enterprise Sync Hub</div>
          <h2>Connect your company folders and codebase in minutes.</h2>
          <p className="section-sub">Sync documents dynamically from Google Drive, GitHub, or Microsoft OneDrive. Jua automatically parses, chunks, and indexes your files in your private secure vault.</p>
          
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
                GitHub Repositories
              </button>
              <button 
                className={`tab-link ${activeTab === "onedrive" ? "active" : ""}`}
                onClick={() => setActiveTab("onedrive")}
              >
                Microsoft OneDrive
              </button>
              <button 
                className={`tab-link ${activeTab === "agents" ? "active" : ""}`}
                onClick={() => setActiveTab("agents")}
              >
                🤖 AI Agents & MCP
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
                      <strong>Automatic Updates:</strong> You do not need to create new files to push updates. Modifying an existing file in Google Drive updates the document in Jua. Only the changes you make are pushed to the Jua dashboard, keeping the indexing fast and efficient.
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
                      <strong>Incremental Updates:</strong> There is no need to manually re-add documents. When files are modified and pushed to your branch, the GitHub Action automatically sends the updated contents. Jua tracks file paths to refresh existing documents in place, rather than duplicating them.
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
                      <strong>Seamless Sync:</strong> Only modified files are processed and synced. When a collaborator edits a shared file in OneDrive, Microsoft Graph triggers a webhook. The webhook server downloads the changes and updates the file on your Jua dashboard.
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
                      <strong>Zero Local Setup:</strong> Kuzana-Brain runs a native Server-Sent Events (SSE) transport for MCP. Agents connect directly over the internet using a secure, scoped credentials token.
                    </p>
                    <p style={{ marginTop: "12px" }}>
                      <strong>Granular Scoping:</strong> Generate scoped API keys. A <code>read</code>-only token prevents agents from making edits, while keys created by regular members automatically inherit the user's role-based access limits.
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
            </div>
          </div>
        </div>
      </section>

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
              <div style={{ fontSize: "13.5px", color: "var(--muted)" }}>👥 <strong style={{ color: "var(--paper)" }}>Ceez</strong> has researched something similar — worth a quick sync?</div>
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
            <p style={{ color: "var(--muted-2)", fontSize: "13px", marginTop: "8px", maxWidth: "340px" }}>The institutional brain. Grounded answers, governed access, paid on Avalanche.</p>
          </div>
          <div className="foot-links">
            <a href="#guardrail">Guardrails</a>
            <a href="#privacy">Privacy</a>
            <a href="#analytics">Analytics</a>
            <a href="#integrations">Integrations</a>
            <a href="#how">How it works</a>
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
