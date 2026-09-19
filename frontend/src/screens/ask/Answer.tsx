import { useEffect, useRef, useState } from "react";
import { ThreadCanvas } from "@/components/Thread";
import type { Source } from "@/types";

type Seg = { text: string; cite?: string };

/**
 * The model cites inline as [1], [2]. Split the answer on those markers and
 * tie the clause in front of each one back to its source, so the thread has
 * something real to connect (§5).
 */
function segment(content: string): Seg[] {
  const out: Seg[] = [];
  const re = /\[(\d+)\]/g;
  let cursor = 0;
  let m: RegExpExecArray | null;

  while ((m = re.exec(content))) {
    const chunk = content.slice(cursor, m.index);
    // The claim is the trailing clause: everything after the last sentence break.
    const brk = Math.max(chunk.lastIndexOf(". "), chunk.lastIndexOf("\n"), chunk.lastIndexOf("? "), chunk.lastIndexOf("! "));
    const plain = brk >= 0 ? chunk.slice(0, brk + 1) : "";
    const claim = brk >= 0 ? chunk.slice(brk + 1) : chunk;

    if (plain) out.push({ text: plain });
    if (claim.trim()) out.push({ text: claim, cite: m[1] });
    else if (claim) out.push({ text: claim });

    cursor = m.index + m[0].length;
  }
  const tail = content.slice(cursor);
  if (tail) out.push({ text: tail });
  return out;
}

export function Answer({
  content,
  sources,
  streaming,
  elapsed,
  onCopy,
}: {
  content: string;
  sources?: Source[];
  streaming: boolean;
  elapsed?: string;
  onCopy: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [hot, setHot] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [shown, setShown] = useState(false);

  const done = !streaming && !!sources?.length;
  const segs = done ? segment(content) : null;

  // Stagger the source chips in, then let the thread draw (§10: max four).
  useEffect(() => {
    if (!done) {
      setShown(false);
      return;
    }
    const t = setTimeout(() => setShown(true), 90);
    return () => clearTimeout(t);
  }, [done]);

  const openSource = sources?.find((s) => String(s.n) === open);

  return (
    <div className="answer" ref={panelRef}>
      {done && <ThreadCanvas containerRef={panelRef} revision={`${content.length}:${shown}`} hot={hot} />}

      <div className="a-head">
        <span className="mono-sm" style={{ color: "var(--acc)" }}>
          Answer
        </span>
        {sources && sources.length > 0 && (
          <span className="mono-sm">
            · {sources.length} {sources.length === 1 ? "source" : "sources"}
            {elapsed ? ` · ${elapsed}` : ""}
          </span>
        )}
      </div>

      <p className="a-body">
        {segs
          ? segs.map((s, i) =>
              s.cite ? (
                <span
                  key={i}
                  className={`tied ${hot === s.cite ? "hot" : ""}`.trim()}
                  data-i={s.cite}
                  role="button"
                  tabIndex={0}
                  onMouseEnter={() => setHot(s.cite!)}
                  onMouseLeave={() => setHot(null)}
                  onFocus={() => setHot(s.cite!)}
                  onBlur={() => setHot(null)}
                  onClick={() => setOpen(s.cite!)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setOpen(s.cite!);
                    }
                  }}
                >
                  {s.text}
                  <span className="cite">[{s.cite}]</span>
                </span>
              ) : (
                <span key={i}>{s.text}</span>
              ),
            )
          : content}
        {streaming && <span className="caret" aria-hidden="true" />}
      </p>

      {sources && sources.length > 0 && (
        <div className="srcs a-srcs">
          {sources.map((s, i) => (
            <button
              key={s.n}
              type="button"
              className={`src ${shown ? "show" : ""} ${hot === String(s.n) ? "hot" : ""}`.trim()}
              data-i={s.n}
              style={{ transitionDelay: `${i * 120}ms` }}
              onMouseEnter={() => setHot(String(s.n))}
              onMouseLeave={() => setHot(null)}
              onClick={() => setOpen(open === String(s.n) ? null : String(s.n))}
              aria-expanded={open === String(s.n)}
            >
              [{s.n}] {s.source}
              {s.loc ? ` · ${s.loc}` : ""}
            </button>
          ))}
        </div>
      )}

      {openSource && (
        <div className="a-snippet">
          <span className="mono-sm" style={{ display: "block", marginBottom: ".4rem" }}>
            {openSource.source}
            {openSource.loc ? ` · ${openSource.loc}` : ""}
          </span>
          {openSource.snippet}
        </div>
      )}

      {done && (
        <div className="a-foot">
          <button type="button" onClick={onCopy}>
            Copy
          </button>
          <button type="button" onClick={() => setOpen(open ? null : String(sources![0].n))}>
            {open ? "Hide source" : "Open source"}
          </button>
        </div>
      )}
    </div>
  );
}
