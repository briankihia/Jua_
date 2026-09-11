import { useEffect, useRef, useState } from "react";
import { api, getToken, setToken } from "@/lib/api";
import { connectWallet, faucet, payUsdc, getUsdcBalance } from "@/lib/chain";
import Homepage from "./Homepage";

type Source = { n: number; source: string; loc?: string; snippet: string; similarity?: number };
type Msg = { role: "user" | "assistant"; content: string; sources?: Source[] };
type Me = { id: number; name: string; role: string; email: string; workspace_id?: number; department_id?: number | null };
type Thread = { id: string; title: string; created_at: string };
type Doc = {
  id: number;
  source: string;
  visibility: string;
  is_personal: boolean;
  uploader_id: number;
  uploader: string;
  mine: boolean;
  chunks: number;
  department_id?: number | null;
};

type AgentApiKeyResponse = {
  id: number;
  name: string;
  scopes: string;
  created_at: string;
  raw_key?: string;
};

type WorkspaceInfo = {
  id: number;
  name: string;
  tier: string;
  monthly_query_limit: number;
  monthly_queries_used: number;
  max_users: number;
  current_users_count: number;
  billing_cycle_start: string | null;
  billing_cycle_end: string | null;
};

export default function Page() {
  const [ready, setReady] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  const [workspaceName, setWorkspaceName] = useState("");
  const [workspaceInfo, setWorkspaceInfo] = useState<WorkspaceInfo | null>(null);
  const [credits, setCredits] = useState(0);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [showAuthModal, setShowAuthModal] = useState<"login" | "signup" | null>(null);

  async function loadSession() {
    const data = await api.me();
    setMe(data.user);
    setWorkspaceName(data.workspace.name);
    setWorkspaceInfo(data.workspace);
    setCredits(data.credits_remaining);
    setMessages(await api.history());
  }

  useEffect(() => {
    if (!getToken()) {
      setReady(true);
      return;
    }
    loadSession()
      .catch(() => setToken(null))
      .finally(() => setReady(true));
  }, []);

  function logout() {
    setToken(null);
    setMe(null);
    setMessages([]);
  }

  if (!ready) return <div className="app" />;
  if (!me)
    return (
      <>
        <Homepage onShowAuth={(mode) => setShowAuthModal(mode)} />
        {showAuthModal && (
          <div className="modal-overlay" onClick={() => setShowAuthModal(null)}>
            <div className="modal-content" onClick={(e) => e.stopPropagation()}>
              <button className="modal-close" onClick={() => setShowAuthModal(null)}>×</button>
              <AuthScreen
                initialMode={showAuthModal}
                onAuthed={async () => {
                  setShowAuthModal(null);
                  await loadSession();
                }}
              />
            </div>
          </div>
        )}
      </>
    );

  return (
    <ChatApp
      me={me}
      workspace={workspaceName}
      workspaceInfo={workspaceInfo}
      credits={credits}
      setCredits={setCredits}
      messages={messages}
      setMessages={setMessages}
      onSwitch={loadSession}
      onLogout={logout}
    />
  );
}

