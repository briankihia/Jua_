import { useEffect, useRef, useState } from "react";
import { api, getToken, setToken } from "@/lib/api";
import { connectWallet, faucet, payUsdc, getUsdcBalance } from "@/lib/chain";
import Homepage from "./Homepage";

type Source = { n: number; source: string; loc?: string; snippet: string; similarity?: number };
type Msg = { role: "user" | "assistant"; content: string; sources?: Source[] };
type Me = { id: number; name: string; role: string; email: string };
type Doc = {
  id: number;
  source: string;
  visibility: string;
  is_personal: boolean;
  uploader_id: number;
  uploader: string;
  mine: boolean;
  chunks: number;
};

export default function Page() {
  const [ready, setReady] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  const [workspace, setWorkspace] = useState("");
  const [credits, setCredits] = useState(0);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [showAuthModal, setShowAuthModal] = useState<"login" | "signup" | null>(null);

  async function loadSession() {
    const data = await api.me();
    setMe(data.user);
    setWorkspace(data.workspace.name);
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
      workspace={workspace}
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
  const [demo, setDemo] = useState<{ password: string; users: Me[] }>({ password: "", users: [] });
  const [err, setErr] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    api.demoUsers().then(setDemo).catch(() => {});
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

  async function quick(u: Me) {
    setErr("");
    setSuccessMsg("");
    setBusy(true);
    try {
      const res = await api.login(u.email, demo.password);
      setToken(res.token);
      await onAuthed();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="panel auth-card">
        <div className="brand" style={{ marginBottom: 6 }}>
          <span className="dot" /> Jua
        </div>
        <div className="hint" style={{ marginBottom: 16 }}>
          Ask your organisation anything. Cited answers, paid for on Avalanche.
        </div>

        <div className="tabs">
          <button className={mode === "login" ? "tab active" : "tab"} onClick={() => { setMode("login"); setErr(""); setSuccessMsg(""); }}>
            Log in
          </button>
          <button className={mode === "signup" ? "tab active" : "tab"} onClick={() => { setMode("signup"); setErr(""); setSuccessMsg(""); }}>
            Sign up
          </button>
        </div>

        {mode === "signup" && (
          <>
            <div className="field">
              <label>Your name</label>
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="field">
              <label>Authorized Company</label>
              <select
                value={selectedCompanyId}
                onChange={(e) => setSelectedCompanyId(Number(e.target.value))}
                style={{ width: "100%", background: "var(--panel-2)", color: "var(--text)" }}
              >
                <option value="" disabled>-- Select Company --</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
        <div className="field">
          <label>Email</label>
          <input type="text" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="field">
          <label>Password</label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submit()}
          />
        </div>
        <button onClick={submit} disabled={busy} style={{ width: "100%" }}>
          {busy ? "…" : mode === "login" ? "Log in" : "Sign up"}
        </button>
        {err && <div className="err">{err}</div>}
        {successMsg && <div className="ok" style={{ color: "var(--good)" }}>{successMsg}</div>}

        {demo.users.length > 0 && (
          <>
            <div className="divider" />
            <div className="hint" style={{ marginBottom: 8 }}>
              Or try the demo — one click logs you in as a Jua team member:
            </div>
            <div className="examples">
              {demo.users.map((u) => (
                <button key={u.email} className="example" disabled={busy} onClick={() => quick(u)}>
                  {u.name} · <span style={{ color: "var(--muted)" }}>{u.role}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ============================================================== Chat app ===
function ChatApp({
  me,
  workspace,
  credits,
  setCredits,
  messages,
  setMessages,
  onSwitch,
  onLogout,
}: {
  me: Me;
  workspace: string;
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
  const [demo, setDemo] = useState<{ password: string; users: Me[] }>({ password: "", users: [] });
  const chatRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.demoUsers().then(setDemo).catch(() => {});
  }, []);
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
      const res = await api.queryStream(q, isPrivate);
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
    }
  }

  const EXAMPLES = [
    "What is the refund policy?",
    "When are reimbursements paid?",
    "Why is the cohort kickoff being delayed?",
  ];

  return (
    <div className="app">
      <div className="topbar">
        <div className="brand">
          <span className="dot" /> Jua
        </div>
        <div className="right">
          <span className="hint">{workspace}</span>
          {demo.users.some((u) => u.email === me.email) && (
            <select value={me.email} onChange={(e) => switchTo(e.target.value)} title="Demo: switch role">
              {demo.users.map((u) => (
                <option key={u.email} value={u.email}>
                  {u.name} · {u.role}
                </option>
              ))}
            </select>
          )}
          <span className="credits">
            <b>{credits}</b> credits
          </span>
          <button className="secondary" onClick={onLogout}>
            Log out
          </button>
        </div>
      </div>

      <div className="grid">
        <div className="panel">
          <h3>Ask Jua · {me.name} ({me.role})</h3>
          <div className="chat" ref={chatRef}>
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
                  <div className="sources">
                    {m.sources.map((s) => (
                      <span className="chip" key={s.n} title={s.snippet}>
                        [{s.n}] <b>{s.source}</b>
                        {s.loc ? ` › ${s.loc}` : ""}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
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
          <div className="composer-options" style={{ marginTop: 8, marginBottom: 12, display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "#666" }}>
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
          {error && <div className="err">{error}</div>}
        </div>

        <div>
          <UploadPanel onDone={() => setDocVersion((v) => v + 1)} />
          <div style={{ height: 16 }} />
          {me.role === "admin" && (
            <>
              <ApprovalsPanel />
              <div style={{ height: 16 }} />
            </>
          )}
          <DocumentsPanel me={me} version={docVersion} />
          <div style={{ height: 16 }} />
          <TopUpPanel wallet={wallet} setWallet={setWallet} onCredited={setCredits} />
        </div>
      </div>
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
function UploadPanel({ onDone }: { onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [visibility, setVisibility] = useState("private");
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
        </select>
      </div>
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
  const [amount, setAmount] = useState(1);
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
      setMsg(`⚠️ ${e.message}`);
    } finally {
      setBusy("");
    }
  }
  async function pay() {
    setBusy("pay");
    setMsg("");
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
      setMsg(`+${res.credits_added} credits from ${res.amount_usdc} USDC ✓`);
      await updateBalance(wallet);
    } catch (e: any) {
      setMsg(`⚠️ ${e.message}`);
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="panel">
      <h3>Top up credits · Avalanche</h3>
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
          <div className="field" style={{ marginTop: 10 }}>
            <label>Amount (USDC) — 100 credits each</label>
            <input type="text" value={amount} onChange={(e) => setAmount(Number(e.target.value) || 0)} />
          </div>
          <div className="row">
            <button onClick={pay} disabled={busy !== "" || amount <= 0}>
              {busy === "pay" ? "Paying…" : `Pay ${amount} USDC`}
            </button>
            <button className="secondary" onClick={getTestUsdc} disabled={busy !== ""}>
              {busy === "faucet" ? "…" : "Get test USDC"}
            </button>
          </div>
        </>
      )}
      {msg && <div className={msg.startsWith("⚠️") ? "err" : "ok"}>{msg}</div>}
    </div>
  );
}

// ====================================================== DocumentsPanel ===
function DocumentsPanel({ me, version }: { me: Me; version: number }) {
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
      <h3>{isAdmin ? "Documents · governance" : "Documents"}</h3>
      {docs.length === 0 && <div className="hint">No documents you can see yet. Upload one above.</div>}
      {docs.map((d) => (
        <div className="doc" key={d.id}>
          <div>
            {d.source} <span className="tag">{d.visibility}</span>
            {d.is_personal && <span className="tag">personal</span>}
            {d.mine && <span className="tag">yours</span>}
            {isAdmin && !d.mine && <span className="tag">by {d.uploader}</span>}
          </div>
          {isAdmin && (
            <div className="row">
              {d.visibility !== "workspace" && (
                <button className="secondary" onClick={() => promote(d)}>
                  Promote
                </button>
              )}
              <button className="secondary" onClick={() => remove(d)}>
                Delete
              </button>
            </div>
          )}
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


// ======================================================= ApprovalsPanel ===
function ApprovalsPanel() {
  const [pending, setPending] = useState<{ id: number; name: string; email: string }[]>([]);
  const [busy, setBusy] = useState<number | null>(null);
  const [msg, setMsg] = useState("");

  async function load() {
    try {
      const list = await api.getPendingUsers();
      setPending(list);
    } catch (e: any) {
      console.error("Error loading pending users:", e);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function approve(id: number) {
    setBusy(id);
    setMsg("");
    try {
      await api.approveUser(id);
      setMsg("Colleague approved successfully ✓");
      await load();
    } catch (e: any) {
      setMsg(`⚠️ ${e.message}`);
    } finally {
      setBusy(null);
    }
  }

  async function reject(id: number) {
    setBusy(id);
    setMsg("");
    try {
      await api.rejectUser(id);
      setMsg("Colleague request rejected ✓");
      await load();
    } catch (e: any) {
      setMsg(`⚠️ ${e.message}`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="panel">
      <h3>Colleague Approvals</h3>
      {pending.length === 0 && (
        <div className="hint" style={{ padding: "4px 0" }}>No pending approvals. Your workspace is fully in sync!</div>
      )}
      {pending.map((p) => (
        <div className="doc" key={p.id} style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "stretch", padding: "10px 0" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <span style={{ fontWeight: 600 }}>{p.name}</span>
            <span style={{ fontSize: 11, color: "var(--muted)" }}>{p.email}</span>
          </div>
          <div className="row" style={{ justifyContent: "flex-end", marginTop: 4 }}>
            <button
              className="secondary"
              onClick={() => reject(p.id)}
              disabled={busy !== null}
              style={{ padding: "4px 10px", fontSize: 12, height: "auto" }}
            >
              Reject
            </button>
            <button
              onClick={() => approve(p.id)}
              disabled={busy !== null}
              style={{ padding: "4px 12px", fontSize: 12, height: "auto" }}
            >
              {busy === p.id ? "…" : "Approve"}
            </button>
          </div>
        </div>
      ))}
      {msg && <div className={msg.startsWith("⚠️") ? "err" : "ok"} style={{ marginTop: 8 }}>{msg}</div>}
    </div>
  );
}
