import type { ReactNode } from "react";

/**
 * Collection table (§7-B). Always inside a horizontal scroll wrapper so the
 * table scrolls rather than the page. Mono uppercase headers, --line under
 * the head, --line-2 between rows, row hover fills --ink-2.
 */
export function Table({ head, children }: { head: ReactNode[]; children: ReactNode }) {
  return (
    <div className="tbl-scroll">
      <table className="tbl">
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** Key/value block (§7-D): label left muted, value right mono. */
export function KeyValue({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <div className="kv">
      {rows.map(([k, v], i) => (
        <div key={i}>
          <span>{k}</span>
          <span>{v}</span>
        </div>
      ))}
    </div>
  );
}

export type TagTone = "ok" | "acc" | "err" | "muted";

/**
 * Tag (§8). Only --ok, --acc, --err or --muted — nothing else is coloured.
 * The word carries the meaning; colour never does on its own (§11).
 */
export function Tag({ tone = "muted", children }: { tone?: TagTone; children: ReactNode }) {
  return <span className={`tag ${tone === "muted" ? "" : tone}`.trim()}>{children}</span>;
}

/** Status indicator. Always paired with a word. */
export function Led({ tone = "muted" }: { tone?: TagTone }) {
  return <span className={`led ${tone === "muted" ? "" : tone}`.trim()} aria-hidden="true" />;
}
