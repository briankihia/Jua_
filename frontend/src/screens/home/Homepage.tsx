import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Card, Cards, Panel } from "@/components/Surface";
import { Tag } from "@/components/Table";
import { AskDemo } from "./AskDemo";
import { CONNECTORS, FAQ, FEATURES, PROBLEMS, STEPS } from "./content";
import "./home.css";

const NAV = [
  { href: "#problem", label: "Problem" },
  { href: "#ask", label: "Product" },
  { href: "#guardrail", label: "Guardrail" },
  { href: "#scope", label: "Scope" },
  { href: "#byoc", label: "Your cloud" },
  { href: "#features", label: "Capabilities" },
  { href: "#how", label: "How" },
  { href: "#connect", label: "Connect" },
  { href: "#credits", label: "Credits" },
  { href: "#faq", label: "Questions" },
];

const SCOPES = [
  {
    key: "workspace",
    label: "Entire workspace",
    docs: [
      ["Company_Travel_Policy.docx", "Workspace"],
      ["Onboarding_FAQ.md", "Workspace"],
      ["IT_Infrastructure_Spec.docx", "IT department"],
      ["my_private_notes.txt", "Private"],
    ],
    note: "Everything you are allowed to see, in one search.",
  },
  {
    key: "department",
    label: "My department",
    docs: [
      ["IT_Infrastructure_Spec.docx", "IT department"],
      ["AWS_Cloud_Security_Policy.md", "IT department"],
    ],
    note: "Only your department's documents. Everyone else's noise disappears.",
  },
  {
    key: "private",
    label: "My private space",
    docs: [["my_private_notes.txt", "Private"]],
    note: "Only what you uploaded privately. Nobody else can retrieve it.",
  },
] as const;

