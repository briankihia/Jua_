import { useEffect, useState } from "react";
import "./Homepage.css";

export default function Homepage({ onShowAuth }: { onShowAuth: (mode: "login" | "signup") => void }) {
  const [streamText, setStreamText] = useState("");
  const [showCite, setShowCite] = useState(false);
  const [showSource, setShowSource] = useState(false);
  const [usdcAmount, setUsdcAmount] = useState(0);
  const [txStatus, setTxStatus] = useState("");
  const [txSuccess, setTxSuccess] = useState(false);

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
                <circle cx="9" cy="7" r="4"/>
                <path d="M2 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2"/>
                <circle cx="18" cy="7" r="3"/>
              </svg>
              <h3>Peer collaboration</h3>
              <p>When a coworker has searched something similar, Jua quietly suggests you compare notes.</p>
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

      <section id="wallet">
        <div className="wrap" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "40px", alignItems: "center" }}>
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
