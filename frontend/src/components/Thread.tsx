import { useCallback, useEffect, useState } from "react";
import type { CSSProperties, RefObject } from "react";

type Path = { i: string; d: string; len: number };

/**
 * The thread (§5). A 1px amber line tying a claim to the source it came
 * from, drawn with stroke-dasharray / stroke-dashoffset over --t-slow.
 *
 * It measures every `.tied[data-i]` and its matching `.src[data-i]` inside
 * the container and draws a curve between them. Every line drawn here is
 * clickable through to its evidence at the call site — a line you can't
 * follow is ornament, and ornament is the one thing this product can't
 * afford.
 */
export function ThreadCanvas({
  containerRef,
  /** Bump to force a re-measure — e.g. when an answer finishes typing. */
  revision,
  hot,
}: {
  containerRef: RefObject<HTMLElement | null>;
  revision: unknown;
  hot: string | null;
}) {
  const [paths, setPaths] = useState<Path[]>([]);
  const [box, setBox] = useState({ w: 0, h: 0 });

  const measure = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const b = el.getBoundingClientRect();
    const next: Path[] = [];

    el.querySelectorAll<HTMLElement>(".tied[data-i]").forEach((claim) => {
      const i = claim.dataset.i;
      if (i == null) return;
      const src = el.querySelector<HTMLElement>(`.src[data-i="${i}"]`);
      if (!src) return;

      const a = claim.getBoundingClientRect();
      const s = src.getBoundingClientRect();
      const x1 = a.left - b.left + a.width / 2;
      const y1 = a.bottom - b.top + 2;
      const x2 = s.left - b.left + s.width / 2;
      const y2 = s.top - b.top - 2;
      const my = (y1 + y2) / 2;

      next.push({
        i,
        d: `M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}`,
        len: Math.hypot(x2 - x1, y2 - y1) + Math.abs(y2 - y1),
      });
    });

    setBox({ w: b.width, h: b.height });
    setPaths(next);
  }, [containerRef]);

  useEffect(() => {
    const t = setTimeout(measure, 40);
    return () => clearTimeout(t);
  }, [measure, revision]);

  useEffect(() => {
    let frame = 0;
    const onResize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      cancelAnimationFrame(frame);
    };
  }, [measure]);

  if (!paths.length) return null;

  const reduce =
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  return (
    <svg
      className="thread-svg"
      viewBox={`0 0 ${box.w} ${box.h}`}
      width={box.w}
      height={box.h}
      aria-hidden="true"
    >
      {paths.map((p, n) => (
        <path
          key={p.i}
          d={p.d}
          className={hot === p.i ? "hot" : undefined}
          style={
            reduce
              ? undefined
              : ({
                  ["--len"]: `${p.len * 1.6}`,
                  strokeDasharray: "var(--len)",
                  animation: `thread-draw var(--t-slow) var(--ease) ${n * 0.1}s both`,
                } as CSSProperties)
          }
        />
      ))}
    </svg>
  );
}
