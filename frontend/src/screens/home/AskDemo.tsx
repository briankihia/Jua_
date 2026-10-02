import { useCallback, useEffect, useRef, useState } from "react";
import { ThreadCanvas } from "@/components/Thread";
import { DEMOS } from "./content";

/**
 * The centrepiece: an answer types itself, then a thread is drawn from every
 * tied claim to the source it came from. Hovering either end lights both.
 */
export function AskDemo() {
  const bodyRef = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const timer = useRef<number | null>(null);

  const [active, setActive] = useState(0);
  const [typed, setTyped] = useState("");
  const [done, setDone] = useState(false);
  const [shown, setShown] = useState(false);
  const [hot, setHot] = useState<string | null>(null);

  const demo = DEMOS[active];

  const run = useCallback(
    (i: number) => {
      if (timer.current) window.clearInterval(timer.current);
      setActive(i);
      setDone(false);
      setShown(false);
      setHot(null);

      const text = DEMOS[i].seg.map((s) => s.t).join("");
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        setTyped(text);
        setDone(true);
        setShown(true);
        return;
      }

      setTyped("");
      let n = 0;
      timer.current = window.setInterval(() => {
        n += 2;
        setTyped(text.slice(0, n));
        if (n >= text.length) {
          if (timer.current) window.clearInterval(timer.current);
          setDone(true);
          window.setTimeout(() => setShown(true), 120);
        }
      }, 14);
    },
    [],
  );

  // Start once the section is actually in view.
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          window.setTimeout(() => run(0), 450);
          io.disconnect();
        }
      },
      { threshold: 0.3 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [run]);

  useEffect(() => () => {
    if (timer.current) window.clearInterval(timer.current);
  }, []);

  return (
    <section id="ask" ref={sectionRef} data-r data-node="Product">
      <div className="sec-head">
        <span className="idx">02</span>
        <span className="mono">The product</span>
      </div>
      <h2 className="big fade" style={{ maxWidth: "17ch", marginBottom: "clamp(2rem,5vw,3.5rem)" }}>
        Follow any answer <span className="it">back to where it came from.</span>
      </h2>

      <div className="chips fade d1" style={{ marginBottom: "1.2rem" }}>
        {DEMOS.map((d, i) => (
          <button key={d.q} type="button" className={`chip ${i === active ? "on" : ""}`.trim()} onClick={() => run(i)}>
            {d.q}
          </button>
        ))}
      </div>

      <div className="ask-shell fade d1">
        <div className="ask-bar">
          <span className="dot live" />
          <span className="dot" />
          <span className="dot" />
          <span className="mono-sm">jua / workspace · 1,284 documents indexed</span>
        </div>

        <div className="ask-body" ref={bodyRef}>
          {done && <ThreadCanvas containerRef={bodyRef} revision={`${active}:${shown}`} hot={hot} />}

          <p className="ask-q">{demo.q}</p>

          <p className="ask-a">
            {done ? (
              demo.seg.map((s, i) =>
                s.s === undefined ? (
                  <span key={i}>{s.t}</span>
                ) : (
                  <span
                    key={i}
                    className={`tied ${hot === String(s.s) ? "hot" : ""}`.trim()}
                    data-i={s.s}
                    onMouseEnter={() => setHot(String(s.s))}
                    onMouseLeave={() => setHot(null)}
                  >
                    {s.t}
                  </span>
                ),
              )
            ) : (
              <>
                {typed}
                <span className="caret" aria-hidden="true" />
              </>
            )}
          </p>

          <div className="srcs" style={{ marginTop: "3.2rem" }}>
            {done &&
              demo.src.map((s, i) => (
                <span
                  key={s}
                  className={`src ${shown ? "show" : ""} ${hot === String(i) ? "hot" : ""}`.trim()}
                  data-i={i}
                  style={{ transitionDelay: `${i * 130}ms` }}
                  onMouseEnter={() => setHot(String(i))}
                  onMouseLeave={() => setHot(null)}
                >
                  {s}
                </span>
              ))}
          </div>
        </div>
      </div>

      <p className="mono ask-caption fade d2">Hover a source to light the claim it answers for.</p>

      <p style={{ marginTop: "1.2rem", fontSize: ".88rem", color: "var(--muted)", maxWidth: "54ch", lineHeight: 1.7 }}>
        In the product each of those sources opens the document it names, at the section it cites.
      </p>
    </section>
  );
}