export default function Homepage() {
  const [ready, setReady] = useState(false);
  const [lit, setLit] = useState(false);
  const [menu, setMenu] = useState(false);
  const [stuck, setStuck] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [scope, setScope] = useState<string>("department");

  const railFill = useRef<HTMLDivElement>(null);
  const prog = useRef<HTMLDivElement>(null);
  const nodesRef = useRef<HTMLDivElement>(null);

  /* ---------- preloader ---------- */
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    requestAnimationFrame(() => setLit(true));
    const t = window.setTimeout(() => setReady(true), reduce ? 300 : 2100);
    return () => window.clearTimeout(t);
  }, []);

  /* ---------- scroll reveals ---------- */
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add("in");
            io.unobserve(e.target);
          }
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -8% 0px" },
    );
    document.querySelectorAll("[data-r]").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [ready]);

  /* ---------- rail + progress ---------- */
  useEffect(() => {
    const sections = Array.from(document.querySelectorAll<HTMLElement>("[data-node]"));
    const nodes = Array.from(nodesRef.current?.children ?? []) as HTMLElement[];

    const place = () => {
      const H = document.documentElement.scrollHeight;
      sections.forEach((s, i) => {
        if (!nodes[i]) return;
        nodes[i].style.top = `${((s.getBoundingClientRect().top + window.scrollY) / H) * 100}%`;
      });
    };

    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        const p = max > 0 ? window.scrollY / max : 0;
        if (prog.current) prog.current.style.width = `${p * 100}%`;
        if (railFill.current) railFill.current.style.height = `${p * 100}%`;
        setStuck(window.scrollY > 24);

        const mid = window.scrollY + window.innerHeight * 0.4;
        sections.forEach((s, i) => {
          const top = s.getBoundingClientRect().top + window.scrollY;
          nodes[i]?.classList.toggle("on", mid >= top);
        });
        ticking = false;
      });
    };

    place();
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", () => {
      place();
      onScroll();
    });
    return () => window.removeEventListener("scroll", onScroll);
  }, [ready]);

  const active = SCOPES.find((s) => s.key === scope) ?? SCOPES[1];

  return (
    <div className="home">
      <div className="weave" aria-hidden="true" />

      <div className={`pre ${lit ? "lit" : ""} ${ready ? "done" : ""}`.trim()} aria-hidden={ready}>
        <div>
          <svg className="pre-svg" viewBox="0 0 420 70" aria-hidden="true">
            <path d="M10,60 C120,60 120,12 210,12 C300,12 300,60 410,60" />
          </svg>
          <div className="pre-word">Jua</div>
          <div className="pre-sub mono">Kiswahili · to know</div>
        </div>
      </div>

      <div className="prog" ref={prog} />
      <div className="rail" aria-hidden="true">
        <div className="rail-track" />
        <div className="rail-fill" ref={railFill} />
        <div ref={nodesRef}>
          {["Know", "Problem", "Product", "Guardrail", "Scope", "Your cloud", "How", "Credits"].map((n) => (
            <div className="rnode" key={n}>
              <em>{n}</em>
            </div>
          ))}
        </div>
      </div>

      <nav className={stuck ? "stuck" : ""}>
        <a href="#top" className="brand">
          Jua<sup>001</sup>
        </a>
        <ul className="nav-links">
          {NAV.slice(0, 6).map((n) => (
            <li key={n.href}>
              <a href={n.href}>{n.label}</a>
            </li>
          ))}
        </ul>
        <div className="nav-right">
          <Link to="/login" className="nav-cta">
            Sign in
          </Link>
          <button
            type="button"
            className="nav-burger"
            aria-label="Open menu"
            aria-expanded={menu}
            onClick={() => setMenu(true)}
          >
            <i />
            <i />
            <i />
          </button>
        </div>
      </nav>

      {menu && (
        <div className="nav-sheet" role="dialog" aria-label="Menu">
          <button
            type="button"
            className="mono"
            style={{ textAlign: "left", padding: ".5rem 0", marginBottom: "1rem" }}
            onClick={() => setMenu(false)}
          >
            Close
          </button>
          {NAV.map((n) => (
            <a key={n.href} href={n.href} onClick={() => setMenu(false)}>
              {n.label}
            </a>
          ))}
          <Link to="/login" onClick={() => setMenu(false)}>
            Sign in
          </Link>
        </div>
      )}

      <main id="top">
        {/* ---------------- HERO ---------------- */}
        <section className={`hero ${ready ? "in" : ""}`.trim()} data-r data-node="Know">
          <div className="hero-top">
            <div className="mono fade">Knowledge engine · Nairobi &amp; Leeds</div>
          </div>
          <h1>
            <span className="line-mask">
              <span>Ask your</span>
            </span>
            <span className="line-mask d1">
              <span>organisation</span>
            </span>
            <span className="line-mask d2">
              <span>
                <em>anything.</em>
              </span>
            </span>
          </h1>
          <div className="hero-foot">
            <p className="fade d3">
              <span className="gloss">
                <span className="tie" />
                <span className="mono" style={{ color: "var(--acc-2)" }}>
                  Jua — to know
                </span>
              </span>
              <br />
              Not a chatbot that sounds right. Every answer arrives holding the document it came
              from — and none of those documents ever leave your cloud.
            </p>
            <div className="hero-actions fade d4">
              <Link to="/signup" className="btn">
                Create an account
              </Link>
              <a href="#ask" className="btn-quiet">
                See it answer something
              </a>
            </div>
          </div>
        </section>

        <div className="marq">
          <div className="marq-track">
            <span>
              Traceable answers <b>✦</b> Tied to source <b>✦</b> Your cloud, not ours <b>✦</b> MCP native{" "}
              <b>✦</b>&nbsp;
            </span>
            <span>
              Traceable answers <b>✦</b> Tied to source <b>✦</b> Your cloud, not ours <b>✦</b> MCP native{" "}
              <b>✦</b>&nbsp;
            </span>
          </div>
        </div>

        {/* ---------------- PROBLEM ---------------- */}
        <section id="problem" data-r data-node="Problem">
          <div className="split">
            <div className="sticky-col">
              <div className="sec-head">
                <span className="idx">01</span>
                <span className="mono">Where knowing breaks</span>
              </div>
              <h2 className="big">
                <span className="line-mask">
                  <span>Your company</span>
                </span>
                <span className="line-mask d1">
                  <span>already knows</span>
                </span>
                <span className="line-mask d2">
                  <span className="it">the answer.</span>
                </span>
              </h2>
            </div>
            <div>
              {PROBLEMS.map((p, i) => (
                <div key={p.n} className={`prob fade ${i === 2 ? "hot" : ""} ${i ? `d${i}` : ""}`.trim()}>
                  <div className="n">{p.n}</div>
                  <h3>{p.h}</h3>
                  <p>{p.p}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------- THE PRODUCT ---------------- */}
        <AskDemo />

        {/* ---------------- GUARDRAIL ---------------- */}
        <section id="guardrail" data-r data-node="Guardrail">
          <div className="sec-head">
            <span className="idx">03</span>
            <span className="mono">The guardrail</span>
          </div>
          <h2 className="big fade" style={{ maxWidth: "20ch", marginBottom: "clamp(2rem,5vw,3rem)" }}>
            Most tools would rather guess <span className="it">than admit they don't know.</span>
          </h2>

          <div className="gr-grid">
            <div className="gr-pane fade d1">
              <Tag tone="err">A general assistant</Tag>
              <p className="gr-q">What's our parental leave policy in Singapore?</p>
              <p className="gr-a">
                Singapore's parental leave entitlement is typically{" "}
                <span className="fab">12–16 weeks</span>, and most companies top this up to{" "}
                <span className="fab">full pay for the first 8 weeks</span>. Your policy likely follows
                this structure.
              </p>
            </div>

            <div className="gr-pane good fade d2">
              <Tag tone="acc">Jua</Tag>
              <p className="gr-q">What's our parental leave policy in Singapore?</p>
              <p className="gr-a">
                I don't have anything about that in the knowledge base. The closest match is{" "}
                <span className="tied">Global Benefits Overview.docx</span>, which doesn't break out
                Singapore specifically — want me to flag this for HR to upload?
              </p>
            </div>
          </div>

          <p className="mono fade d3" style={{ marginTop: "1.2rem" }}>
            Below the relevance threshold, no credit is spent and no answer is invented.
          </p>
        </section>

        {/* ---------------- SCOPE ---------------- */}
        <section id="scope" data-r data-node="Scope">
          <div className="sec-head">
            <span className="idx">04</span>
            <span className="mono">Departments</span>
          </div>
          <h2 className="big fade" style={{ maxWidth: "20ch", marginBottom: "clamp(2rem,5vw,3rem)" }}>
            Search scoped to your team. <span className="it">Governed by department.</span>
          </h2>

          <div className="fade d1">
            <div className="scope-tabs" role="tablist" aria-label="Search scope">
              {SCOPES.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  role="tab"
                  aria-selected={scope === s.key}
                  className={`chip ${scope === s.key ? "on" : ""}`.trim()}
                  onClick={() => setScope(s.key)}
                >
                  {s.label}
                </button>
              ))}
            </div>

            <div className="scope-box">
              <span className="mono-sm" style={{ display: "block", marginBottom: ".9rem" }}>
                Retrievable in this scope
              </span>
              {active.docs.map(([name, where]) => (
                <div className="doc-row" key={name}>
                  <span>{name}</span>
                  <span className="f">{where}</span>
                </div>
              ))}
              <p style={{ margin: "1.2rem 0 0", fontSize: ".88rem", color: "var(--muted)", lineHeight: 1.6 }}>
                {active.note}
              </p>
            </div>
          </div>

          <p className="mono fade d2" style={{ marginTop: "1.2rem" }}>
            Enforced at the retrieval layer, not in the interface.
          </p>
        </section>

        {/* ---------------- BYOC ---------------- */}
        <section id="byoc" data-r data-node="Your cloud">
          <div className="sec-head">
            <span className="idx">05</span>
            <span className="mono">Bring your own cloud</span>
          </div>
          <h2 className="big fade" style={{ maxWidth: "20ch", marginBottom: "clamp(2rem,5vw,3rem)" }}>
            The software comes to your data. <span className="it">Your data never leaves.</span>
          </h2>

          <div className="byoc-grid">
            <div className="vault fade d1">
              <svg className="vault-border" preserveAspectRatio="none" aria-hidden="true">
                <rect x="1" y="1" width="99%" height="99%" rx="3" />
              </svg>
              <div className="vault-in">
                <div className="mono" style={{ color: "var(--acc)" }}>
                  Inside your cloud account
                </div>
                <h3 style={{ fontSize: "1rem", fontWeight: 500, margin: ".7rem 0 0" }}>
                  The threads run in here. They don't run out.
                </h3>
                <div className="assets">
                  <div className="asset">
                    <span>01</span>Your documents
                  </div>
                  <div className="asset">
                    <span>02</span>Vector index &amp; embeddings
                  </div>
                  <div className="asset">
                    <span>03</span>Model calls
                  </div>
                  <div className="asset">
                    <span>04</span>Keys, IAM, audit logs, region
                  </div>
                </div>
              </div>
            </div>

            <Panel className="fade d2">
              <div className="mono">What Jua ships in</div>
              <h3 style={{ fontSize: "1rem", fontWeight: 500, margin: ".7rem 0 1.3rem" }}>
                We send software, not storage.
              </h3>
              <ul className="feed">
                <li>The application and interface</li>
                <li>The MCP connector layer</li>
                <li>Version updates, pushed to you</li>
                <li>Support and tuning</li>
              </ul>
            </Panel>
          </div>

          <p className="byoc-note fade d3">We don't hold your data. That's the product.</p>

          <div className="byoc-grid" style={{ marginTop: "var(--sec-gap)" }}>
            <Panel className="fade d3">
              <div className="mono">Conversations</div>
              <h3 style={{ fontSize: "1rem", fontWeight: 500, margin: ".7rem 0 0" }}>
                Chat exports stay between the people who had them.
              </h3>
              <div className="redact" aria-hidden="true">
                <i style={{ width: "88%" }} />
                <i style={{ width: "64%" }} />
                <i style={{ width: "79%" }} />
              </div>
              <p className="nudge">
                This came up in a conversation between Kyle and Felicity. Want to talk to them directly?
              </p>
            </Panel>
          </div>
        </section>

        {/* ---------------- FEATURES ---------------- */}
        <section id="features" data-r>
          <div className="sec-head">
            <span className="idx">06</span>
            <span className="mono">What it does</span>
          </div>
          <h2 className="big fade" style={{ maxWidth: "20ch" }}>
            One brain, every document, <span className="it">always accountable.</span>
          </h2>
          <p className="sec-sub fade d1" style={{ marginTop: "1.2rem" }}>
            Policies, onboarding guides, reports, lead forms and form submissions — indexed with strict
            department visibility and cited answers.
          </p>

          <div className="fade d2">
            <Cards>
              {FEATURES.map((f) => (
                <Card key={f.h} glyph={f.g} title={f.h} description={f.p} />
              ))}
            </Cards>
          </div>
        </section>

        {/* ---------------- HOW ---------------- */}
        <section id="how" data-r data-node="How">
          <div className="sec-head">
            <span className="idx">07</span>
            <span className="mono">How it works</span>
          </div>
          <div className="steps">
            <div className="steps-fill" />
            {STEPS.map((s, i) => (
              <div key={s.n} className={`step fade ${i ? `d${i}` : ""}`.trim()}>
                <div className="num">{s.n}</div>
                <h4>{s.h}</h4>
                <p>{s.p}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ---------------- CONNECT ---------------- */}
        <section id="connect" data-r>
          <div className="sec-head">
            <span className="idx">08</span>
            <span className="mono">Connect</span>
          </div>
          <h2 className="big fade" style={{ maxWidth: "22ch" }}>
            Anything that speaks the protocol <span className="it">becomes a source.</span>
          </h2>
          <p className="sec-sub fade d1" style={{ marginTop: "1.2rem" }}>
            Jua is built on the Model Context Protocol, so connecting a system is configuration rather
            than a custom integration.
          </p>
          <div className="fade d2">
            <Cards>
              {CONNECTORS.map((c) => (
                <Card key={c.h} glyph={c.g} title={c.h} description={c.p} />
              ))}
            </Cards>
          </div>
        </section>

        {/* ---------------- CREDITS ---------------- */}
        <section id="credits" data-r data-node="Credits">
          <div className="sec-head">
            <span className="idx">09</span>
            <span className="mono">Credits</span>
          </div>
          <h2 className="big fade" style={{ maxWidth: "22ch", marginBottom: "clamp(2rem,5vw,3rem)" }}>
            Pay for answers given. <span className="it">Nothing else.</span>
          </h2>

          <div className="figures fade d1">
            <div className="figure">
              <span className="val">1</span>
              <span className="unit">Credit per grounded answer</span>
            </div>
            <div className="figure">
              <span className="val">0</span>
              <span className="unit">Credits when Jua says it doesn't know</span>
            </div>
            <div className="figure">
              <span className="val">USDC</span>
              <span className="unit">Settled on Avalanche Fuji</span>
            </div>
          </div>

          <p className="fade d2" style={{ marginTop: "1.6rem", fontSize: ".92rem", color: "var(--muted)", maxWidth: "54ch", lineHeight: 1.7 }}>
            Usage is metered in credits and topped up with USDC. Each transfer is verified on chain
            before credits land, and replays are rejected. No card on file, no lock-in contract.
          </p>
        </section>

        {/* ---------------- FAQ ---------------- */}
        <section id="faq" data-r>
          <div className="sec-head">
            <span className="idx">10</span>
            <span className="mono">Questions</span>
          </div>
          <h2 className="big fade" style={{ maxWidth: "20ch", marginBottom: "clamp(2rem,5vw,3rem)" }}>
            The things people ask <span className="it">before they sign.</span>
          </h2>

          <div className="faq fade d1">
            {FAQ.map((f, i) => (
              <div key={f.q} className={`faq-item ${openFaq === i ? "on" : ""}`.trim()}>
                <button
                  type="button"
                  className="faq-q"
                  aria-expanded={openFaq === i}
                  onClick={() => setOpenFaq(openFaq === i ? null : i)}
                >
                  <span>{f.q}</span>
                  <span className="faq-mark" aria-hidden="true" />
                </button>
                <div className="faq-a">
                  {f.a.map((p) => (
                    <p key={p}>{p}</p>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer data-r>
        <h2 className="foot-word">Know</h2>
        <div className="foot-rows">
          <div>
            <div className="mono" style={{ marginBottom: ".8rem" }}>
              Start a pilot
            </div>
            <a href="mailto:hello@jua.africa" className="foot-mail">
              hello@jua.africa
            </a>
          </div>
          <div className="row" style={{ gap: ".7rem" }}>
            <Link to="/signup" className="btn">
              Create an account
            </Link>
            <Link to="/login" className="btn-quiet">
              Sign in
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