// ============================================================ Auth screen ===
function AuthScreen({ onAuthed, initialMode = "login" }: { onAuthed: () => Promise<void>; initialMode?: "login" | "signup" }) {
  const [mode, setMode] = useState<"login" | "signup">(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [companies, setCompanies] = useState<{ id: number; name: string }[]>([]);
  const [selectedCompanyId, setSelectedCompanyId] = useState<number | "">("");
  const [err, setErr] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    api.getCompanies()
      .then((list) => {
        setCompanies(list);
        if (list.length > 0) {
          setSelectedCompanyId(list[0].id);
        }
      })
      .catch((e) => console.error("Error loading companies:", e));
  }, []);

  async function submit() {
    setErr("");
    setSuccessMsg("");
    setBusy(true);
    try {
      if (mode === "signup" && !selectedCompanyId) {
        throw new Error("Please select a company.");
      }
      if (mode === "login") {
        const res = await api.login(email, password);
        setToken(res.token);
        await onAuthed();
      } else {
        await api.signup({
          name,
          email,
          password,
          workspace_id: Number(selectedCompanyId),
        });
        setSuccessMsg("Account created! Please log in.");
        setMode("login");
      }
    } catch (e: any) {
      if (e.message && e.message.includes("SUCCESS_PENDING_APPROVAL:")) {
        const msg = e.message.replace("SUCCESS_PENDING_APPROVAL:", "").trim();
        setSuccessMsg(msg);
        setEmail("");
        setPassword("");
        setName("");
      } else {
        setErr(e.message);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      {/* Logo */}
      <div className="auth-logo">
        <svg className="auth-logo-mark" viewBox="0 0 100 100" fill="none">
          <circle cx="50" cy="50" r="16" fill="#F5A623" />
          <g stroke="#F5A623" strokeWidth="4" strokeLinecap="round">
            <line x1="50" y1="8"  x2="50" y2="20" />
            <line x1="50" y1="80" x2="50" y2="92" />
            <line x1="8"  y1="50" x2="20" y2="50" />
            <line x1="80" y1="50" x2="92" y2="50" />
            <line x1="20" y1="20" x2="28" y2="28" />
            <line x1="72" y1="72" x2="80" y2="80" />
            <line x1="20" y1="80" x2="28" y2="72" />
            <line x1="72" y1="28" x2="80" y2="20" />
          </g>
        </svg>
        <span className="auth-logo-name">Jua</span>
      </div>
      <p className="auth-tagline">
        Ask your organisation anything. Cited answers, paid for on Avalanche.
      </p>

      {/* Tab switcher */}
      <div className="auth-tabs">
        <button
          className={mode === "login" ? "auth-tab active" : "auth-tab"}
          onClick={() => { setMode("login"); setErr(""); setSuccessMsg(""); }}
        >
          Log in
        </button>
        <button
          className={mode === "signup" ? "auth-tab active" : "auth-tab"}
          onClick={() => { setMode("signup"); setErr(""); setSuccessMsg(""); }}
        >
          Sign up
        </button>
      </div>

      {/* Signup-only fields */}
      {mode === "signup" && (
        <>
          <div className="auth-field">
            <label>Your name</label>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Doe" />
          </div>
          <div className="auth-field">
            <label>Company</label>
            <select value={selectedCompanyId} onChange={(e) => setSelectedCompanyId(Number(e.target.value))}>
              <option value="" disabled>— Select company —</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
        </>
      )}

      {/* Common fields */}
      <div className="auth-field">
        <label>Email</label>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
      </div>
      <div className="auth-field">
        <label>Password</label>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          placeholder="••••••••"
        />
      </div>

      <button className="auth-submit-btn" onClick={submit} disabled={busy}>
        {busy ? "…" : mode === "login" ? "Log in" : "Create account"}
      </button>

      {err && <div className="auth-err">{err}</div>}
      {successMsg && <div className="auth-ok">{successMsg}</div>}
    </div>
  );
}

// ============================================================== Chat app ===
function ChatApp({
  me,
  workspace,
  workspaceInfo,
  credits,
  setCredits,
  messages,
  setMessages,
  onSwitch,
  onLogout,
}: {
  me: Me;
  workspace: string;
  workspaceInfo: WorkspaceInfo | null;
  credits: number;
  setCredits: (n: number) => void;
  messages: Msg[];
  setMessages: React.Dispatch<React.SetStateAction<Msg[]>>;
  onSwitch: () => Promise<void>;
  onLogout: () => void;
}) {
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  const [wallet, setWallet] = useState("");
  const [docVersion, setDocVersion] = useState(0);
  const [isPrivate, setIsPrivate] = useState(false);
  const [departments, setDepartments] = useState<{ id: number; name: string }[]>([]);
  const [searchScope, setSearchScope] = useState("workspace");
  const [uploadDeptId, setUploadDeptId] = useState<number | "">("");
  const [newDeptName, setNewDeptName] = useState("");
  const [demo, setDemo] = useState<{ password: string; users: Me[] }>({ password: "", users: [] });
  const chatRef = useRef<HTMLDivElement>(null);
  const [editingDocId, setEditingDocId] = useState<number | "new" | null>(null);
  const [activeView, setActiveView] = useState<"chat" | "docs" | "graph" | "billing" | "admin" | "integrations" | "byoc" | "super-admin" | "developer">("chat");

  const [isNavOpen, setIsNavOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [showAnalytics, setShowAnalytics] = useState(false);

  const [threads, setThreads] = useState<Thread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);

  async function fetchThreads() {
    try {
      const list = await api.threads();
      setThreads(list);
    } catch (e: any) {
      console.error("Failed to fetch threads:", e);
    }
  }

  async function fetchDepartments() {
    try {
      const list = await api.getDepartments();
      setDepartments(list);
    } catch (e: any) {
      console.error("Failed to fetch departments:", e);
    }
  }

  function generateUUID() {
    if (typeof window !== "undefined" && window.crypto && window.crypto.randomUUID) {
      return window.crypto.randomUUID();
    }
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
      const r = (Math.random() * 16) | 0;
      const v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function startNewChat() {
    const newId = generateUUID();
    setMessages([]);
    setActiveThreadId(newId);
    setError("");
    setIsHistoryOpen(false);
  }

  async function selectThread(id: string) {
    try {
      const msgs = await api.history(id);
      setMessages(msgs);
      setActiveThreadId(id);
      setError("");
      setIsHistoryOpen(false);
    } catch (e: any) {
      setError(e.message);
    }
  }

  useEffect(() => {
    api.demoUsers().then(setDemo).catch(() => {});
  }, []);

  useEffect(() => {
    fetchThreads();
    fetchDepartments();
    setActiveThreadId(null);
  }, [me.id]);

  useEffect(() => {
    chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight });
  }, [messages]);

  async function switchTo(email: string) {
    if (!email || email === me.email) return;
    const res = await api.login(email, demo.password);
    setToken(res.token);
    await onSwitch();
  }

  async function ask(preset?: string) {
    const q = (preset ?? question).trim();
    if (!q || asking) return;
    setError("");
    setAsking(true);
    setMessages((m) => [...m, { role: "user", content: q }, { role: "assistant", content: "" }]);
    setQuestion("");
    try {
      const res = await api.queryStream(q, isPrivate, activeThreadId || undefined, searchScope);
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail || `Request failed (${res.status})`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() || "";
        for (const ev of events) {
          const line = ev.replace(/^data: /, "").trim();
          if (!line) continue;
          const data = JSON.parse(line);
          if (data.type === "token") {
            setMessages((m) => {
              const c = [...m];
              c[c.length - 1] = { ...c[c.length - 1], content: c[c.length - 1].content + data.text };
              return c;
            });
          } else if (data.type === "done") {
            setMessages((m) => {
              const c = [...m];
              c[c.length - 1] = { ...c[c.length - 1], sources: data.sources };
              return c;
            });
            setCredits(data.credits_remaining);
            if (data.thread_id) {
              setActiveThreadId(data.thread_id);
            }
          } else if (data.type === "error") {
            throw new Error(data.message);
          }
        }
      }
    } catch (e: any) {
      setError(e.message);
      setMessages((m) => {
        const c = [...m];
        c[c.length - 1] = { role: "assistant", content: `⚠️ ${e.message}` };
        return c;
      });
    } finally {
      setAsking(false);
      fetchThreads();
    }
  }

  const EXAMPLES = [
    "What is the refund policy?",
    "When are reimbursements paid?",
    "Why is the cohort kickoff being delayed?",
  ];

  return (
    <div className="app-layout">
      {(isNavOpen || isHistoryOpen) && (
        <div 
          className="drawer-overlay" 
          onClick={() => { 
            setIsNavOpen(false); 
            setIsHistoryOpen(false); 
          }} 
        />
      )}
      <div className={`sidebar ${isNavOpen ? "open" : ""}`}>
        <div className="sidebar-header">
          <div className="sidebar-brand">
            <span className="dot" /> Jua 🧠
          </div>
        </div>
        <div className="sidebar-workspace">
          <div style={{ fontWeight: 600 }}>{workspace}</div>
          {workspaceInfo && (
            <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 6, display: "flex", flexDirection: "column", gap: 4 }}>
              <span className={`badge tier-${workspaceInfo.tier}`} style={{ alignSelf: "flex-start", padding: "2px 6px", fontSize: 10 }}>
                {workspaceInfo.tier.toUpperCase()} PLAN
              </span>
              <div style={{ marginTop: 4 }}>
                Queries: <b>{workspaceInfo.monthly_query_limit - workspaceInfo.monthly_queries_used}</b> / {workspaceInfo.monthly_query_limit} left
              </div>
              <div>
                Seats: <b>{workspaceInfo.current_users_count}</b> / {workspaceInfo.max_users} used
              </div>
              {workspaceInfo.billing_cycle_end && (
                <div style={{ fontSize: 9, color: "var(--muted)", opacity: 0.8, marginTop: 2 }}>
                  Cycle ends: {new Date(workspaceInfo.billing_cycle_end).toLocaleDateString()}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="sidebar-nav">
          <button
            className={`nav-item ${activeView === "chat" ? "active" : ""}`}
            onClick={() => { setActiveView("chat"); setIsNavOpen(false); }}
          >
            💬 AI Assistant
          </button>
          
          <button
            className={`nav-item ${activeView === "docs" ? "active" : ""}`}
            onClick={() => { setActiveView("docs"); setIsNavOpen(false); }}
          >
            📂 Document Library
          </button>
          
          <button
            className={`nav-item ${activeView === "graph" ? "active" : ""}`}
            onClick={() => { setActiveView("graph"); setIsNavOpen(false); }}
          >
            🕸️ Knowledge Graph
          </button>
          
          <button
            className={`nav-item ${activeView === "billing" ? "active" : ""}`}
            onClick={() => { setActiveView("billing"); setIsNavOpen(false); }}
          >
            💳 Credits & Faucet
          </button>
          
          {(me.role === "admin" || me.role === "management") && (
            <button
              className={`nav-item ${activeView === "integrations" ? "active" : ""}`}
              onClick={() => { setActiveView("integrations"); setIsNavOpen(false); }}
            >
              🔌 Integrations Hub
            </button>
          )}

          {me.role === "admin" && (
            <button
              className={`nav-item ${activeView === "admin" ? "active" : ""}`}
              onClick={() => { setActiveView("admin"); setIsNavOpen(false); }}
            >
              🛡️ Workspace Admin
            </button>
          )}

          {me.role === "admin" && (
            <button
              className={`nav-item ${activeView === "byoc" ? "active" : ""}`}
              onClick={() => { setActiveView("byoc"); setIsNavOpen(false); }}
            >
              🏢 Private Cloud (BYOC)
            </button>
          )}


          {me.role === "super_admin" && (
            <button
              className={`nav-item ${activeView === "super-admin" ? "active" : ""}`}
              onClick={() => { setActiveView("super-admin"); setIsNavOpen(false); }}
            >
              ⚙️ System Admin
            </button>
          )}

          <button
            className={`nav-item ${activeView === "developer" ? "active" : ""}`}
            onClick={() => { setActiveView("developer"); setIsNavOpen(false); }}
          >
            🔑 Agent API Keys
          </button>
        </div>

        <div className="sidebar-footer">
          {demo.users.length > 0 && demo.users.some((u) => u.email === me.email) && (
            <div className="field" style={{ margin: 0 }}>
              <label style={{ fontSize: 11, marginBottom: 4, display: "block", color: "var(--muted)" }}>Switch Role (Demo)</label>
              <select
                value={me.email}
                onChange={(e) => switchTo(e.target.value)}
                style={{ width: "100%", padding: "6px 8px", fontSize: 12, height: "auto" }}
                title="Demo: switch role"
              >
                {demo.users.map((u) => (
                  <option key={u.email} value={u.email}>
                    {u.name} · {u.role}
                  </option>
                ))}
              </select>
            </div>
          )}
          
          <div className="user-badge">
            <span className="name">{me.name}</span>
            <span className="role">{me.role} · <b>{credits}</b> queries left</span>
          </div>
          
          <button className="secondary" onClick={onLogout} style={{ width: "100%", padding: "8px", fontSize: 13 }}>
            Log out
          </button>
        </div>
      </div>

      <div className="main-content">
        <div className="mobile-top-bar">
          <button className="mobile-menu-toggle" onClick={() => setIsNavOpen(!isNavOpen)} title="Toggle menu">
            ☰
          </button>
          <div className="mobile-brand">
            <span className="dot" /> Jua 🧠
          </div>
          {activeView === "chat" ? (
            <button className="mobile-history-toggle" onClick={() => setIsHistoryOpen(!isHistoryOpen)} title="Toggle history">
              💬 History
            </button>
          ) : (
            <div style={{ width: 40 }} />
          )}
        </div>

        {activeView === "chat" && (
          <div className="chat-view-container">
            {/* Left Pane: Threads Sidebar */}
            <div className={`threads-sidebar-drawer ${isHistoryOpen ? "open" : ""}`}>
              <button onClick={startNewChat} className="new-chat-btn">
                ➕ New Chat
              </button>
              <div className="threads-list">
                {threads.length === 0 ? (
                  <div className="no-threads">
                    No past chats
                  </div>
                ) : (
                  threads.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => selectThread(t.id)}
                      className={`thread-item-btn ${activeThreadId === t.id ? "active" : ""}`}
                      title={t.title}
                    >
                      <span className="thread-icon">💬</span>
                      <span className="thread-title">{t.title}</span>
                    </button>
                  ))
                )}
              </div>
            </div>

            {/* Right Pane: Conversation Area */}
            <div className="conversation-area">
              <h3>Ask Jua · {me.name} ({me.role})</h3>
              <div className="chat" ref={chatRef} style={{ flex: 1 }}>
                {messages.length === 0 && (
                  <div className="empty">
                    <div className="hint">
                      Ask anything about your organisation. Answers are grounded in your documents and
                      cited — and Jua says “I don’t know” rather than guessing.
                    </div>
                    <div className="examples">
                      {EXAMPLES.map((ex) => (
                        <button key={ex} className="example" onClick={() => ask(ex)}>
                          {ex}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {messages.map((m, i) => (
                  <div key={i} className={`msg ${m.role}`}>
                    {m.content || (asking && i === messages.length - 1 ? <Typing /> : "")}
                    {m.sources && m.sources.length > 0 && (
                      <>
                        {"\n\n"}
                        <div className="sources">
                          {m.sources.map((s) => (
                            <span className="chip" key={s.n} title={s.snippet}>
                              [{s.n}] <b>{s.source}</b>
                              {s.loc ? ` › ${s.loc}` : ""}
                            </span>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>
              
              <div style={{ marginTop: 20 }}>
                <div className="composer">
                  <textarea
                    rows={2}
                    placeholder="Ask a question…"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        ask();
                      }
                    }}
                  />
                  <button onClick={() => ask()} disabled={asking}>
                    {asking ? "…" : "Ask"}
                  </button>
                </div>
                <div className="composer-options" style={{ marginTop: 8, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12, fontSize: 13, color: "#666" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <input
                      type="checkbox"
                      id="private-chat-toggle"
                      checked={isPrivate}
                      onChange={(e) => setIsPrivate(e.target.checked)}
                      style={{ cursor: "pointer" }}
                    />
                    <label htmlFor="private-chat-toggle" style={{ cursor: "pointer", userSelect: "none" }}>
                      Keep this query private (do not share research with peers)
                    </label>
                  </div>
                  {me && (
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <span style={{ fontSize: 13, color: "#666" }}>Search scope:</span>
                      <select
                        value={searchScope}
                        onChange={(e) => setSearchScope(e.target.value)}
                        style={{
                          padding: "2px 6px",
                          fontSize: 12,
                          borderRadius: 4,
                          border: "1px solid var(--border)",
                          background: "var(--bg-card)",
                          color: "var(--text-main)",
                          outline: "none",
                          cursor: "pointer",
                        }}
                      >
                        <option value="workspace">🌐 Entire Workspace</option>
                        {(() => {
                          const myDeptName = departments.find(d => d.id === me.department_id)?.name;
                          return myDeptName ? (
                            <option value="department">📁 {myDeptName} Department</option>
                          ) : null;
                        })()}
                        <option value="private">🔒 My Private Space</option>
                      </select>
                    </div>
                  )}
                </div>
                {error && <div className="err">{error}</div>}
              </div>
            </div>
          </div>
        )}

        {activeView === "docs" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <UploadPanel departments={departments} me={me} onDone={() => setDocVersion((v) => v + 1)} />
            <DocumentsPanel
              me={me}
              version={docVersion}
              onEditDoc={(id) => setEditingDocId(id)}
              onCreateDoc={() => setEditingDocId("new")}
            />
          </div>
        )}

        {activeView === "graph" && (
          <div className="panel">
            <h3>Knowledge Graph</h3>
            <DocumentGraph />
          </div>
        )}

        {activeView === "billing" && (
          <div style={{ maxWidth: 650 }}>
            <TopUpPanel wallet={wallet} setWallet={setWallet} onCredited={setCredits} />
          </div>
        )}

        {activeView === "admin" && me.role === "admin" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Workspace Admin</h2>
              <button
                className="secondary"
                onClick={() => setShowAnalytics(true)}
                style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 14px", fontSize: 13, height: "auto" }}
              >
                📊 View Company Analytics
              </button>
            </div>
            <WorkspaceUsersPanel currentUserId={me.id} departments={departments} fetchDepartments={fetchDepartments} />
            {showAnalytics && (

              <WorkspaceAnalyticsDrawer
                workspaceId={me.workspace_id || 0}
                onClose={() => setShowAnalytics(false)}
                isSuperAdmin={false}
              />
            )}
          </div>
        )}


        {activeView === "integrations" && (me.role === "admin" || me.role === "management") && (
          <IntegrationsHubPanel me={me} />
        )}

        {activeView === "byoc" && me.role === "admin" && (
          <ByocDeploymentPanel me={me} />
        )}

        {activeView === "super-admin" && me.role === "super_admin" && (

          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <SystemAdminPanel />
          </div>
        )}

        {activeView === "developer" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <AgentApiKeysPanel me={me} />
          </div>
        )}
      </div>

      {editingDocId !== null && (
        <div className="modal-overlay" onClick={() => setEditingDocId(null)}>
          <div className="modal-content doc-editor-modal" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setEditingDocId(null)}>×</button>
            <DocumentEditor
              docId={editingDocId}
              departments={departments}
              me={me}
              onClose={() => setEditingDocId(null)}
              onSaved={() => setDocVersion((v) => v + 1)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function Typing() {
  return (
    <span className="typing">
      <span></span>
      <span></span>
      <span></span>
    </span>
  );
}

// ========================================================= UploadPanel ===
function UploadPanel({ departments, me, onDone }: { departments: { id: number; name: string }[]; me: Me; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [visibility, setVisibility] = useState("private");
  const [departmentId, setDepartmentId] = useState<number | "">(me.department_id || "");
  const [isPersonal, setIsPersonal] = useState(false);
  const [participants, setParticipants] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function upload() {
    if (!file) return;
    setBusy(true);
    setMsg("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("visibility", visibility);
      if (visibility === "department" && departmentId) {
        fd.append("department_id", String(departmentId));
      }
      fd.append("is_personal", String(isPersonal));
      fd.append("participants", participants);
      const fname = file.name;
      const res = await api.ingest(fd);
      const auto = res.is_personal && !isPersonal ? " · auto-flagged personal" : "";
      setMsg(`✓ "${fname}" added — ${res.chunks} chunks, ${res.visibility}${auto}. Now searchable below.`);
      setFile(null);
      onDone();
    } catch (e: any) {
      setMsg(`⚠️ ${e.message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel">
      <h3>Add knowledge</h3>
      <div className="field">
        <input
          type="file"
          accept=".pdf,.txt,.md,.docx"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </div>
      <div className="field">
        <label>Who can see this?</label>
        <select value={visibility} onChange={(e) => setVisibility(e.target.value)}>
          <option value="private">Private (just me)</option>
          <option value="management">Management</option>
          <option value="workspace">Whole workspace</option>
          <option value="department">Department specific</option>
        </select>
      </div>
      {visibility === "department" && (
        <div className="field">
          <label>Department</label>
          {me.role === "admin" || me.role === "management" ? (
            <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value ? Number(e.target.value) : "")}>
              <option value="">-- Select Department --</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          ) : (
            <div style={{
              padding: "8px 12px",
              borderRadius: 6,
              border: "1px solid var(--border)",
              background: "rgba(255, 255, 255, 0.05)",
              fontSize: 13,
              fontWeight: 600,
              color: "var(--text-main)"
            }}>
              📁 {departments.find((d) => d.id === me.department_id)?.name || "Unassigned"}
            </div>
          )}
        </div>
      )}
      <div className="field">
        <label className="row">
          <input type="checkbox" checked={isPersonal} onChange={(e) => setIsPersonal(e.target.checked)} />
          &nbsp; Personal conversation (mask content)
        </label>
      </div>
      {isPersonal && (
        <div className="field">
          <label>Participants (for “go talk to X”)</label>
          <input
            type="text"
            placeholder="Kyle, Felicity"
            value={participants}
            onChange={(e) => setParticipants(e.target.value)}
          />
        </div>
      )}
      <button onClick={upload} disabled={!file || busy}>
        {busy ? "Indexing…" : "Upload & index"}
      </button>
      <div className="hint">
        Anyone can add documents. Chat exports are auto-detected and masked. Admins can promote a doc
        to the whole workspace.
      </div>
      {msg && <div className={msg.startsWith("⚠️") ? "err" : "ok"}>{msg}</div>}
    </div>
  );
}

// ========================================================== TopUpPanel ===
function TopUpPanel({
  wallet,
  setWallet,
  onCredited,
}: {
  wallet: string;
  setWallet: (w: string) => void;
  onCredited: (credits: number) => void;
}) {
  const [tiers, setTiers] = useState<TierConfig[]>([]);
  const [selectedTier, setSelectedTier] = useState<TierConfig | null>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [usdcBalance, setUsdcBalance] = useState<number | null>(null);

  async function updateBalance(address: string) {
    if (!address) return;
    try {
      const bal = await getUsdcBalance(address);
      setUsdcBalance(bal);
    } catch (e) {
      console.error("Error fetching USDC balance:", e);
    }
  }

  useEffect(() => {
    api.getTiers().then((list) => {
      const paid = list.filter((t: any) => t.name !== "free");
      setTiers(paid);
      if (paid.length > 0) setSelectedTier(paid[0]);
    }).catch(console.error);
  }, []);

  useEffect(() => {
    if (wallet) {
      updateBalance(wallet);
    } else {
      setUsdcBalance(null);
    }
  }, [wallet]);

  async function connect() {
    try {
      const addr = await connectWallet();
      setWallet(addr);
      setMsg("");
      await updateBalance(addr);
    } catch (e: any) {
      const mockAddr = "0xMockSandboxCompanyWalletAddress";
      setWallet(mockAddr);
      setMsg("ℹ️ Web3 wallet not found. Entered Mock Sandbox Wallet mode.");
      await updateBalance(mockAddr);
    }
  }
  async function getTestUsdc() {
    setBusy("faucet");
    setMsg("");
    try {
      if (wallet.startsWith("0xMock")) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        setMsg("Simulated Fuji Block: Minted 1,000 mock USDC ✓");
        await updateBalance(wallet);
      } else {
        setMsg("Confirming faucet request... Please confirm the transaction in your wallet.");
        const hash = await faucet(wallet);
        setMsg(`Fuji Block confirmed! Minted 1,000 test USDC ✓ (Tx: ${hash.slice(0, 8)}...)`);
        await updateBalance(wallet);
      }
    } catch (e: any) {
      let errStr = e.message || String(e);
      if (errStr.includes("nonce too low")) {
        errStr = "Wallet Nonce Desynced: In MetaMask, go to Settings → Advanced → 'Clear activity tab data' (Reset Account) and retry.";
      } else if (errStr.includes("User rejected") || errStr.includes("User denied")) {
        errStr = "Transaction was rejected in wallet.";
      }
      setMsg(`⚠️ ${errStr}`);
    } finally {
      setBusy("");
    }
  }
  async function pay() {
    if (!selectedTier) return;
    setBusy("pay");
    setMsg("");
    const amount = selectedTier.monthly_price_usdc;
    try {
      let hash = "";
      if (wallet.startsWith("0xMock")) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        hash = `0xmock_pay_${amount}_${Date.now()}`;
      } else {
        setMsg(`Initiating payment of ${amount} USDC... Please confirm the transaction in your wallet.`);
        hash = await payUsdc(wallet, amount);
        setMsg("Fuji Block confirmed! Verifying on-chain payment in the backend...");
      }
      const res = await api.topup(hash);
      onCredited(res.credits_remaining);
      setMsg(`Subscription Activated: ${selectedTier.display_name} tier active! ✓`);
      await updateBalance(wallet);
    } catch (e: any) {
      let errStr = e.message || String(e);
      if (errStr.includes("nonce too low")) {
        errStr = "Wallet Nonce Desynced: In MetaMask, go to Settings → Advanced → 'Clear activity tab data' (Reset Account) and retry.";
      } else if (errStr.includes("User rejected") || errStr.includes("User denied")) {
        errStr = "Transaction was rejected in wallet.";
      }
      setMsg(`⚠️ ${errStr}`);
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="panel">
      <h3>Subscribe & Renew · Avalanche</h3>
      {!wallet ? (
        <button className="secondary" onClick={connect}>
          Connect wallet (Fuji)
        </button>
      ) : (
        <>
          <div className="hint" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>Wallet: {wallet.slice(0, 6)}…{wallet.slice(-4)}</span>
            {usdcBalance !== null && (
              <span className="tag" style={{ border: "1px solid var(--good)", color: "var(--good)" }}>
                {usdcBalance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDC
              </span>
            )}
          </div>
          
          <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 16, marginBottom: 16 }}>
            <label style={{ fontSize: 13, fontWeight: 500 }}>Select Plan Tier:</label>
            <div className="grid" style={{ gridTemplateColumns: "1fr 1fr 1fr", gap: 10, margin: 0 }}>
              {tiers.map((t) => {
                const isSelected = selectedTier?.id === t.id;
                return (
                  <div
                    key={t.id}
                    onClick={() => setSelectedTier(t)}
                    style={{
                      border: isSelected ? "2px solid var(--accent)" : "1px solid var(--border)",
                      borderRadius: 8,
                      padding: 12,
                      cursor: "pointer",
                      backgroundColor: isSelected ? "rgba(224, 242, 254, 0.1)" : "transparent",
                      textAlign: "center",
                      display: "flex",
                      flexDirection: "column",
                      gap: 4
                    }}
                  >
                    <span style={{ fontWeight: 600, fontSize: 13 }}>{t.display_name}</span>
                    <span style={{ color: "var(--accent)", fontWeight: "bold", fontSize: 15 }}>
                      {t.monthly_price_usdc} USDC
                    </span>
                    <span style={{ fontSize: 11, color: "var(--muted)" }}>
                      {t.monthly_query_limit} queries/mo
                    </span>
                    <span style={{ fontSize: 11, color: "var(--muted)" }}>
                      {t.max_users} user seats
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
          
          <div className="row">
            <button onClick={pay} disabled={busy !== "" || !selectedTier}>
              {busy === "pay" ? "Paying…" : `Pay ${selectedTier ? selectedTier.monthly_price_usdc : 0} USDC`}
            </button>
            <button className="secondary" onClick={getTestUsdc} disabled={busy !== ""}>
              {busy === "faucet" ? "…" : "Get test USDC"}
            </button>
          </div>
        </>
      )}
      <div className="hint" style={{ marginTop: 10 }}>
        Credits are reset at the beginning of each billing month. Paying USDC on-chain starts or extends
        your rolling billing period immediately.
      </div>
      {msg && <div className={msg.startsWith("⚠️") ? "err" : "ok"}>{msg}</div>}
    </div>
  );
}

// ====================================================== DocumentsPanel ===
function DocumentsPanel({ me, version, onEditDoc, onCreateDoc }: { me: Me; version: number; onEditDoc: (id: number) => void; onCreateDoc: () => void }) {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [stats, setStats] = useState<any>(null);
  const isAdmin = me.role === "admin";

  async function load() {
    setDocs(await api.documents());
    if (isAdmin) api.usage().then(setStats).catch(() => {});
  }
  useEffect(() => {
    load();
  }, [me.id, version]);

  async function promote(d: Doc) {
    await api.updateDoc(d.id, "workspace");
    load();
  }
  async function remove(d: Doc) {
    await api.deleteDoc(d.id);
    load();
  }

  return (
    <div className="panel">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
        <h3 style={{ margin: 0 }}>{isAdmin ? "Documents · governance" : "Documents"}</h3>
        <button className="secondary" style={{ padding: "4px 8px", fontSize: 12, height: "auto" }} onClick={onCreateDoc}>
          + Create Note
        </button>
      </div>
      {docs.length === 0 && <div className="hint">No documents you can see yet. Upload one above.</div>}
      {docs.map((d) => (
        <div className="doc" key={d.id}>
          <div>
            {d.source} <span className="tag">{d.visibility}</span>
            {d.is_personal && <span className="tag">personal</span>}
            {d.mine && <span className="tag">yours</span>}
            {isAdmin && !d.mine && <span className="tag">by {d.uploader}</span>}
          </div>
          <div className="row">
            {(d.mine || isAdmin) && (
              <button className="secondary" onClick={() => onEditDoc(d.id)}>
                Edit
              </button>
            )}
            {isAdmin && d.visibility !== "workspace" && (
              <button className="secondary" onClick={() => promote(d)}>
                Promote
              </button>
            )}
            {(d.mine || isAdmin) && (
              <button className="secondary" onClick={() => remove(d)}>
                Delete
              </button>
            )}
          </div>
        </div>
      ))}
      {!isAdmin && docs.length > 0 && (
        <div className="hint">
          You see workspace docs + your own private uploads. Admins can promote a doc to the
          whole workspace.
        </div>
      )}
      {stats && (
        <>
          <div className="divider" />
          <h3>Usage</h3>
          <div className="hint">
            {stats.total_queries} queries · {stats.credits_used} credits used
          </div>
          <div className="sources" style={{ marginTop: 8 }}>
            {Object.entries(stats.by_user as Record<string, number>).map(([who, n]) => (
              <span className="chip" key={who}>
                <b>{who}</b>: {String(n)}
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ===================================================== SystemAdminPanel ===
interface AdminWorkspace {
  id: number;
  name: string;
  allowed_domains: string;
  is_active: boolean;
  tier: string;
  credit_balance: number;
  monthly_query_limit: number;
  max_users: number;
  billing_cycle_start: string | null;
  billing_cycle_end: string | null;
  user_count: number;
  doc_count: number;
}

interface TierConfig {
  id: number;
  name: string;
  display_name: string;
  monthly_price_usdc: number;
  monthly_query_limit: number;
  max_users: number;
  created_at: string;
}

function SystemAdminPanel() {
  const [workspaces, setWorkspaces] = useState<AdminWorkspace[]>([]);
  const [globalTiers, setGlobalTiers] = useState<TierConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Create workspace form state
  const [newName, setNewName] = useState("");
  const [newDomains, setNewDomains] = useState("");
  const [newTier, setNewTier] = useState("starter");
  const [newQueryLimit, setNewQueryLimit] = useState<number | "">("");
  const [newMaxUsers, setNewMaxUsers] = useState<number | "">("");
  const [creating, setCreating] = useState(false);

  // Edit credits state (workspaceId -> credit_balance value)
  const [editCredits, setEditCredits] = useState<Record<number, number>>({});
  const [updatingCreditsId, setUpdatingCreditsId] = useState<number | null>(null);
  const [togglingActiveId, setTogglingActiveId] = useState<number | null>(null);

  // Analytics Drawer state
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<number | null>(null);

  // Edit workspace details modal state
  const [editingWorkspace, setEditingWorkspace] = useState<AdminWorkspace | null>(null);
  const [editName, setEditName] = useState("");
  const [editDomains, setEditDomains] = useState("");
  const [editTier, setEditTier] = useState("free");
  const [editQueryLimit, setEditQueryLimit] = useState(20);
  const [editMaxUsers, setEditMaxUsers] = useState(5);
  const [editCycleStart, setEditCycleStart] = useState("");
  const [editCycleEnd, setEditCycleEnd] = useState("");
  const [savingWorkspace, setSavingWorkspace] = useState(false);

  // Edit global tiers configuration state
  const [editingTier, setEditingTier] = useState<TierConfig | null>(null);
  const [editTierDisplayName, setEditTierDisplayName] = useState("");
  const [editTierPrice, setEditTierPrice] = useState(0);
  const [editTierQueryLimit, setEditTierQueryLimit] = useState(0);
  const [editTierMaxUsers, setEditTierMaxUsers] = useState(0);
  const [savingTier, setSavingTier] = useState(false);

  function openEditTier(t: TierConfig) {
    setEditingTier(t);
    setEditTierDisplayName(t.display_name);
    setEditTierPrice(t.monthly_price_usdc);
    setEditTierQueryLimit(t.monthly_query_limit);
    setEditTierMaxUsers(t.max_users);
    setError("");
    setSuccess("");
  }

  async function handleSaveTierEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingTier) return;
    setSavingTier(true);
    setError("");
    setSuccess("");
    try {
      await api.superAdmin.updateTier(editingTier.name, {
        display_name: editTierDisplayName.trim(),
        monthly_price_usdc: Number(editTierPrice),
        monthly_query_limit: Number(editTierQueryLimit),
        max_users: Number(editTierMaxUsers),
      });
      setSuccess(`Subscription tier "${editingTier.name}" updated successfully!`);
      setEditingTier(null);
      await load();
    } catch (e: any) {
      setError(`Failed to update tier: ${e.message}`);
    } finally {
      setSavingTier(false);
    }
  }

  async function handleSaveWorkspaceEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingWorkspace) return;
    if (!editName.trim()) {
      setError("Company Name cannot be empty.");
      return;
    }
    setSavingWorkspace(true);
    setError("");
    setSuccess("");
    try {
      await api.superAdmin.updateWorkspace(editingWorkspace.id, {
        name: editName.trim(),
        allowed_domains: editDomains.trim(),
        tier: editTier,
        monthly_query_limit: Number(editQueryLimit),
        max_users: Number(editMaxUsers),
        billing_cycle_start: editCycleStart ? new Date(editCycleStart).toISOString() : new Date().toISOString(),
        billing_cycle_end: editCycleEnd ? new Date(editCycleEnd).toISOString() : new Date().toISOString(),
      });
      setSuccess(`Workspace "${editName}" updated successfully!`);
      setEditingWorkspace(null);
      await load();
    } catch (e: any) {
      setError(`Failed to update workspace: ${e.message}`);
    } finally {
      setSavingWorkspace(false);
    }
  }

  function openEditWorkspace(w: AdminWorkspace) {
    setEditingWorkspace(w);
    setEditName(w.name);
    setEditDomains(w.allowed_domains);
    setEditTier(w.tier);
    setEditQueryLimit(w.monthly_query_limit);
    setEditMaxUsers(w.max_users);
    setEditCycleStart(w.billing_cycle_start ? w.billing_cycle_start.slice(0, 16) : "");
    setEditCycleEnd(w.billing_cycle_end ? w.billing_cycle_end.slice(0, 16) : "");
    setError("");
    setSuccess("");
  }

  async function load() {
    setLoading(true);
    setError("");
    try {
      const list = await api.superAdmin.getWorkspaces();
      setWorkspaces(list);
      
      const tiersList = await api.getTiers();
      setGlobalTiers(tiersList);

      // Initialize editCredits map with monthly query limits
      const creditsMap: Record<number, number> = {};
      list.forEach((w: AdminWorkspace) => {
        creditsMap[w.id] = w.monthly_query_limit;
      });
      setEditCredits(creditsMap);
    } catch (e: any) {
      setError(`Failed to load workspaces: ${e.message}`);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    setError("");
    setSuccess("");
    try {
      await api.superAdmin.createWorkspace({
        name: newName.trim(),
        allowed_domains: newDomains.trim(),
        credit_balance: 0,
        tier: newTier,
        monthly_query_limit: newQueryLimit !== "" ? Number(newQueryLimit) : undefined,
        max_users: newMaxUsers !== "" ? Number(newMaxUsers) : undefined,
      });
      setSuccess(`Workspace "${newName}" created successfully!`);
      setNewName("");
      setNewDomains("");
      setNewQueryLimit("");
      setNewMaxUsers("");
      await load();
    } catch (e: any) {
      setError(`Failed to create workspace: ${e.message}`);
    } finally {
      setCreating(false);
    }
  }

  async function handleUpdateCredits(workspaceId: number) {
    const amount = editCredits[workspaceId];
    if (amount === undefined || amount < 0) return;
    setUpdatingCreditsId(workspaceId);
    setError("");
    setSuccess("");
    try {
      await api.superAdmin.updateWorkspaceCredits(workspaceId, amount);
      setSuccess("Monthly query limit updated successfully!");
      await load();
    } catch (e: any) {
      setError(`Failed to update query limit: ${e.message}`);
    } finally {
      setUpdatingCreditsId(null);
    }
  }

  async function handleToggleActive(workspaceId: number) {
    setTogglingActiveId(workspaceId);
    setError("");
    setSuccess("");
    try {
      await api.superAdmin.toggleWorkspaceActive(workspaceId);
      setSuccess("Workspace status toggled successfully!");
      await load();
    } catch (e: any) {
      setError(`Failed to toggle workspace status: ${e.message}`);
    } finally {
      setTogglingActiveId(null);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      {/* Configure Subscription Tiers Card */}
      <div className="panel" style={{ overflowX: "auto" }}>
        <h3>Configure Subscription Tiers / Packages</h3>
        {globalTiers.length === 0 ? (
          <div className="hint">Loading tiers configuration...</div>
        ) : (
          <table className="admin-table" style={{ width: "100%", borderCollapse: "collapse", marginTop: 10 }}>
            <thead>
              <tr>
                <th>Tier Code</th>
                <th>Display Name</th>
                <th>Monthly Price (USDC)</th>
                <th>Query Limit / mo</th>
                <th>User Seats Limit</th>
                <th style={{ textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {globalTiers.map((t) => (
                <tr key={t.id}>
                  <td style={{ fontWeight: 600, fontFamily: "monospace" }}>{t.name}</td>
                  <td>{t.display_name}</td>
                  <td style={{ color: "var(--accent)", fontWeight: "bold" }}>{t.monthly_price_usdc} USDC</td>
                  <td>{t.monthly_query_limit} queries</td>
                  <td>{t.max_users} seats</td>
                  <td style={{ textAlign: "right" }}>
                    <button
                      className="secondary"
                      onClick={() => openEditTier(t)}
                      style={{ padding: "4px 10px", fontSize: 12, height: "auto" }}
                    >
                      Configure Plan ⚙️
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Create Workspace Form Card */}
      <div className="panel">
        <h3>Onboard New Company</h3>
        <form onSubmit={handleCreate} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 14, margin: 0 }}>
            <div className="field">
              <label style={{ display: "block", marginBottom: 6, fontSize: 13, fontWeight: 500 }}>Company/Workspace Name</label>
              <input
                type="text"
                placeholder="e.g. Tesla"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                required
                style={{ width: "100%" }}
              />
            </div>
            <div className="field">
              <label style={{ display: "block", marginBottom: 6, fontSize: 13, fontWeight: 500 }}>Allowed Domains (comma-separated)</label>
              <input
                type="text"
                placeholder="e.g. tesla.com, spacex.com"
                value={newDomains}
                onChange={(e) => setNewDomains(e.target.value)}
                style={{ width: "100%" }}
              />
            </div>
          </div>
          
          <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 14, margin: 0 }}>
            <div className="field">
              <label style={{ display: "block", marginBottom: 6, fontSize: 13, fontWeight: 500 }}>Service Tier</label>
              <select
                value={newTier}
                onChange={(e) => setNewTier(e.target.value)}
                style={{ width: "100%" }}
              >
                {globalTiers.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.display_name} ({t.monthly_price_usdc} USDC)
                  </option>
                ))}
              </select>
            </div>
            <div className="field" />
          </div>

          <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 14, margin: 0 }}>
            <div className="field">
              <label style={{ display: "block", marginBottom: 6, fontSize: 13, fontWeight: 500 }}>Custom Queries Limit (Optional)</label>
              <input
                type="number"
                min="0"
                placeholder="Leave blank for tier default"
                value={newQueryLimit}
                onChange={(e) => setNewQueryLimit(e.target.value ? Number(e.target.value) : "")}
                style={{ width: "100%" }}
              />
            </div>
            <div className="field">
              <label style={{ display: "block", marginBottom: 6, fontSize: 13, fontWeight: 500 }}>Custom Seat Count (Optional)</label>
              <input
                type="number"
                min="1"
                placeholder="Leave blank for tier default"
                value={newMaxUsers}
                onChange={(e) => setNewMaxUsers(e.target.value ? Number(e.target.value) : "")}
                style={{ width: "100%" }}
              />
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 6 }}>
            <button type="submit" disabled={creating}>
              {creating ? "Creating..." : "Onboard Company"}
            </button>
          </div>
        </form>
      </div>

      {/* Workspaces List Table Card */}
      <div className="panel" style={{ overflowX: "auto" }}>
        <h3>Registered Companies / Workspaces</h3>
        {loading && workspaces.length === 0 && <div className="hint">Loading workspaces...</div>}
        {!loading && workspaces.length === 0 && (
          <div className="hint">No workspaces registered.</div>
        )}
        {!loading && workspaces.length > 0 && (
          <table className="admin-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Name</th>
                <th>Allowed Domains</th>
                <th>Tier</th>
                <th>Status</th>
                <th>Users</th>
                <th>Docs</th>
                <th>Queries Limit</th>
                <th style={{ textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {workspaces.map((w) => {
                const active = w.is_active;
                return (
                  <tr key={w.id}>
                    <td>{w.id}</td>
                    <td style={{ fontWeight: 600 }}>{w.name}</td>
                    <td style={{ color: "var(--muted)", fontSize: 13 }}>{w.allowed_domains || "(none)"}</td>
                    <td>
                      <span className={`badge tier-${w.tier}`}>
                        {w.tier}
                      </span>
                    </td>
                    <td>
                      <span className={`badge ${active ? "active" : "suspended"}`}>
                        {active ? "Active" : "Suspended"}
                      </span>
                    </td>
                    <td>{w.user_count} / {w.max_users}</td>
                    <td>{w.doc_count}</td>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <input
                          type="number"
                          min="0"
                          value={editCredits[w.id] !== undefined ? editCredits[w.id] : w.monthly_query_limit}
                          onChange={(e) => {
                            const val = parseInt(e.target.value);
                            setEditCredits({ ...editCredits, [w.id]: isNaN(val) ? 0 : val });
                          }}
                        />
                        <button
                          className="secondary"
                          onClick={() => handleUpdateCredits(w.id)}
                          disabled={updatingCreditsId === w.id || editCredits[w.id] === w.monthly_query_limit}
                          style={{ padding: "4px 8px", fontSize: 12, height: "auto" }}
                        >
                          {updatingCreditsId === w.id ? "…" : "Save"}
                        </button>
                      </div>
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                        <button
                          className="secondary"
                          onClick={() => setSelectedWorkspaceId(w.id)}
                          style={{
                            padding: "6px 12px",
                            fontSize: 12,
                            height: "auto",
                          }}
                        >
                          Analytics 📊
                        </button>
                        <button
                          className="secondary"
                          onClick={() => openEditWorkspace(w)}
                          style={{
                            padding: "6px 12px",
                            fontSize: 12,
                            height: "auto",
                          }}
                        >
                          Edit ✏️
                        </button>
                        <button
                          className={active ? "secondary" : ""}
                          onClick={() => handleToggleActive(w.id)}
                          disabled={togglingActiveId === w.id}
                          style={{
                            padding: "6px 12px",
                            fontSize: 12,
                            height: "auto",
                            backgroundColor: active ? "rgba(232, 65, 66, 0.15)" : "rgba(52, 211, 153, 0.15)",
                            color: active ? "var(--accent)" : "var(--good)",
                            border: active ? "1px solid var(--accent)" : "1px solid var(--good)"
                          }}
                        >
                          {togglingActiveId === w.id ? "…" : (active ? "Suspend" : "Activate")}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {error && <div className="err" style={{ padding: "10px 14px", borderRadius: 8 }}>{error}</div>}
      {success && <div className="ok" style={{ padding: "10px 14px", borderRadius: 8 }}>{success}</div>}

      {selectedWorkspaceId !== null && (
        <WorkspaceAnalyticsDrawer
          workspaceId={selectedWorkspaceId}
          onClose={() => setSelectedWorkspaceId(null)}
        />
      )}

      {editingTier !== null && (
        <div className="modal-overlay" onClick={() => setEditingTier(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 400 }}>
            <button className="modal-close" onClick={() => setEditingTier(null)}>×</button>
            <form onSubmit={handleSaveTierEdit} style={{ display: "flex", flexDirection: "column", gap: 16, padding: "20px 10px 10px 10px" }}>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Configure Plan: {editingTier.name.toUpperCase()}</h3>
              
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <label style={{ fontSize: 13, fontWeight: 600 }}>Display Name</label>
                <input
                  type="text"
                  value={editTierDisplayName}
                  onChange={(e) => setEditTierDisplayName(e.target.value)}
                  required
                />
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <label style={{ fontSize: 13, fontWeight: 600 }}>Monthly Price (USDC)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={editTierPrice}
                  onChange={(e) => setEditTierPrice(Number(e.target.value) || 0)}
                  required
                />
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <label style={{ fontSize: 13, fontWeight: 600 }}>Monthly Query Limit</label>
                <input
                  type="number"
                  min="0"
                  value={editTierQueryLimit}
                  onChange={(e) => setEditTierQueryLimit(Number(e.target.value) || 0)}
                  required
                />
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <label style={{ fontSize: 13, fontWeight: 600 }}>Max User Seats</label>
                <input
                  type="number"
                  min="1"
                  value={editTierMaxUsers}
                  onChange={(e) => setEditTierMaxUsers(Number(e.target.value) || 1)}
                  required
                />
              </div>

              <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 8 }}>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setEditingTier(null)}
                  disabled={savingTier}
                >
                  Cancel
                </button>
                <button type="submit" disabled={savingTier}>
                  {savingTier ? "Saving…" : "Save Package"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editingWorkspace !== null && (
        <div className="modal-overlay" onClick={() => setEditingWorkspace(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
            <button className="modal-close" onClick={() => setEditingWorkspace(null)}>×</button>
            <form onSubmit={handleSaveWorkspaceEdit} style={{ display: "flex", flexDirection: "column", gap: 16, padding: "20px 10px 10px 10px" }}>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Edit Company Details</h3>
              
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <label style={{ fontSize: 13, fontWeight: 600, color: "var(--text)" }}>Company Name</label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="e.g. Acme Corp"
                  required
                />
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <label style={{ fontSize: 13, fontWeight: 600, color: "var(--text)" }}>Allowed Domains (comma-separated)</label>
                <input
                  type="text"
                  value={editDomains}
                  onChange={(e) => setEditDomains(e.target.value)}
                  placeholder="e.g. acme.com, acme.io"
                />
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <label style={{ fontSize: 13, fontWeight: 600, color: "var(--text)" }}>Billing Tier</label>
                <select value={editTier} onChange={(e) => setEditTier(e.target.value)}>
                  {globalTiers.map((t) => (
                    <option key={t.name} value={t.name}>
                      {t.display_name} ({t.name})
                    </option>
                  ))}
                  <option value="custom">Custom Configuration</option>
                </select>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <label style={{ fontSize: 13, fontWeight: 600, color: "var(--text)" }}>Monthly Query Limit</label>
                <input
                  type="number"
                  min="0"
                  value={editQueryLimit}
                  onChange={(e) => setEditQueryLimit(Number(e.target.value) || 0)}
                  required
                />
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <label style={{ fontSize: 13, fontWeight: 600, color: "var(--text)" }}>Max Seats Limit</label>
                <input
                  type="number"
                  min="1"
                  value={editMaxUsers}
                  onChange={(e) => setEditMaxUsers(Number(e.target.value) || 1)}
                  required
                />
              </div>

              <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 10, margin: 0 }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <label style={{ fontSize: 13, fontWeight: 600, color: "var(--text)" }}>Billing Period Start</label>
                  <input
                    type="datetime-local"
                    value={editCycleStart}
                    onChange={(e) => setEditCycleStart(e.target.value)}
                    required
                  />
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <label style={{ fontSize: 13, fontWeight: 600, color: "var(--text)" }}>Billing Period End</label>
                  <input
                    type="datetime-local"
                    value={editCycleEnd}
                    onChange={(e) => setEditCycleEnd(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 8 }}>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setEditingWorkspace(null)}
                  disabled={savingWorkspace}
                >
                  Cancel
                </button>
                <button type="submit" disabled={savingWorkspace}>
                  {savingWorkspace ? "Saving…" : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// ================================================= WorkspaceAnalyticsDrawer ===
interface AnalyticsData {
  workspace_id: number;
  workspace_name: string;
  total_queries: number;
  active_users_count: number;
  total_users_count: number;
  doc_count: number;
  total_deposits_usdc: number;
  queries_over_time: { date: string; count: number }[];
  top_queries: { id: number; question: string; user_name: string; created_at: string }[];
  top_documents: { source: string; count: number }[];
  user_stats: { id: number; name: string; email: string; role: string; queries: number }[];
  audit_logs: { type: string; detail: string; user_name: string; created_at: string }[];
}

function WorkspaceAnalyticsDrawer({ workspaceId, onClose, isSuperAdmin = true }: { workspaceId: number; onClose: () => void; isSuperAdmin?: boolean }) {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const res = isSuperAdmin
        ? await api.superAdmin.getWorkspaceAnalytics(workspaceId)
        : await api.getOwnWorkspaceAnalytics();
      setData(res);
    } catch (e: any) {
      setError(`Failed to fetch analytics: ${e.message}`);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [workspaceId]);

  function formatTime(isoStr: string) {
    try {
      const dt = new Date(isoStr);
      return dt.toLocaleDateString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    } catch (e) {
      return isoStr;
    }
  }

  function renderChart() {
    if (!data || !data.queries_over_time || data.queries_over_time.length === 0) return null;
    
    const chartData = data.queries_over_time;
    const width = 740;
    const height = 160;
    const paddingLeft = 35;
    const paddingRight = 15;
    const paddingTop = 15;
    const paddingBottom = 25;
    
    const chartWidth = width - paddingLeft - paddingRight;
    const chartHeight = height - paddingTop - paddingBottom;
    
    const counts = chartData.map(d => d.count);
    const maxCount = Math.max(...counts, 4);
    
    const yTicks = [0, Math.floor(maxCount / 2), maxCount];
    const totalPoints = chartData.length;
    const xLabelStep = Math.max(Math.floor(totalPoints / 5), 1);
    
    const points = chartData.map((d, idx) => {
      const x = paddingLeft + (idx / (totalPoints - 1)) * chartWidth;
      const y = paddingTop + chartHeight - (d.count / maxCount) * chartHeight;
      return { x, y, ...d };
    });
    
    const linePath = points.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
    const areaPath = points.length > 0
      ? `${linePath} L ${points[points.length - 1].x} ${paddingTop + chartHeight} L ${points[0].x} ${paddingTop + chartHeight} Z`
      : '';
      
    return (
      <svg className="chart-svg" viewBox={`0 0 ${width} ${height}`}>
        <defs>
          <linearGradient id="chartGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.3" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.0" />
          </linearGradient>
        </defs>
        
        {yTicks.map((val, idx) => {
          const y = paddingTop + chartHeight - (val / maxCount) * chartHeight;
          return (
            <g key={`y-grid-${idx}`}>
              <line className="chart-grid" x1={paddingLeft} y1={y} x2={width - paddingRight} y2={y} />
              <text className="chart-axis-text" x={paddingLeft - 8} y={y + 3} textAnchor="end">{val}</text>
            </g>
          );
        })}
        
        {chartData.map((d, idx) => {
          if (idx % xLabelStep === 0 || idx === totalPoints - 1) {
            const x = paddingLeft + (idx / (totalPoints - 1)) * chartWidth;
            const y = paddingTop + chartHeight + 16;
            const parts = d.date.split('-');
            const label = parts.length >= 3 ? `${parts[1]}/${parts[2]}` : d.date;
            return (
              <text key={`x-lbl-${idx}`} className="chart-axis-text" x={x} y={y} textAnchor="middle">{label}</text>
            );
          }
          return null;
        })}
        
        {areaPath && <path className="chart-area" d={areaPath} />}
        {linePath && <path className="chart-line" d={linePath} />}
        
        {points.map((p, idx) => {
          if (p.count > 0) {
            return (
              <circle
                key={`c-${idx}`}
                cx={p.x}
                cy={p.y}
                r="3.5"
                fill="var(--accent)"
                stroke="var(--text)"
                strokeWidth="1"
              >
                <title>{`${p.date}: ${p.count} searches`}</title>
              </circle>
            );
          }
          return null;
        })}
      </svg>
    );
  }

  return (
    <div className="analytics-drawer-overlay" onClick={onClose}>
      <div className="analytics-drawer" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <h2>📊 {data ? data.workspace_name : "Workspace"} Analytics</h2>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>

        {loading && <div className="hint" style={{ fontSize: 15, margin: "40px 0", textAlign: "center" }}>Collecting reports and indexing data metrics...</div>}
        {error && <div className="err" style={{ marginBottom: 20 }}>{error}</div>}

        {!loading && data && (
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <div className="analytics-cards">
              <div className="analytics-card">
                <span className="title">Searches Resolved</span>
                <span className="value">{data.total_queries}</span>
                <span className="subtext">credits spent</span>
              </div>
              <div className="analytics-card">
                <span className="title">Active Engagement</span>
                <span className="value">{data.active_users_count} / {data.total_users_count}</span>
                <span className="subtext">members queried</span>
              </div>
              <div className="analytics-card">
                <span className="title">Knowledge Docs</span>
                <span className="value">{data.doc_count}</span>
                <span className="subtext">files indexed</span>
              </div>
              <div className="analytics-card">
                <span className="title">Avalanche Funding</span>
                <span className="value">${data.total_deposits_usdc.toFixed(2)}</span>
                <span className="subtext">USDC Fuji value</span>
              </div>
            </div>

            <div className="chart-container">
              <div className="chart-header">
                <h4>Search Queries Over Time (Last 30 Days)</h4>
              </div>
              <div style={{ position: "relative" }}>
                {renderChart()}
              </div>
            </div>

            <div className="analytics-grid">
              <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
                <div className="analytics-section" style={{ flex: 1 }}>
                  <h4>Most Cited Documents</h4>
                  {data.top_documents.length === 0 ? (
                    <div className="hint" style={{ fontSize: 13, padding: "10px 0" }}>No citations recorded yet. Documents will rank here as they are retrieved in answers.</div>
                  ) : (
                    <table style={{ width: "100%", fontSize: 13, borderCollapse: "collapse" }}>
                      <thead>
                        <tr style={{ borderBottom: "1px solid var(--border)" }}>
                          <th style={{ textAlign: "left", padding: "6px 0", color: "var(--muted)", fontWeight: 500 }}>Filename</th>
                          <th style={{ textAlign: "right", padding: "6px 0", color: "var(--muted)", fontWeight: 500 }}>Hits</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.top_documents.map((doc, idx) => (
                          <tr key={`doc-${idx}`} style={{ borderBottom: idx === data.top_documents.length - 1 ? "none" : "1px solid rgba(255,255,255,0.05)" }}>
                            <td style={{ padding: "8px 0", fontWeight: 500 }}>{doc.source}</td>
                            <td style={{ padding: "8px 0", textAlign: "right", color: "var(--accent-2)", fontWeight: 600 }}>{doc.count}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>

                <div className="analytics-section" style={{ flex: 1 }}>
                  <h4>Recent Questions Asked</h4>
                  {data.top_queries.length === 0 ? (
                    <div className="hint" style={{ fontSize: 13, padding: "10px 0" }}>No questions asked yet.</div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 10, maxHeight: "250px", overflowY: "auto" }}>
                      {data.top_queries.map((q) => (
                        <div key={q.id} style={{ display: "flex", flexDirection: "column", gap: 3, borderBottom: "1px solid rgba(255,255,255,0.05)", paddingBottom: 8 }}>
                          <span style={{ fontSize: 13, fontWeight: 500, color: "var(--text)" }}>"{q.question}"</span>
                          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: "var(--muted)" }}>
                            <span>by {q.user_name}</span>
                            <span>{formatTime(q.created_at)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
                <div className="analytics-section" style={{ flex: 1 }}>
                  <h4>User Leaderboard</h4>
                  {data.user_stats.length === 0 ? (
                    <div className="hint" style={{ fontSize: 13, padding: "10px 0" }}>No registered users.</div>
                  ) : (
                    <table style={{ width: "100%", fontSize: 13, borderCollapse: "collapse" }}>
                      <thead>
                        <tr style={{ borderBottom: "1px solid var(--border)" }}>
                          <th style={{ textAlign: "left", padding: "6px 0", color: "var(--muted)", fontWeight: 500 }}>User</th>
                          <th style={{ textAlign: "left", padding: "6px 0", color: "var(--muted)", fontWeight: 500 }}>Role</th>
                          <th style={{ textAlign: "right", padding: "6px 0", color: "var(--muted)", fontWeight: 500 }}>Queries</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.user_stats.map((usr, idx) => (
                          <tr key={usr.id} style={{ borderBottom: idx === data.user_stats.length - 1 ? "none" : "1px solid rgba(255,255,255,0.05)" }}>
                            <td style={{ padding: "8px 0" }}>
                              <div style={{ fontWeight: 600 }}>{usr.name}</div>
                              <div style={{ fontSize: 11, color: "var(--muted)" }}>{usr.email}</div>
                            </td>
                            <td style={{ padding: "8px 0", textTransform: "capitalize", fontSize: 12 }}>{usr.role}</td>
                            <td style={{ padding: "8px 0", textAlign: "right", fontWeight: 700, color: "var(--text)" }}>{usr.queries}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>

                <div className="analytics-section" style={{ flex: 1 }}>
                  <h4>System Audit Trail</h4>
                  {data.audit_logs.length === 0 ? (
                    <div className="hint" style={{ fontSize: 13, padding: "10px 0" }}>No system activity recorded yet.</div>
                  ) : (
                    <div className="audit-feed">
                      {data.audit_logs.map((log, idx) => {
                        let badgeClass = "query";
                        let label = "Query";
                        if (log.type === "document_upload") {
                          badgeClass = "upload";
                          label = "Upload";
                        } else if (log.type === "deposit") {
                          badgeClass = "deposit";
                          label = "Deposit";
                        }
                        
                        return (
                          <div className="audit-item" key={`audit-${idx}`}>
                            <div className="audit-meta">
                              <span className={`audit-badge ${badgeClass}`}>{label}</span>
                              <span>{formatTime(log.created_at)}</span>
                            </div>
                            <div className="audit-detail">
                              {log.detail}
                            </div>
                            <div style={{ fontSize: 10, color: "var(--muted)", textAlign: "right", marginTop: 2 }}>
                              by {log.user_name}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}


// ======================================================= ApprovalsPanel ===
// =================================================== WorkspaceUsersPanel ===
interface WorkspaceUser {
  id: number;
  workspace_id: number;
  name: string;
  email: string;
  role: string;
  status: string;
  wallet_address: string;
  created_at: string | null;
  department_id?: number | null;
}

function WorkspaceUsersPanel({
  currentUserId,
  departments,
  fetchDepartments,
}: {
  currentUserId: number;
  departments: { id: number; name: string }[];
  fetchDepartments: () => Promise<void>;
}) {
  const [users, setUsers] = useState<WorkspaceUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Edit user state
  const [editingUser, setEditingUser] = useState<WorkspaceUser | null>(null);
  const [editUserName, setEditUserName] = useState("");
  const [editUserRole, setEditUserRole] = useState("");
  const [editUserStatus, setEditUserStatus] = useState("");
  const [editUserDeptId, setEditUserDeptId] = useState<number | "">("");
  const [savingUser, setSavingUser] = useState(false);

  // Department creation state
  const [newDeptName, setNewDeptName] = useState("");
  const [creatingDept, setCreatingDept] = useState(false);

  // Approval actions state
  const [busyActionId, setBusyActionId] = useState<number | null>(null);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const list = await api.getWorkspaceUsers();
      setUsers(list);
    } catch (e: any) {
      setError(`Failed to load colleagues: ${e.message}`);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleApprove(userId: number) {
    setBusyActionId(userId);
    setError("");
    setSuccess("");
    try {
      await api.approveUser(userId);
      setSuccess("Colleague approved successfully ✓");
      await load();
    } catch (e: any) {
      setError(`Failed to approve colleague: ${e.message}`);
    } finally {
      setBusyActionId(null);
    }
  }

  async function handleReject(userId: number) {
    setBusyActionId(userId);
    setError("");
    setSuccess("");
    try {
      await api.rejectUser(userId);
      setSuccess("Colleague request rejected ✓");
      await load();
    } catch (e: any) {
      setError(`Failed to reject colleague: ${e.message}`);
    } finally {
      setBusyActionId(null);
    }
  }

  async function handleSaveUserEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingUser) return;
    if (!editUserName.trim()) {
      setError("Name cannot be empty.");
      return;
    }
    
    // Prevent lockout check in UI
    if (editingUser.id === currentUserId) {
      if (editUserStatus !== "active") {
        setError("Cannot suspend your own account.");
        return;
      }
      if (editUserRole !== "admin") {
        setError("Cannot demote your own administrative role.");
        return;
      }
    }

    setSavingUser(true);
    setError("");
    setSuccess("");
    try {
      await api.updateWorkspaceUser(editingUser.id, {
        name: editUserName.trim(),
        role: editUserRole,
        status: editUserStatus,
        department_id: editUserDeptId ? Number(editUserDeptId) : null,
      });
      setSuccess(`Updated details for "${editUserName}" successfully!`);
      setEditingUser(null);
      await load();
    } catch (e: any) {
      setError(`Failed to update colleague details: ${e.message}`);
    } finally {
      setSavingUser(false);
    }
  }

  function openEditUser(u: WorkspaceUser) {
    setEditingUser(u);
    setEditUserName(u.name);
    setEditUserRole(u.role);
    setEditUserStatus(u.status);
    setEditUserDeptId(u.department_id || "");
    setError("");
    setSuccess("");
  }

  async function toggleSuspendUser(u: WorkspaceUser) {
    if (u.id === currentUserId) {
      setError("Cannot suspend your own account.");
      return;
    }
    const newStatus = u.status === "suspended" ? "active" : "suspended";
    setLoading(true);
    setError("");
    setSuccess("");
    try {
      await api.updateWorkspaceUser(u.id, {
        name: u.name,
        role: u.role,
        status: newStatus,
        department_id: u.department_id,
      });
      setSuccess(`Account for "${u.name}" has been ${newStatus === "suspended" ? "suspended" : "activated"}!`);
      await load();
    } catch (e: any) {
      setError(`Failed to update user status: ${e.message}`);
    } finally {
      setLoading(false);
    }
  }

  async function handleCreateDept() {
    if (!newDeptName.trim()) return;
    setCreatingDept(true);
    setError("");
    setSuccess("");
    try {
      await api.createDepartment(newDeptName.trim());
      setSuccess(`Department "${newDeptName.trim()}" created successfully ✓`);
      setNewDeptName("");
      await fetchDepartments();
    } catch (e: any) {
      setError(`Failed to create department: ${e.message}`);
    } finally {
      setCreatingDept(false);
    }
  }

  const pendingUsers = users.filter(u => u.status === "pending_approval");
  const activeOrSuspendedUsers = users.filter(u => u.status !== "pending_approval");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {/* 1. Pending Approvals */}
      <div className="panel">
        <h3>Colleague Approvals</h3>
        {pendingUsers.length === 0 && (
          <div className="hint" style={{ padding: "4px 0" }}>No pending approvals. Your workspace is fully in sync!</div>
        )}
        {pendingUsers.map((p) => (
          <div className="doc" key={p.id} style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "stretch", padding: "10px 0" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
              <span style={{ fontWeight: 600 }}>{p.name}</span>
              <span style={{ fontSize: 11, color: "var(--muted)" }}>{p.email}</span>
            </div>
            <div className="row" style={{ justifyContent: "flex-end", marginTop: 4 }}>
              <button
                className="secondary"
                onClick={() => handleReject(p.id)}
                disabled={busyActionId !== null}
                style={{ padding: "4px 10px", fontSize: 12, height: "auto" }}
              >
                Reject
              </button>
              <button
                onClick={() => handleApprove(p.id)}
                disabled={busyActionId !== null}
                style={{ padding: "4px 12px", fontSize: 12, height: "auto" }}
              >
                {busyActionId === p.id ? "…" : "Approve"}
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* 2. Workspace Members Table */}
      <div className="panel" style={{ overflowX: "auto" }}>
        <h3>Workspace Members</h3>
        {loading && users.length === 0 ? (
          <div className="hint" style={{ padding: "10px 0" }}>Retrieving registered members...</div>
        ) : (
          <table className="super-admin-table" style={{ width: "100%", borderCollapse: "collapse", marginTop: 10 }}>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Department</th>
                <th>Role</th>
                <th>Status</th>
                <th style={{ textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {activeOrSuspendedUsers.map((u) => {
                const isSelf = u.id === currentUserId;
                const isSuspended = u.status === "suspended";
                const userDept = departments.find(d => d.id === u.department_id)?.name || "None";
                return (
                  <tr key={u.id}>
                    <td style={{ fontWeight: 600 }}>{u.name} {isSelf && <span style={{ color: "var(--muted)", fontWeight: "normal", fontSize: 11 }}>(you)</span>}</td>
                    <td style={{ fontSize: 13, color: "var(--muted)" }}>{u.email}</td>
                    <td style={{ fontSize: 13, fontWeight: u.department_id ? 600 : "normal" }}>📁 {userDept}</td>
                    <td>
                      <span className={`badge tier-${u.role === "admin" ? "org" : u.role === "management" ? "pro" : "free"}`}>
                        {u.role}
                      </span>
                    </td>
                    <td>
                      <span className={`badge ${isSuspended ? "suspended" : "active"}`}>
                        {isSuspended ? "Suspended" : "Active"}
                      </span>
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                        <button
                          className="secondary"
                          onClick={() => openEditUser(u)}
                          style={{
                            padding: "6px 12px",
                            fontSize: 12,
                            height: "auto",
                          }}
                        >
                          Edit ✏️
                        </button>
                        <button
                          className={isSuspended ? "" : "secondary"}
                          onClick={() => toggleSuspendUser(u)}
                          disabled={isSelf}
                          style={{
                            padding: "6px 12px",
                            fontSize: 12,
                            height: "auto",
                            backgroundColor: isSuspended ? "rgba(52, 211, 153, 0.15)" : "rgba(232, 65, 66, 0.15)",
                            color: isSuspended ? "var(--good)" : "var(--accent)",
                            border: isSuspended ? "1px solid var(--good)" : "1px solid var(--accent)",
                            opacity: isSelf ? 0.5 : 1
                          }}
                          title={isSelf ? "You cannot suspend your own account." : ""}
                        >
                          {isSuspended ? "Activate" : "Suspend"}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* 3. Department Management */}
      <div className="panel">
        <h3>Department Management</h3>
        <div style={{ display: "flex", gap: 10, marginBottom: 15 }}>
          <input
            type="text"
            placeholder="e.g. Sales, Legal, Operations"
            value={newDeptName}
            onChange={(e) => setNewDeptName(e.target.value)}
            style={{ flex: 1 }}
            disabled={creatingDept}
          />
          <button
            onClick={handleCreateDept}
            disabled={!newDeptName.trim() || creatingDept}
            style={{ height: "auto" }}
          >
            {creatingDept ? "Creating…" : "Create Department"}
          </button>
        </div>
        <div>
          <span style={{ fontSize: 13, fontWeight: 600, color: "var(--text)" }}>Workspace Departments:</span>
          {departments.length === 0 ? (
            <div className="hint" style={{ marginTop: 6 }}>No departments defined yet.</div>
          ) : (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
              {departments.map((d) => (
                <span key={d.id} className="badge tier-free" style={{ padding: "4px 10px", fontSize: 12 }}>
                  📁 {d.name}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {error && <div className="err" style={{ padding: "10px 14px", borderRadius: 8 }}>{error}</div>}
      {success && <div className="ok" style={{ padding: "10px 14px", borderRadius: 8 }}>{success}</div>}

      {/* User Editing Modal */}
      {editingUser !== null && (
        <div className="modal-overlay" onClick={() => setEditingUser(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
            <button className="modal-close" onClick={() => setEditingUser(null)}>×</button>
            <form onSubmit={handleSaveUserEdit} style={{ display: "flex", flexDirection: "column", gap: 16, padding: "20px 10px 10px 10px" }}>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Edit Member Details</h3>

              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <label style={{ fontSize: 13, fontWeight: 600, color: "var(--text)" }}>Name</label>
                <input
                  type="text"
                  value={editUserName}
                  onChange={(e) => setEditUserName(e.target.value)}
                  placeholder="Colleague's name"
                  required
                />
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <label style={{ fontSize: 13, fontWeight: 600, color: "var(--text)" }}>Workspace Role</label>
                <select
                  value={editUserRole}
                  onChange={(e) => setEditUserRole(e.target.value)}
                  disabled={editingUser.id === currentUserId}
                >
                  <option value="member">Member (read only/personal upload)</option>
                  <option value="management">Management (leads/managers)</option>
                  <option value="admin">Workspace Admin (full settings/approvals)</option>
                </select>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <label style={{ fontSize: 13, fontWeight: 600, color: "var(--text)" }}>Department</label>
                <select
                  value={editUserDeptId}
                  onChange={(e) => setEditUserDeptId(e.target.value ? Number(e.target.value) : "")}
                >
                  <option value="">No Department</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <label style={{ fontSize: 13, fontWeight: 600, color: "var(--text)" }}>Account Status</label>
                <select
                  value={editUserStatus}
                  onChange={(e) => setEditUserStatus(e.target.value)}
                  disabled={editingUser.id === currentUserId}
                >
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                </select>
              </div>

              <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 8 }}>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setEditingUser(null)}
                  disabled={savingUser}
                >
                  Cancel
                </button>
                <button type="submit" disabled={savingUser}>
                  {savingUser ? "Saving…" : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}


// ======================================================== DocumentGraph ===
type GraphNode = {
  id: number;
  label: string;
  visibility: string;
  x: number;
  y: number;
  vx?: number;
  vy?: number;
  department_id?: number | null;
  department_name?: string | null;
};
type GraphLink = { source: number; target: number; relation_type?: string; weight?: number; provenance?: string | null };

function DocumentGraph() {
  const [nodes, setNodes] = useState<GraphNode[]>([]);
  const [links, setLinks] = useState<GraphLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [hoveredId, setHoveredId] = useState<number | null>(null);

  useEffect(() => {
    api.graph()
      .then((data) => {
        const width = 500;
        const height = 400;
        const initialNodes = data.nodes.map((n: any) => ({
          ...n,
          x: width / 2 + (Math.random() - 0.5) * 100,
          y: height / 2 + (Math.random() - 0.5) * 100,
        }));
        setNodes(initialNodes);
        setLinks(data.links);
        setLoading(false);
      })
      .catch((err) => console.error(err));
  }, []);

  useEffect(() => {
    if (nodes.length === 0) return;
    const width = 500;
    const height = 400;
    const interval = setInterval(() => {
      setNodes((prevNodes) => {
        const nextNodes = prevNodes.map((n) => ({ ...n, vx: 0, vy: 0 }));

        // Repulsion: Strong linear repulsion to prevent overlap
        const minDist = 85;
        for (let i = 0; i < nextNodes.length; i++) {
          for (let j = i + 1; j < nextNodes.length; j++) {
            const n1 = nextNodes[i];
            const n2 = nextNodes[j];
            const dx = n2.x - n1.x;
            const dy = n2.y - n1.y;
            const dist = Math.sqrt(dx * dx + dy * dy) || 1;
            if (dist < minDist) {
              const force = (minDist - dist) * 0.25; // Linear spring push
              const fx = (dx / dist) * force;
              const fy = (dy / dist) * force;
              n1.vx -= fx;
              n1.vy -= fy;
              n2.vx += fx;
              n2.vy += fy;
            }
          }
        }

        // Attraction along links: Keep connected documents close, but not squished
        links.forEach((link) => {
          const sourceNode = nextNodes.find((n) => n.id === link.source);
          const targetNode = nextNodes.find((n) => n.id === link.target);
          if (sourceNode && targetNode) {
            const dx = targetNode.x - sourceNode.x;
            const dy = targetNode.y - sourceNode.y;
            const dist = Math.sqrt(dx * dx + dy * dy) || 1;
            const targetDist = 110; // Spaced out links
            const k = 0.035;
            const force = (dist - targetDist) * k;
            const fx = (dx / dist) * force;
            const fy = (dy / dist) * force;
            sourceNode.vx += fx;
            sourceNode.vy += fy;
            targetNode.vx -= fx;
            targetNode.vy -= fy;
          }
        });

        // Clustered gravity: Pull nodes toward their respective visibility/department quadrants
        const uniqueDeptIds = Array.from(
          new Set(
            nextNodes
              .map((n) => n.department_id)
              .filter((id): id is number => id !== null && id !== undefined)
          )
        );

        nextNodes.forEach((n) => {
          let targetX = width / 2;
          let targetY = height / 2;

          if (n.visibility === "private") {
            // Cluster private notes in the top-left quadrant
            targetX = width * 0.22;
            targetY = height * 0.22;
          } else if (n.visibility === "management") {
            // Cluster management notes in the top-right quadrant
            targetX = width * 0.78;
            targetY = height * 0.22;
          } else if (n.visibility === "department" && n.department_id !== null && n.department_id !== undefined) {
            // Distribute departments in a circle around the center-top area
            const deptIdx = uniqueDeptIds.indexOf(n.department_id);
            const numDepts = uniqueDeptIds.length || 1;
            const angle = (deptIdx / numDepts) * 2 * Math.PI;
            targetX = width / 2 + Math.cos(angle) * 125;
            targetY = height / 2 + Math.sin(angle) * 125 + 30;
          } else {
            // General workspace notes stay in the center-bottom area
            targetX = width / 2;
            targetY = height * 0.7;
          }

          const dx = targetX - n.x;
          const dy = targetY - n.y;
          n.vx += dx * 0.015; // Gentle pull so repulsion has room to spread titles out
          n.vy += dy * 0.015;
        });

        // Apply velocities with boundaries
        return nextNodes.map((n) => {
          const newX = Math.max(25, Math.min(width - 25, n.x + (n.vx || 0)));
          const newY = Math.max(25, Math.min(height - 25, n.y + (n.vy || 0)));
          return { ...n, x: newX, y: newY };
        });
      });
    }, 30);

    return () => clearInterval(interval);
  }, [nodes.length, links]);

  if (loading) return <div className="hint" style={{ padding: 20 }}>Loading knowledge graph...</div>;
  if (nodes.length === 0) return <div className="hint" style={{ padding: 20 }}>No documents references found to map.</div>;

  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 12, background: "var(--bg-card)", position: "relative" }}>
      <svg width="100%" height="400" style={{ overflow: "visible" }}>
        {links.map((l, idx) => {
          const source = nodes.find((n) => n.id === l.source);
          const target = nodes.find((n) => n.id === l.target);
          if (!source || !target) return null;
          const isHighlighted = hoveredId !== null && (source.id === hoveredId || target.id === hoveredId);
          
          let strokeColor = "#10B981"; // WIKI_LINK (Emerald)
          let dashArray = "none";
          if (l.relation_type === "ENTITY_COREF") {
            strokeColor = "#F5A623"; // ENTITY_COREF (Amber)
            dashArray = "4, 4";
          } else if (l.relation_type === "SIMILAR_TO") {
            strokeColor = "#06B6D4"; // SIMILAR_TO (Cyan)
            dashArray = "2, 2";
          }

          return (
            <g key={idx}>
              <line
                x1={source.x}
                y1={source.y}
                x2={target.x}
                y2={target.y}
                stroke={strokeColor}
                strokeDasharray={dashArray}
                strokeWidth={isHighlighted ? "3" : "1.5"}
                strokeOpacity={hoveredId !== null ? (isHighlighted ? "0.9" : "0.05") : "0.5"}
                style={{ transition: "stroke-width 0.15s ease, stroke-opacity 0.15s ease" }}
              />
              <title>{l.provenance || `${l.relation_type || 'Link'} (weight ${l.weight || 1.0})`}</title>
            </g>
          );
        })}

        {nodes.map((n) => {
          const isHovered = hoveredId === n.id;
          const isConnectedNeighbor = hoveredId !== null && links.some(
            (l) => (l.source === hoveredId && l.target === n.id) || (l.target === hoveredId && l.source === n.id)
          );
          const isFaded = hoveredId !== null && !isHovered && !isConnectedNeighbor;

          return (
            <g
              key={n.id}
              transform={`translate(${n.x}, ${n.y})`}
              onMouseEnter={() => setHoveredId(n.id)}
              onMouseLeave={() => setHoveredId(null)}
              style={{ transition: "transform 0.15s ease" }}
            >
              <title>
                {n.label} ({n.visibility} doc)
                {n.department_name ? `\nDepartment: ${n.department_name}` : ""}
              </title>
              <circle
                r={isHovered ? 13 : 10}
                fill={
                  n.visibility === "private"
                    ? "#F5A623"
                    : n.visibility === "management"
                    ? "#D0021B"
                    : n.visibility === "department"
                    ? "#10B981"
                    : "#4A90E2"
                }
                stroke="#fff"
                strokeWidth="2.5"
                opacity={isFaded ? 0.25 : 1}
                style={{
                  cursor: "pointer",
                  transition: "r 0.15s ease, opacity 0.15s ease",
                }}
              />
              <text
                y={isHovered ? "-18" : "-14"}
                textAnchor="middle"
                fill="var(--text)"
                fontSize={isHovered ? "12px" : "10px"}
                fontWeight="600"
                opacity={isFaded ? 0.15 : 0.85}
                style={{
                  pointerEvents: "none",
                  paintOrder: "stroke",
                  stroke: "var(--bg)",
                  strokeWidth: 3,
                  transition: "font-size 0.15s ease, opacity 0.15s ease, y 0.15s ease",
                }}
              >
                {n.label}
              </text>
            </g>
          );
        })}
      </svg>
      <div style={{ display: "flex", gap: 12, justifyContent: "center", fontSize: 11, marginTop: 12, flexWrap: "wrap" }}>
        <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: "50%", background: "#4A90E2" }} /> Workspace
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: "50%", background: "#10B981" }} /> Department
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: "50%", background: "#D0021B" }} /> Management
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: "50%", background: "#F5A623" }} /> Private
        </span>
        <span style={{ borderLeft: "1px solid var(--border)", paddingLeft: 8, marginLeft: 4 }} />
        <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <span style={{ display: "inline-block", width: 14, height: 2, background: "#10B981" }} /> Wiki Link
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <span style={{ display: "inline-block", width: 14, height: 2, background: "#F5A623", borderTop: "1px dashed #F5A623" }} /> Shared Entity
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <span style={{ display: "inline-block", width: 14, height: 2, background: "#06B6D4", borderTop: "1px dotted #06B6D4" }} /> Semantic Similar
        </span>
      </div>
    </div>
  );
}


// ======================================================= DocumentEditor ===
function DocumentEditor({
  docId,
  departments,
  me,
  onClose,
  onSaved,
}: {
  docId: number | "new";
  departments: { id: number; name: string }[];
  me: Me;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [source, setSource] = useState("");
  const [content, setContent] = useState("");
  const [visibility, setVisibility] = useState("private");
  const [departmentId, setDepartmentId] = useState<number | "">(me.department_id || "");
  const [isPersonal, setIsPersonal] = useState(false);
  const [participants, setParticipants] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (docId !== "new") {
      setBusy(true);
      api.getDocument(docId)
        .then((doc) => {
          setSource(doc.source);
          setContent(doc.content);
          setVisibility(doc.visibility);
          setDepartmentId(doc.department_id || "");
          setIsPersonal(doc.is_personal);
          setParticipants(doc.participants || "");
        })
        .catch((e) => setErr(e.message))
        .finally(() => setBusy(false));
    }
  }, [docId]);

  async function save() {
    setErr("");
    setBusy(true);
    try {
      const payload = {
        content,
        visibility,
        is_personal: isPersonal,
        participants,
        department_id: visibility === "department" && departmentId ? Number(departmentId) : null,
      };
      if (docId === "new") {
        if (!source.trim()) throw new Error("Please enter a filename.");
        await api.createDoc({ source, ...payload });
      } else {
        await api.updateDocText(docId, payload);
      }
      onSaved();
      onClose();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel" style={{ width: "100%", margin: 0, border: "none" }}>
      <h3>{docId === "new" ? "Create Markdown Document" : `Edit: ${source}`}</h3>
      {docId === "new" && (
        <div className="field" style={{ marginBottom: 12 }}>
          <label>Filename (e.g. travel_policy.md)</label>
          <input
              type="text"
              placeholder="travel_policy.md"
              value={source}
              onChange={(e) => setSource(e.target.value)}
          />
        </div>
      )}
      <div className="editor-grid">
        <div className="field">
          <label>Content (Markdown)</label>
          <textarea
            rows={12}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            style={{ fontFamily: "monospace", width: "100%", padding: 8 }}
            placeholder="# Title\n\nWrite your note content here..."
          />
        </div>
        <div className="field">
          <label>Preview</label>
          <div
            style={{
              border: "1px solid var(--border)",
              borderRadius: 4,
              padding: 10,
              height: 200,
              overflowY: "auto",
              background: "var(--bg-card)",
              whiteSpace: "pre-wrap",
            }}
          >
            {content || <span className="hint">No content preview.</span>}
          </div>
        </div>
      </div>

      <div className="field" style={{ marginBottom: 12 }}>
        <label>Who can see this?</label>
        <select value={visibility} onChange={(e) => setVisibility(e.target.value)}>
          <option value="private">Private (just me)</option>
          <option value="management">Management</option>
          <option value="workspace">Whole workspace</option>
          <option value="department">Department specific</option>
        </select>
      </div>

      {visibility === "department" && (
        <div className="field" style={{ marginBottom: 12 }}>
          <label>Department</label>
          {me.role === "admin" || me.role === "management" ? (
            <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value ? Number(e.target.value) : "")}>
              <option value="">-- Select Department --</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          ) : (
            <div style={{
              padding: "8px 12px",
              borderRadius: 6,
              border: "1px solid var(--border)",
              background: "rgba(255, 255, 255, 0.05)",
              fontSize: 13,
              fontWeight: 600,
              color: "var(--text-main)"
            }}>
              📁 {departments.find((d) => d.id === departmentId)?.name || "Unassigned"}
            </div>
          )}
        </div>
      )}

      <div className="field" style={{ marginBottom: 12 }}>
        <label className="row">
          <input type="checkbox" checked={isPersonal} onChange={(e) => setIsPersonal(e.target.checked)} />
          &nbsp; Personal conversation (mask content)
        </label>
      </div>
      {isPersonal && (
        <div className="field" style={{ marginBottom: 12 }}>
          <label>Participants</label>
          <input
            type="text"
            placeholder="Kyle, Felicity"
            value={participants}
            onChange={(e) => setParticipants(e.target.value)}
          />
        </div>
      )}

      {err && <div className="err" style={{ marginBottom: 10 }}>{err}</div>}

      <div className="row" style={{ marginTop: 16 }}>
        <button onClick={save} disabled={busy}>
          {busy ? "Saving…" : "Save Note"}
        </button>
        <button className="secondary" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}

// ====================================================== AgentApiKeysPanel ===
function AgentApiKeysPanel({ me }: { me: Me }) {
  const [keys, setKeys] = useState<AgentApiKeyResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newKeyName, setNewKeyName] = useState("");
  const [scopes, setScopes] = useState({
    read: true,
    write: false,
    admin: false,
  });

  const [createdRawKey, setCreatedRawKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const backendBase = import.meta.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000";
  const sseUrl = `${backendBase}/mcp/sse`;

  async function load() {
    setLoading(true);
    setError("");
    try {
      const list = await api.getApiKeys();
      setKeys(list);
    } catch (e: any) {
      setError(`Failed to load Agent API keys: ${e.message}`);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!newKeyName.trim()) {
      setError("Please provide a name for the API key.");
      return;
    }
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const selectedScopes = Object.entries(scopes)
        .filter(([_, enabled]) => enabled)
        .map(([name]) => name)
        .join(",");

      if (!selectedScopes) {
        throw new Error("At least one scope must be selected.");
      }

      const res = await api.createApiKey(newKeyName.trim(), selectedScopes);
      setCreatedRawKey(res.raw_key);
      setNewKeyName("");
      setScopes({ read: true, write: false, admin: false });
      setShowCreateModal(false);
      setSuccess(`Agent API key "${res.name}" generated successfully!`);
      await load();
    } catch (e: any) {
      setError(`Failed to generate API key: ${e.message}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke(id: number, name: string) {
    if (!confirm(`Are you sure you want to revoke the key "${name}"? Agents using this key will be disconnected immediately.`)) {
      return;
    }
    setError("");
    setSuccess("");
    try {
      await api.deleteApiKey(id);
      setSuccess(`API Key "${name}" revoked successfully.`);
      await load();
    } catch (e: any) {
      setError(`Failed to revoke API key: ${e.message}`);
    }
  }

  const isMember = me.role === "member";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {error && <div className="err" style={{ padding: 12 }}>{error}</div>}
      {success && <div className="ok" style={{ padding: 12, color: "var(--good)" }}>{success}</div>}

      <div className="panel">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
          <div style={{ flex: 1, minWidth: 280 }}>
            <h2 style={{ margin: "0 0 8px 0", fontSize: 20, fontWeight: 700 }}>Agent API Keys</h2>
            <div className="hint" style={{ fontSize: 13, lineHeight: 1.5 }}>
              Generate and manage API keys to connect external AI tools (like Claude, Cursor, or your own scripts) to Kuzana-Brain using the Model Context Protocol (MCP).
            </div>
          </div>
          <button onClick={() => setShowCreateModal(true)} style={{ display: "flex", alignItems: "center", gap: 8 }}>
            🔑 Create API Key
          </button>
        </div>
      </div>

      <div className="panel">
        <h3>Active Agent API Keys</h3>
        {loading && keys.length === 0 ? (
          <div className="hint" style={{ padding: "10px 0" }}>Retrieving API keys...</div>
        ) : keys.length === 0 ? (
          <div className="hint" style={{ padding: "20px 0", textAlign: "center" }}>
            No active API keys found. Click "Create API Key" to get started.
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="admin-table" style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Scopes</th>
                  <th>Created At</th>
                  <th style={{ textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {keys.map((k) => (
                  <tr key={k.id}>
                    <td style={{ fontWeight: 600, fontSize: 14 }}>{k.name}</td>
                    <td>
                      <div style={{ display: "flex", gap: 4 }}>
                        {k.scopes.split(",").map((s) => (
                          <span 
                            key={s} 
                            className={`badge ${s === "admin" ? "tier-org" : s === "write" ? "tier-pro" : "tier-free"}`}
                            style={{ 
                              textTransform: "uppercase", 
                              fontSize: 10,
                              fontWeight: 700,
                              padding: "2px 6px"
                            }}
                          >
                            {s}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td style={{ fontSize: 13, color: "var(--muted)" }}>
                      {new Date(k.created_at).toLocaleString()}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <button
                        className="secondary"
                        onClick={() => handleRevoke(k.id, k.name)}
                        style={{
                          padding: "6px 12px",
                          fontSize: 12,
                          height: "auto",
                          color: "#FF4D4F"
                        }}
                      >
                        Revoke 🚫
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Instructions Panel */}
      <div className="panel">
        <h3 style={{ marginBottom: 12 }}>Model Context Protocol (MCP) Setup Guide</h3>
        <div style={{ display: "flex", flexDirection: "column", gap: 14, fontSize: 14, lineHeight: 1.6 }}>
          <p style={{ margin: 0 }}>
            Kuzana-Brain supports the Model Context Protocol (MCP) natively over Server-Sent Events (SSE). 
            This allows agents to search documents, index notes, and query your workspace brain.
          </p>

          <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid var(--border)", borderRadius: 10, padding: 12 }}>
            <span style={{ fontWeight: 600, color: "var(--accent-2)", display: "block", marginBottom: 6 }}>
              Your SSE Endpoint URL:
            </span>
            <code style={{ background: "rgba(0,0,0,0.3)", padding: "4px 8px", borderRadius: 6, display: "block", overflowX: "auto" }}>
              {sseUrl}?token=YOUR_API_KEY
            </code>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span style={{ fontWeight: 600 }}>Claude Desktop Configuration:</span>
            <span className="hint" style={{ fontSize: 12 }}>
              Add the following JSON configuration to your <code>claude_desktop_config.json</code> file (usually located at <code>~/Library/Application Support/Claude/claude_desktop_config.json</code> on macOS or <code>%APPDATA%/Claude/claude_desktop_config.json</code> on Windows):
            </span>
            <pre style={{ 
              background: "rgba(0,0,0,0.4)", 
              border: "1px solid var(--border)", 
              borderRadius: 10, 
              padding: 14, 
              margin: 0,
              fontSize: 12,
              overflowX: "auto",
              color: "var(--text)"
            }}>
{JSON.stringify({
  mcpServers: {
    "kuzana-brain": {
      url: `${sseUrl}?token=YOUR_API_KEY`
    }
  }
}, null, 2)}
            </pre>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span style={{ fontWeight: 600 }}>Cursor Editor Setup:</span>
            <span className="hint" style={{ fontSize: 12 }}>
              1. Go to <b>Cursor Settings</b> &gt; <b>Features</b> &gt; <b>MCP</b>.<br/>
              2. Click <b>+ Add New MCP Server</b>.<br/>
              3. Set Name to <code>Kuzana-Brain</code>, Type to <code>SSE</code>, and paste your URL: <code>{sseUrl}?token=YOUR_API_KEY</code>.
            </span>
          </div>
        </div>
      </div>

      {/* 1. Create Key Modal */}
      {showCreateModal && (
        <div className="modal-overlay" onClick={() => setShowCreateModal(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 450 }}>
            <button className="modal-close" onClick={() => setShowCreateModal(false)}>×</button>
            <h3 style={{ marginTop: 0, marginBottom: 12 }}>Create Agent API Key</h3>
            
            <form onSubmit={handleCreate} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div className="field">
                <label>Key Name</label>
                <input 
                  type="text" 
                  placeholder="e.g. Claude Desktop Key, Cursor Agent"
                  value={newKeyName} 
                  onChange={(e) => setNewKeyName(e.target.value)}
                  autoFocus
                />
              </div>

              <div className="field">
                <label style={{ marginBottom: 8, display: "block" }}>Select Key Scopes</label>
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <label className="row" style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                    <input 
                      type="checkbox" 
                      checked={scopes.read} 
                      onChange={(e) => setScopes({ ...scopes, read: e.target.checked })}
                    />
                    <div>
                      <span style={{ fontWeight: 600, fontSize: 13 }}>Read Documents (<code>read</code>)</span>
                      <span className="hint" style={{ display: "block", fontSize: 11 }}>Allows looking up and querying workspace files.</span>
                    </div>
                  </label>

                  <label className="row" style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                    <input 
                      type="checkbox" 
                      checked={scopes.write} 
                      onChange={(e) => setScopes({ ...scopes, write: e.target.checked })}
                    />
                    <div>
                      <span style={{ fontWeight: 600, fontSize: 13 }}>Write Documents (<code>write</code>)</span>
                      <span className="hint" style={{ display: "block", fontSize: 11 }}>Allows indexing, editing, and deleting notes or files.</span>
                    </div>
                  </label>

                  <label 
                    className="row" 
                    style={{ 
                      display: "flex", 
                      alignItems: "center", 
                      gap: 8, 
                      cursor: isMember ? "not-allowed" : "pointer",
                      opacity: isMember ? 0.5 : 1 
                    }}
                  >
                    <input 
                      type="checkbox" 
                      checked={scopes.admin} 
                      disabled={isMember}
                      onChange={(e) => setScopes({ ...scopes, admin: e.target.checked })}
                    />
                    <div>
                      <span style={{ fontWeight: 600, fontSize: 13 }}>
                        System Admin (<code>admin</code>) {isMember && <span style={{ color: "var(--accent)" }}>(Admins only)</span>}
                      </span>
                      <span className="hint" style={{ display: "block", fontSize: 11 }}>Allows administrative tools access.</span>
                    </div>
                  </label>
                </div>
              </div>

              <div className="row" style={{ marginTop: 8, justifyContent: "flex-end", gap: 8 }}>
                <button type="button" className="secondary" onClick={() => setShowCreateModal(false)}>
                  Cancel
                </button>
                <button type="submit" disabled={busy}>
                  {busy ? "Generating…" : "Generate Key"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 2. Show Raw Key Modal */}
      {createdRawKey && (
        <div className="modal-overlay" onClick={() => setCreatedRawKey(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 500 }}>
            <button className="modal-close" onClick={() => setCreatedRawKey(null)}>×</button>
            <h3 style={{ marginTop: 0, marginBottom: 12, color: "var(--good)" }}>API Key Generated Successfully!</h3>
            
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div 
                style={{ 
                  background: "rgba(232, 65, 66, 0.1)", 
                  border: "1px solid var(--accent)", 
                  borderRadius: 10, 
                  padding: 12,
                  fontSize: 13,
                  color: "var(--text)"
                }}
              >
                <span style={{ fontWeight: 700, color: "var(--accent)", display: "block", marginBottom: 4 }}>
                  ⚠️ IMPORTANT SECURITY WARNING:
                </span>
                Copy this API key now. For your security, we hash this key and **cannot show it to you again**. If you lose it, you will have to revoke it and generate a new one.
              </div>

              <div className="field">
                <label>Secret Token</label>
                <div style={{ display: "flex", gap: 8 }}>
                  <input 
                    type="text" 
                    readOnly 
                    value={createdRawKey} 
                    style={{ 
                      flex: 1, 
                      background: "rgba(0, 0, 0, 0.3)", 
                      fontFamily: "monospace", 
                      fontSize: 13,
                      border: "1px solid var(--border)"
                    }}
                    onClick={(e) => (e.target as HTMLInputElement).select()}
                  />
                  <button 
                    onClick={() => {
                      navigator.clipboard.writeText(createdRawKey);
                      setSuccess("Key copied to clipboard!");
                    }}
                    style={{ whiteSpace: "nowrap" }}
                  >
                    Copy Key
                  </button>
                </div>
              </div>

              <div className="row" style={{ justifyContent: "flex-end" }}>
                <button onClick={() => setCreatedRawKey(null)}>
                  I have copied it
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ==================================================== TallyIntegrationPanel ===
function TallyIntegrationPanel({ me }: { me: Me }) {
  const [config, setConfig] = useState<{
    webhook_secret: string;
    department_id: number | null;
    default_visibility: string;
    is_active: boolean;
  }>({
    webhook_secret: "",
    department_id: null,
    default_visibility: "workspace",
    is_active: true,
  });
  const [logs, setLogs] = useState<any[]>([]);
  const [departments, setDepartments] = useState<{ id: number; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [copied, setCopied] = useState(false);

  const backendBase = import.meta.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000";
  const webhookUrl = `${backendBase}/api/v1/integrations/tally/webhook?workspace_id=${me.workspace_id || 1}&secret=${encodeURIComponent(config.webhook_secret)}`;

  async function load() {
    setLoading(true);
    setMsg("");
    try {
      const data = await api.getTallyConfig();
      if (data.config) {
        setConfig({
          webhook_secret: data.config.webhook_secret || "",
          department_id: data.config.department_id || null,
          default_visibility: data.config.default_visibility || "workspace",
          is_active: data.config.is_active ?? true,
        });
      }
      setDepartments(data.departments || []);
      setLogs(data.logs || []);
    } catch (e: any) {
      setMsg(`Failed to load Tally settings: ${e.message}`);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg("");
    try {
      await api.updateTallyConfig(config);
      setMsg("✅ Tally integration settings saved successfully!");
      load();
    } catch (e: any) {
      setMsg(`❌ Error saving Tally settings: ${e.message}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
            📝 Tally Forms Integration
          </h3>
          <p style={{ margin: "4px 0 0", fontSize: 13, opacity: 0.7 }}>
            Ingest live Tally form submissions directly into your workspace knowledge base.
          </p>
        </div>
        <button className="secondary" onClick={load} disabled={loading} style={{ height: "auto", padding: "6px 12px", fontSize: 12 }}>
          🔄 Refresh
        </button>
      </div>

      {msg && (
        <div style={{ padding: "10px 14px", borderRadius: 6, fontSize: 13, background: msg.startsWith("✅") ? "rgba(16,185,129,0.15)" : "rgba(239,68,68,0.15)", border: `1px solid ${msg.startsWith("✅") ? "#10B981" : "#EF4444"}` }}>
          {msg}
        </div>
      )}

      {loading ? (
        <div style={{ fontSize: 13, opacity: 0.7 }}>Loading Tally settings...</div>
      ) : (
        <form onSubmit={handleSave} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <label style={{ fontSize: 14, fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", gap: 8 }}>
              <input
                type="checkbox"
                checked={config.is_active}
                onChange={(e) => setConfig({ ...config, is_active: e.target.checked })}
              />
              Enable Tally Webhook Receiver
            </label>
          </div>

          <div>
            <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
              Generated Webhook URL (Paste into Tally Form Settings ➔ Webhooks):
            </label>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                type="text"
                readOnly
                value={webhookUrl}
                style={{ flex: 1, fontFamily: "monospace", fontSize: 12, background: "rgba(0,0,0,0.2)", padding: "8px 12px", borderRadius: 6, border: "1px solid rgba(255,255,255,0.1)" }}
              />
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  navigator.clipboard.writeText(webhookUrl);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
                style={{ height: "auto", padding: "6px 14px", fontSize: 12 }}
              >
                {copied ? "Copied! ✓" : "Copy URL"}
              </button>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 16 }}>
            <div>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Webhook Secret / Token:
              </label>
              <input
                type="text"
                value={config.webhook_secret}
                onChange={(e) => setConfig({ ...config, webhook_secret: e.target.value })}
                placeholder="Enter secret key..."
                style={{ width: "100%", padding: "8px 12px", borderRadius: 6, border: "1px solid rgba(255,255,255,0.15)", background: "rgba(0,0,0,0.2)" }}
              />
            </div>

            <div>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Target Department Scope:
              </label>
              <select
                value={config.department_id === null ? "" : config.department_id}
                onChange={(e) => setConfig({ ...config, department_id: e.target.value === "" ? null : Number(e.target.value) })}
                style={{ width: "100%", padding: "8px 12px", borderRadius: 6, border: "1px solid rgba(255,255,255,0.15)", background: "rgba(0,0,0,0.2)", color: "inherit" }}
              >
                <option value="">-- No Department (Workspace Level) --</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    📁 {d.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Default Document Visibility:
              </label>
              <select
                value={config.default_visibility}
                onChange={(e) => setConfig({ ...config, default_visibility: e.target.value })}
                style={{ width: "100%", padding: "8px 12px", borderRadius: 6, border: "1px solid rgba(255,255,255,0.15)", background: "rgba(0,0,0,0.2)", color: "inherit" }}
              >
                <option value="workspace">🌐 Workspace (Everyone)</option>
                <option value="department">📁 Department Only</option>
                <option value="management">👔 Management Only</option>
              </select>
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button type="submit" disabled={saving} style={{ padding: "8px 20px", fontSize: 13 }}>
              {saving ? "Saving..." : "Save Tally Configuration"}
            </button>
          </div>
        </form>
      )}

      <hr style={{ border: 0, borderTop: "1px solid rgba(255,255,255,0.1)", margin: "10px 0" }} />

      <div>
        <h4 style={{ margin: "0 0 10px", fontSize: 14 }}>Recent Tally Submissions Log</h4>
        {logs.length === 0 ? (
          <p style={{ fontSize: 13, opacity: 0.6 }}>No Tally form submissions received yet.</p>
        ) : (
          <table style={{ width: "100%", fontSize: 12, borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.1)", textAlign: "left" }}>
                <th style={{ padding: "6px 8px" }}>Form Name</th>
                <th style={{ padding: "6px 8px" }}>Response ID</th>
                <th style={{ padding: "6px 8px" }}>Status</th>
                <th style={{ padding: "6px 8px" }}>Received At</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => (
                <tr key={log.id} style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                  <td style={{ padding: "6px 8px", fontWeight: 600 }}>{log.form_name}</td>
                  <td style={{ padding: "6px 8px", fontFamily: "monospace", opacity: 0.8 }}>{log.response_id}</td>
                  <td style={{ padding: "6px 8px" }}>
                    <span style={{ padding: "2px 8px", borderRadius: 4, background: "rgba(16,185,129,0.2)", color: "#10B981", fontSize: 11 }}>
                      {log.status}
                    </span>
                  </td>
                  <td style={{ padding: "6px 8px", opacity: 0.7 }}>
                    {log.created_at ? new Date(log.created_at).toLocaleString() : "-"}
                  </td>
                </tr>
              ))}

            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}



// ====================================================== IntegrationsHubPanel ===
function IntegrationsHubPanel({ me }: { me: Me }) {
  const [selectedTab, setSelectedTab] = useState<"tally" | "twilio" | "meta" | "linkedin" | "drives">("tally");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {/* Header Banner */}
      <div className="panel" style={{ background: "linear-gradient(135deg, rgba(30, 41, 59, 0.9), rgba(15, 23, 42, 0.9))", border: "1px solid rgba(255, 255, 255, 0.1)" }}>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700, display: "flex", alignItems: "center", gap: 10 }}>
          🔌 External Integrations Hub
        </h2>
        <p style={{ margin: "6px 0 0", fontSize: 13, opacity: 0.8, maxWidth: 750 }}>
          Connect live webhooks, form builders, customer messaging channels, and marketing platforms to feed operational data into your organisation's grounded AI Brain.
        </p>
      </div>

      {/* Integration Nav Tabs */}
      <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 4 }}>
        <button
          className={selectedTab === "tally" ? "" : "secondary"}
          onClick={() => setSelectedTab("tally")}
          style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 16px", fontSize: 13 }}
        >
          📝 Tally Forms
          <span style={{ padding: "1px 6px", borderRadius: 4, background: "rgba(16,185,129,0.2)", color: "#10B981", fontSize: 10, fontWeight: 600 }}>Active</span>
        </button>

        <button
          className={selectedTab === "twilio" ? "" : "secondary"}
          onClick={() => setSelectedTab("twilio")}
          style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 16px", fontSize: 13 }}
        >
          📞 Twilio (SMS & Voice)
          <span style={{ padding: "1px 6px", borderRadius: 4, background: "rgba(245,158,11,0.2)", color: "#F59E0B", fontSize: 10, fontWeight: 600 }}>Planned</span>
        </button>

        <button
          className={selectedTab === "meta" ? "" : "secondary"}
          onClick={() => setSelectedTab("meta")}
          style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 16px", fontSize: 13 }}
        >
          📊 Meta Business Ads
          <span style={{ padding: "1px 6px", borderRadius: 4, background: "rgba(16,185,129,0.2)", color: "#10B981", fontSize: 10, fontWeight: 600 }}>Active</span>

        </button>

        <button
          className={selectedTab === "linkedin" ? "" : "secondary"}
          onClick={() => setSelectedTab("linkedin")}
          style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 16px", fontSize: 13 }}
        >
          💼 LinkedIn Backend
          <span style={{ padding: "1px 6px", borderRadius: 4, background: "rgba(245,158,11,0.2)", color: "#F59E0B", fontSize: 10, fontWeight: 600 }}>Planned</span>
        </button>

        <button
          className={selectedTab === "drives" ? "" : "secondary"}
          onClick={() => setSelectedTab("drives")}
          style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 16px", fontSize: 13 }}
        >
          ☁️ Cloud Storage & Git
          <span style={{ padding: "1px 6px", borderRadius: 4, background: "rgba(59,130,246,0.2)", color: "#60A5FA", fontSize: 10, fontWeight: 600 }}>Connected</span>
        </button>
      </div>

      {/* Tab Panels */}
      {selectedTab === "tally" && (
        <TallyIntegrationPanel me={me} />
      )}

      {selectedTab === "twilio" && (
        <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
                📞 Twilio Messaging & Call Logs Integration
              </h3>
              <p style={{ margin: "4px 0 0", fontSize: 13, opacity: 0.7 }}>
                Ingest customer WhatsApp messages, SMS logs, and AI call transcripts into your knowledge base with automated PII masking.
              </p>
            </div>
            <span style={{ padding: "4px 10px", borderRadius: 6, background: "rgba(245,158,11,0.15)", border: "1px solid #F59E0B", color: "#F59E0B", fontSize: 12, fontWeight: 600 }}>
              Architecture Ready
            </span>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginTop: 10 }}>
            <div style={{ background: "rgba(0,0,0,0.2)", padding: 16, borderRadius: 8, border: "1px solid rgba(255,255,255,0.05)" }}>
              <h4 style={{ margin: "0 0 8px", fontSize: 14 }}>📥 Data Ingestion Channels</h4>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, opacity: 0.8, lineHeight: 1.6 }}>
                <li>Twilio Voice Call Transcripts & Summaries</li>
                <li>WhatsApp Business Support Conversation Exports</li>
                <li>Customer Inquiry SMS Logs & Alert Notifications</li>
              </ul>
            </div>

            <div style={{ background: "rgba(0,0,0,0.2)", padding: 16, borderRadius: 8, border: "1px solid rgba(255,255,255,0.05)" }}>
              <h4 style={{ margin: "0 0 8px", fontSize: 14 }}>🔒 Privacy & Governance Controls</h4>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, opacity: 0.8, lineHeight: 1.6 }}>
                <li>Automated PII detection & masking for phone numbers and names</li>
                <li>Department scoping (assigned to Customer Support / IT)</li>
                <li>Role-based query retrieval filters</li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {selectedTab === "meta" && (
        <MetaIntegrationPanel me={me} />
      )}


      {selectedTab === "linkedin" && (
        <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
                💼 LinkedIn Marketing & Company Page Analytics
              </h3>
              <p style={{ margin: "4px 0 0", fontSize: 13, opacity: 0.7 }}>
                Connect your LinkedIn Developer app to analyze B2B post engagement, page growth, and Lead Gen Form responses.
              </p>
            </div>
            <span style={{ padding: "4px 10px", borderRadius: 6, background: "rgba(245,158,11,0.15)", border: "1px solid #F59E0B", color: "#F59E0B", fontSize: 12, fontWeight: 600 }}>
              Architecture Ready
            </span>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginTop: 10 }}>
            <div style={{ background: "rgba(0,0,0,0.2)", padding: 16, borderRadius: 8, border: "1px solid rgba(255,255,255,0.05)" }}>
              <h4 style={{ margin: "0 0 8px", fontSize: 14 }}>📢 Content & Page Engagement</h4>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, opacity: 0.8, lineHeight: 1.6 }}>
                <li>LinkedIn Page Analytics & Share Metrics API</li>
                <li>Top performing post analysis & audience growth insights</li>
                <li>Automated weekly engagement performance summaries</li>
              </ul>
            </div>

            <div style={{ background: "rgba(0,0,0,0.2)", padding: 16, borderRadius: 8, border: "1px solid rgba(255,255,255,0.05)" }}>
              <h4 style={{ margin: "0 0 8px", fontSize: 14 }}>💼 B2B Lead Generation Forms</h4>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, opacity: 0.8, lineHeight: 1.6 }}>
                <li>LinkedIn Marketing Developer Platform API</li>
                <li>Ingestion of Lead Gen Form submissions into RAG</li>
                <li>Department & Management restricted access controls</li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {selectedTab === "drives" && (
        <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
                ☁️ Cloud Storage & Git Repositories
              </h3>
              <p style={{ margin: "4px 0 0", fontSize: 13, opacity: 0.7 }}>
                Manage static & dynamic document storage connectors configured for your workspace knowledge library.
              </p>
            </div>
            <span style={{ padding: "4px 10px", borderRadius: 6, background: "rgba(59,130,246,0.15)", border: "1px solid #3B82F6", color: "#60A5FA", fontSize: 12, fontWeight: 600 }}>
              Active (Document Storage)
            </span>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 16, marginTop: 10 }}>
            <div style={{ background: "rgba(0,0,0,0.2)", padding: 16, borderRadius: 8, border: "1px solid rgba(255,255,255,0.05)" }}>
              <h4 style={{ margin: "0 0 8px", fontSize: 14, display: "flex", alignItems: "center", gap: 6 }}>
                📁 Google Drive
              </h4>
              <p style={{ fontSize: 12, opacity: 0.7, margin: "0 0 10px" }}>
                Auto-sync corporate Google Docs, PDFs, and Sheets.
              </p>
              <span style={{ padding: "2px 8px", borderRadius: 4, background: "rgba(16,185,129,0.2)", color: "#10B981", fontSize: 11 }}>
                Connected
              </span>
            </div>

            <div style={{ background: "rgba(0,0,0,0.2)", padding: 16, borderRadius: 8, border: "1px solid rgba(255,255,255,0.05)" }}>
              <h4 style={{ margin: "0 0 8px", fontSize: 14, display: "flex", alignItems: "center", gap: 6 }}>
                📘 Microsoft OneDrive
              </h4>
              <p style={{ fontSize: 12, opacity: 0.7, margin: "0 0 10px" }}>
                Sync Word documents, PowerPoint slides, and PDFs.
              </p>
              <span style={{ padding: "2px 8px", borderRadius: 4, background: "rgba(16,185,129,0.2)", color: "#10B981", fontSize: 11 }}>
                Connected
              </span>
            </div>

            <div style={{ background: "rgba(0,0,0,0.2)", padding: 16, borderRadius: 8, border: "1px solid rgba(255,255,255,0.05)" }}>
              <h4 style={{ margin: "0 0 8px", fontSize: 14, display: "flex", alignItems: "center", gap: 6 }}>
                🐙 GitHub Repositories
              </h4>
              <p style={{ fontSize: 12, opacity: 0.7, margin: "0 0 10px" }}>
                Ingest codebase Markdown docs, READMEs, and wikis.
              </p>
              <span style={{ padding: "2px 8px", borderRadius: 4, background: "rgba(16,185,129,0.2)", color: "#10B981", fontSize: 11 }}>
                Connected
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ===================================================== MetaIntegrationPanel ===
function MetaIntegrationPanel({ me }: { me: Me }) {
  const [config, setConfig] = useState<{
    ad_account_id: string;
    access_token: string;
    verify_token: string;
    app_secret: string;
    department_id: number | null;
    default_visibility: string;
    is_active: boolean;
  }>({
    ad_account_id: "",
    access_token: "",
    verify_token: "",
    app_secret: "",
    department_id: null,
    default_visibility: "workspace",
    is_active: true,
  });
  const [insights, setInsights] = useState<any>(null);
  const [logs, setLogs] = useState<any[]>([]);
  const [departments, setDepartments] = useState<{ id: number; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [copied, setCopied] = useState(false);

  const backendBase = import.meta.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000";
  const webhookUrl = `${backendBase}/api/v1/integrations/meta/webhook?workspace_id=${me.workspace_id || 1}`;

  async function load() {
    setLoading(true);
    setMsg("");
    try {
      const data = await api.getMetaConfig();
      if (data.config) {
        setConfig({
          ad_account_id: data.config.ad_account_id || "",
          access_token: data.config.access_token || "",
          verify_token: data.config.verify_token || "",
          app_secret: data.config.app_secret || "",
          department_id: data.config.department_id || null,
          default_visibility: data.config.default_visibility || "workspace",
          is_active: data.config.is_active ?? true,
        });
      }
      setDepartments(data.departments || []);
      setLogs(data.logs || []);

      const insightsData = await api.getMetaInsights();
      setInsights(insightsData);
    } catch (e: any) {
      setMsg(`Failed to load Meta settings: ${e.message}`);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg("");
    try {
      await api.updateMetaConfig(config);
      setMsg("✅ Meta Business configuration saved successfully!");
      load();
    } catch (e: any) {
      setMsg(`❌ Error saving Meta configuration: ${e.message}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
            📊 Meta Business (Facebook & Instagram Ads & Lead Gen)
          </h3>
          <p style={{ margin: "4px 0 0", fontSize: 13, opacity: 0.7 }}>
            Ingest Meta Lead Form responses into RAG and query live ad metrics (Spend, CPL, CTR, ROAS) directly in Jua.
          </p>
        </div>
        <button className="secondary" onClick={load} disabled={loading} style={{ height: "auto", padding: "6px 12px", fontSize: 12 }}>
          🔄 Refresh
        </button>
      </div>

      {msg && (
        <div style={{ padding: "10px 14px", borderRadius: 6, fontSize: 13, background: msg.startsWith("✅") ? "rgba(16,185,129,0.15)" : "rgba(239,68,68,0.15)", border: `1px solid ${msg.startsWith("✅") ? "#10B981" : "#EF4444"}` }}>
          {msg}
        </div>
      )}

      {/* Live Ad Metrics Overview */}
      {insights && insights.status === "connected" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr 1fr", gap: 12 }}>
          <div style={{ background: "rgba(15, 23, 42, 0.6)", padding: "12px 14px", borderRadius: 8, border: "1px solid rgba(255, 255, 255, 0.08)" }}>
            <span style={{ fontSize: 11, opacity: 0.7, textTransform: "uppercase", letterSpacing: 0.5 }}>Ad Spend (This Month)</span>
            <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4, color: "#10B981" }}>${insights.spend?.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
          </div>
          <div style={{ background: "rgba(15, 23, 42, 0.6)", padding: "12px 14px", borderRadius: 8, border: "1px solid rgba(255, 255, 255, 0.08)" }}>
            <span style={{ fontSize: 11, opacity: 0.7, textTransform: "uppercase", letterSpacing: 0.5 }}>Impressions</span>
            <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>{insights.impressions?.toLocaleString()}</div>
          </div>
          <div style={{ background: "rgba(15, 23, 42, 0.6)", padding: "12px 14px", borderRadius: 8, border: "1px solid rgba(255, 255, 255, 0.08)" }}>
            <span style={{ fontSize: 11, opacity: 0.7, textTransform: "uppercase", letterSpacing: 0.5 }}>Clicks / CTR</span>
            <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>{insights.clicks?.toLocaleString()} <span style={{ fontSize: 12, opacity: 0.7 }}>({insights.ctr}%)</span></div>
          </div>
          <div style={{ background: "rgba(15, 23, 42, 0.6)", padding: "12px 14px", borderRadius: 8, border: "1px solid rgba(255, 255, 255, 0.08)" }}>
            <span style={{ fontSize: 11, opacity: 0.7, textTransform: "uppercase", letterSpacing: 0.5 }}>Avg. Cost / Lead (CPL)</span>
            <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4, color: "#60A5FA" }}>${insights.cpl ? insights.cpl.toFixed(2) : "0.00"}</div>
          </div>
          <div style={{ background: "rgba(15, 23, 42, 0.6)", padding: "12px 14px", borderRadius: 8, border: "1px solid rgba(255, 255, 255, 0.08)" }}>
            <span style={{ fontSize: 11, opacity: 0.7, textTransform: "uppercase", letterSpacing: 0.5 }}>Active Campaigns</span>
            <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>{insights.active_campaigns ?? 0}</div>
          </div>
        </div>
      )}

      {insights && insights.status === "error" && (
        <div style={{ padding: "12px 16px", borderRadius: 8, background: "rgba(239, 68, 68, 0.12)", border: "1px solid rgba(239, 68, 68, 0.3)", fontSize: 13 }}>
          <div style={{ fontWeight: 600, color: "#EF4444", marginBottom: 4 }}>⚠️ Meta Marketing API Connection Error:</div>
          <div style={{ opacity: 0.9, fontFamily: "monospace", fontSize: 12 }}>{insights.error_message}</div>
          <div style={{ marginTop: 6, fontSize: 12, opacity: 0.75 }}>
            Please check that your <strong>Meta Ad Account ID</strong> is correct (e.g. <code>act_123456789</code>) and your <strong>System User Access Token</strong> has <code>ads_read</code>, <code>ads_management</code>, and <code>leads_retrieval</code> permissions.
          </div>
        </div>
      )}

      {insights && insights.status === "unconfigured" && (
        <div style={{ padding: "12px 16px", borderRadius: 8, background: "rgba(59, 130, 246, 0.08)", border: "1px solid rgba(59, 130, 246, 0.2)", fontSize: 13, opacity: 0.85 }}>
          ℹ️ <strong>Meta Marketing API Not Connected:</strong> Enter your <strong>Meta Ad Account ID</strong> and <strong>System User Access Token</strong> below, then click <em>Save Meta Configuration</em> to view real-time ad performance metrics and spend.
        </div>
      )}
      {loading ? (
        <div style={{ fontSize: 13, opacity: 0.7 }}>Loading Meta settings...</div>
      ) : (
        <form onSubmit={handleSave} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <label style={{ fontSize: 14, fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", gap: 8 }}>
              <input
                type="checkbox"
                checked={config.is_active}
                onChange={(e) => setConfig({ ...config, is_active: e.target.checked })}
              />
              Enable Meta Webhook Receiver & Marketing API
            </label>
          </div>

          <div>
            <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
              Generated Webhook Callback URL (Paste into Meta App ➔ Webhooks ➔ Page/Leadgen):
            </label>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                type="text"
                readOnly
                value={webhookUrl}
                style={{ flex: 1, fontFamily: "monospace", fontSize: 12, background: "rgba(0,0,0,0.2)", padding: "8px 12px", borderRadius: 6, border: "1px solid rgba(255,255,255,0.1)" }}
              />
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  navigator.clipboard.writeText(webhookUrl);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
                style={{ height: "auto", padding: "6px 14px", fontSize: 12 }}
              >
                {copied ? "Copied! ✓" : "Copy Callback URL"}
              </button>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
            <div>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Meta Ad Account ID (e.g., act_123456789):
              </label>
              <input
                type="text"
                value={config.ad_account_id}
                onChange={(e) => setConfig({ ...config, ad_account_id: e.target.value })}
                placeholder="act_XXXXXXXXXX"
                style={{ width: "100%", padding: "8px 12px", borderRadius: 6, border: "1px solid rgba(255,255,255,0.15)", background: "rgba(0,0,0,0.2)" }}
              />
            </div>

            <div>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Webhook Verify Token (Used during Meta App handshake):
              </label>
              <input
                type="text"
                value={config.verify_token}
                onChange={(e) => setConfig({ ...config, verify_token: e.target.value })}
                placeholder="jua_meta_verify_token..."
                style={{ width: "100%", padding: "8px 12px", borderRadius: 6, border: "1px solid rgba(255,255,255,0.15)", background: "rgba(0,0,0,0.2)" }}
              />
            </div>

            <div>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                System User Access Token (Graph API Access Token):
              </label>
              <input
                type="password"
                value={config.access_token}
                onChange={(e) => setConfig({ ...config, access_token: e.target.value })}
                placeholder="EAABw..."
                style={{ width: "100%", padding: "8px 12px", borderRadius: 6, border: "1px solid rgba(255,255,255,0.15)", background: "rgba(0,0,0,0.2)" }}
              />
            </div>

            <div>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Meta App Secret (Used for X-Hub-Signature-256 validation):
              </label>
              <input
                type="password"
                value={config.app_secret}
                onChange={(e) => setConfig({ ...config, app_secret: e.target.value })}
                placeholder="App secret..."
                style={{ width: "100%", padding: "8px 12px", borderRadius: 6, border: "1px solid rgba(255,255,255,0.15)", background: "rgba(0,0,0,0.2)" }}
              />
            </div>

            <div>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Target Department Scope:
              </label>
              <select
                value={config.department_id === null ? "" : config.department_id}
                onChange={(e) => setConfig({ ...config, department_id: e.target.value === "" ? null : Number(e.target.value) })}
                style={{ width: "100%", padding: "8px 12px", borderRadius: 6, border: "1px solid rgba(255,255,255,0.15)", background: "rgba(0,0,0,0.2)", color: "inherit" }}
              >
                <option value="">-- No Department (Workspace Level) --</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    📁 {d.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Default Document Visibility:
              </label>
              <select
                value={config.default_visibility}
                onChange={(e) => setConfig({ ...config, default_visibility: e.target.value })}
                style={{ width: "100%", padding: "8px 12px", borderRadius: 6, border: "1px solid rgba(255,255,255,0.15)", background: "rgba(0,0,0,0.2)", color: "inherit" }}
              >
                <option value="workspace">🌐 Workspace (Everyone)</option>
                <option value="department">📁 Department Only</option>
                <option value="management">👔 Management Only</option>
              </select>
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button type="submit" disabled={saving} style={{ padding: "8px 20px", fontSize: 13 }}>
              {saving ? "Saving..." : "Save Meta Configuration"}
            </button>
          </div>
        </form>
      )}

      <hr style={{ border: 0, borderTop: "1px solid rgba(255,255,255,0.1)", margin: "10px 0" }} />

      <div>
        <h4 style={{ margin: "0 0 10px", fontSize: 14 }}>Recent Meta Lead Submissions Log</h4>
        {logs.length === 0 ? (
          <p style={{ fontSize: 13, opacity: 0.6 }}>No Meta lead submissions received yet.</p>
        ) : (
          <table style={{ width: "100%", fontSize: 12, borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.1)", textAlign: "left" }}>
                <th style={{ padding: "6px 8px" }}>Lead ID</th>
                <th style={{ padding: "6px 8px" }}>Form ID</th>
                <th style={{ padding: "6px 8px" }}>Ad ID</th>
                <th style={{ padding: "6px 8px" }}>Status</th>
                <th style={{ padding: "6px 8px" }}>Received At</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => (
                <tr key={log.id} style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                  <td style={{ padding: "6px 8px", fontFamily: "monospace", fontWeight: 600 }}>{log.leadgen_id}</td>
                  <td style={{ padding: "6px 8px", opacity: 0.8 }}>{log.form_id || "-"}</td>
                  <td style={{ padding: "6px 8px", opacity: 0.8 }}>{log.ad_id || "-"}</td>
                  <td style={{ padding: "6px 8px" }}>
                    <span style={{ padding: "2px 8px", borderRadius: 4, background: "rgba(16,185,129,0.2)", color: "#10B981", fontSize: 11 }}>
                      {log.status}
                    </span>
                  </td>
                  <td style={{ padding: "6px 8px", opacity: 0.7 }}>
                    {log.created_at ? new Date(log.created_at).toLocaleString() : "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function ByocDeploymentPanel({ me }: { me: Me }) {
  const [status, setStatus] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<string>("managed");
  const [newToken, setNewToken] = useState<string>("");
  const [copied, setCopied] = useState(false);
  const [savingMode, setSavingMode] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const fetchStatus = async () => {
    try {
      setLoading(true);
      const res = await api.getByocStatus();
      setStatus(res);
      setMode(res.deployment_mode);
    } catch (e: any) {
      setErrorMsg(e.message || "Failed to load BYOC status");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStatus();
    const interval = setInterval(fetchStatus, 10000);
    return () => clearInterval(interval);
  }, []);

  const handleSaveMode = async (newMode: string) => {
    setSavingMode(true);
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const res = await api.updateByocMode(newMode);
      setStatus(res);
      setMode(res.deployment_mode);
      setSuccessMsg(`Deployment mode switched to "${newMode === "byoc_agent" ? "Private Cloud (BYOC Agent)" : "Cloud-Managed"}".`);
    } catch (e: any) {
      setErrorMsg(e.message || "Failed to update deployment mode");
    } finally {
      setSavingMode(false);
    }
  };

  const handleGenerateToken = async () => {
    setErrorMsg("");
    try {
      const res = await api.generateByocToken();
      setNewToken(res.token);
      fetchStatus();
    } catch (e: any) {
      setErrorMsg(e.message || "Failed to generate agent token");
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const activeToken = newToken || (status?.has_token ? "kzn_byoc_••••••••••••••••••••••••" : "");
  const dockerCmd = `docker run -d \\
  --name kuzana-byoc-agent \\
  -e KUZANA_CONTROL_PLANE_URL="${window.location.origin}" \\
  -e KUZANA_TENANT_TOKEN="${newToken || 'YOUR_AGENT_TOKEN_HERE'}" \\
  -e LLM_PROVIDER="anthropic" \\
  -e ANTHROPIC_API_KEY="sk-ant-..." \\
  -v $(pwd)/private_docs:/app/private_docs \\
  -v $(pwd)/data:/app/data \\
  kuzana/byoc-agent:latest`;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24, maxWidth: 900 }}>
      <div>
        <h2 style={{ margin: "0 0 6px", fontSize: 20, fontWeight: 700 }}>🏢 Private Cloud / BYOC Runner</h2>
        <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>
          Maintain 100% data custody in your private AWS, GCP, Azure VPC or on-premise infrastructure. Raw documents and vector embeddings never leave your network.
        </p>
      </div>

      {errorMsg && <div style={{ padding: "10px 14px", borderRadius: 8, background: "rgba(239,68,68,0.15)", border: "1px solid rgba(239,68,68,0.3)", color: "#f87171", fontSize: 13 }}>{errorMsg}</div>}
      {successMsg && <div style={{ padding: "10px 14px", borderRadius: 8, background: "rgba(16,185,129,0.15)", border: "1px solid rgba(16,185,129,0.3)", color: "#34d399", fontSize: 13 }}>{successMsg}</div>}

      <div style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 12, padding: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <div>
            <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--muted)", fontWeight: 600 }}>Current Tunnel Status</div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 4 }}>
              <span style={{
                display: "inline-block",
                width: 10,
                height: 10,
                borderRadius: "50%",
                background: status?.agent_status === "online" ? "#10B981" : (mode === "byoc_agent" ? "#EF4444" : "#6B7280"),
                boxShadow: status?.agent_status === "online" ? "0 0 10px #10B981" : "none"
              }} />
              <span style={{ fontSize: 16, fontWeight: 700 }}>
                {mode === "managed" ? "Cloud-Managed Mode (SaaS)" : (status?.agent_status === "online" ? "Connected (Agent Online)" : "Disconnected (Agent Offline)")}
              </span>
            </div>
          </div>
          <button className="secondary" onClick={fetchStatus} disabled={loading} style={{ padding: "6px 12px", fontSize: 12 }}>
            🔄 Refresh Status
          </button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 14 }}>
          <div style={{ background: "rgba(0,0,0,0.2)", padding: 12, borderRadius: 8 }}>
            <div style={{ fontSize: 11, color: "var(--muted)" }}>Deployment Mode</div>
            <div style={{ fontSize: 14, fontWeight: 600, marginTop: 2 }}>{mode === "byoc_agent" ? "Private VPC (BYOC)" : "Managed Cloud"}</div>
          </div>
          <div style={{ background: "rgba(0,0,0,0.2)", padding: 12, borderRadius: 8 }}>
            <div style={{ fontSize: 11, color: "var(--muted)" }}>Runner Version</div>
            <div style={{ fontSize: 14, fontWeight: 600, marginTop: 2 }}>{status?.agent_version || "1.0.0"}</div>
          </div>
          <div style={{ background: "rgba(0,0,0,0.2)", padding: 12, borderRadius: 8 }}>
            <div style={{ fontSize: 11, color: "var(--muted)" }}>Indexed Local Chunks</div>
            <div style={{ fontSize: 14, fontWeight: 600, marginTop: 2 }}>{status?.total_local_docs || 0}</div>
          </div>
          <div style={{ background: "rgba(0,0,0,0.2)", padding: 12, borderRadius: 8 }}>
            <div style={{ fontSize: 11, color: "var(--muted)" }}>Last Heartbeat</div>
            <div style={{ fontSize: 14, fontWeight: 600, marginTop: 2 }}>
              {status?.last_heartbeat ? new Date(status.last_heartbeat).toLocaleTimeString() : "Never"}
            </div>
          </div>
        </div>
      </div>

      <div style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 12, padding: 20 }}>
        <h3 style={{ margin: "0 0 12px", fontSize: 15, fontWeight: 600 }}>⚙️ Configure Workspace Deployment Mode</h3>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 16 }}>
          <div
            onClick={() => handleSaveMode("managed")}
            style={{
              padding: 16,
              borderRadius: 10,
              border: mode === "managed" ? "2px solid #6366f1" : "1px solid rgba(255,255,255,0.1)",
              background: mode === "managed" ? "rgba(99,102,241,0.1)" : "rgba(0,0,0,0.2)",
              cursor: "pointer",
            }}
          >
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>☁️ Cloud-Managed (Standard)</div>
            <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>
              Kuzana handles document storage, chunking, and vectors in our multi-tenant cloud. Fastest zero-setup experience.
            </p>
          </div>

          <div
            onClick={() => handleSaveMode("byoc_agent")}
            style={{
              padding: 16,
              borderRadius: 10,
              border: mode === "byoc_agent" ? "2px solid #10B981" : "1px solid rgba(255,255,255,0.1)",
              background: mode === "byoc_agent" ? "rgba(16,185,129,0.1)" : "rgba(0,0,0,0.2)",
              cursor: "pointer",
            }}
          >
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>🏢 Private Cloud (BYOC Runner)</div>
            <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>
              Your company documents and vectors stay 100% inside your VPC. Egress-only WebSocket tunnel routes queries directly to your runner.
            </p>
          </div>
        </div>
      </div>

      <div style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 12, padding: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div>
            <h3 style={{ margin: "0 0 4px", fontSize: 15, fontWeight: 600 }}>🔑 Agent Registration Token</h3>
            <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>
              Pass this token to your BYOC Runner container so it can securely authenticate with your workspace.
            </p>
          </div>
          <button className="primary" onClick={handleGenerateToken} style={{ padding: "8px 14px", fontSize: 12 }}>
            {status?.has_token ? "🔄 Rotate Token" : "✨ Generate Token"}
          </button>
        </div>

        {activeToken ? (
          <div style={{ display: "flex", gap: 10, alignItems: "center", background: "rgba(0,0,0,0.3)", padding: "10px 14px", borderRadius: 8, border: "1px solid rgba(255,255,255,0.1)" }}>
            <span style={{ fontFamily: "monospace", fontSize: 13, flex: 1, wordBreak: "break-all" }}>
              {activeToken}
            </span>
            {newToken && (
              <button className="secondary" onClick={() => copyToClipboard(newToken)} style={{ padding: "6px 12px", fontSize: 12 }}>
                {copied ? "✓ Copied!" : "📋 Copy"}
              </button>
            )}
          </div>
        ) : (
          <div style={{ padding: "12px", background: "rgba(255,255,255,0.02)", borderRadius: 8, fontSize: 13, color: "var(--muted)" }}>
            No agent token generated yet. Click "Generate Token" above to get started.
          </div>
        )}
      </div>

      <div style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 12, padding: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div>
            <h3 style={{ margin: "0 0 4px", fontSize: 15, fontWeight: 600 }}>🚀 1-Minute Docker Launch Command</h3>
            <p style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>
              Run this command on your internal server or cloud VM to launch the BYOC runner:
            </p>
          </div>
          <button className="secondary" onClick={() => copyToClipboard(dockerCmd)} style={{ padding: "6px 12px", fontSize: 12 }}>
            {copied ? "✓ Copied!" : "📋 Copy Command"}
          </button>
        </div>

        <pre style={{
          background: "#0d1117",
          padding: 16,
          borderRadius: 8,
          fontSize: 12,
          color: "#e6edf3",
          overflowX: "auto",
          fontFamily: "monospace",
          border: "1px solid rgba(255,255,255,0.1)"
        }}>
          {dockerCmd}
        </pre>
      </div>
    </div>
  );
}




