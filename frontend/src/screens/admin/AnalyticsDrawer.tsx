import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/Button";
import { Panel } from "@/components/Surface";
import { Table } from "@/components/Table";
import { Empty, ErrorBox, Skeleton } from "@/components/States";
import { countOf, when } from "@/types";
import "./analytics.css";

type Point = { date: string; count: number };
type Analytics = {
  workspace_name: string;
  total_queries: number;
  active_users_count: number;
  total_users_count: number;
  doc_count: number;
  total_deposits_usdc: number;
  queries_over_time: Point[];
  top_queries: { id: number; question: string; user_name: string; created_at: string }[];
  top_documents: { source: string; count: number }[];
  user_stats: { id: number; name: string; email: string; role: string; queries: number }[];
  audit_logs: { type: string; detail: string; user_name: string; created_at: string }[];
};

/** One line, no axes furniture beyond the dates. A single sparkline at most (§7-G). */
function Spark({ points }: { points: Point[] }) {
  if (points.length < 2) return null;
  const W = 600;
  const H = 100;
  const max = Math.max(...points.map((p) => p.count), 1);
  const step = W / (points.length - 1);
  const xy = points.map((p, i) => [i * step, H - (p.count / max) * H] as const);
  const d = xy.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x},${y}`).join(" ");

  return (
    <svg className="spark" viewBox={`0 0 ${W} ${H + 18}`} role="img" aria-label="Answers per day">
      <path className="base" d={`M0,${H} L${W},${H}`} />
      <path d={d} />
      {xy.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={1.6} />
      ))}
      {points.map((p, i) => (
        <text key={i} x={i * step} y={H + 12}>
          {p.date.slice(5)}
        </text>
      ))}
    </svg>
  );
}

export function AnalyticsDrawer({
  workspaceId,
  onClose,
}: {
  /** Omitted for your own workspace; supplied by the super-admin screen. */
  workspaceId?: number;
  onClose: () => void;
}) {
  const [data, setData] = useState<Analytics | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    setError("");
    const req =
      workspaceId != null
        ? api.superAdmin.getWorkspaceAnalytics(workspaceId)
        : api.getOwnWorkspaceAnalytics();
    req.then(setData).catch((e: Error) => setError(e.message));
  }, [workspaceId]);

  useEffect(load, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="drawer-scrim" onClick={onClose} role="presentation">
      <div className="drawer" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Workspace analytics">
        <div className="row-between" style={{ marginBottom: "var(--sec-gap)" }}>
          <div>
            <span className="frame-eyebrow">Governance · Ledger</span>
            <h2 className="frame-title" style={{ fontSize: "clamp(1.5rem,3.4vw,2.2rem)" }}>
              {data?.workspace_name ?? "Analytics"}
            </h2>
          </div>
          <Button variant="quiet" onClick={onClose}>
            Close
          </Button>
        </div>

        {error && <ErrorBox onRetry={load}>{error}</ErrorBox>}

        {!data && !error && (
          <div className="skel-stack">
            <Skeleton h={90} />
            <Skeleton h={140} />
            <Skeleton h={200} />
          </div>
        )}

        {data && (
          <>
            <div className="figures">
              <div className="figure">
                <span className="val">{data.total_queries.toLocaleString()}</span>
                <span className="unit">Answers given</span>
              </div>
              <div className="figure">
                <span className="val">{data.doc_count.toLocaleString()}</span>
                <span className="unit">Documents indexed</span>
              </div>
              <div className="figure">
                <span className="val">
                  {data.active_users_count}
                  <span style={{ fontSize: "1rem", color: "var(--muted)" }}>/{data.total_users_count}</span>
                </span>
                <span className="unit">People asking</span>
              </div>
            </div>

            {data.queries_over_time.length > 1 && (
              <div style={{ marginTop: "var(--sec-gap)" }}>
                <h3 className="sec-title">Answers per day</h3>
                <Panel>
                  <Spark points={data.queries_over_time} />
                </Panel>
              </div>
            )}

            <div style={{ marginTop: "var(--sec-gap)" }}>
              <h3 className="sec-title">Most cited documents</h3>
              {data.top_documents.length === 0 ? (
                <Empty line="Nothing has been cited yet." why="Documents appear here once answers start drawing on them." />
              ) : (
                <Table head={["Document", "Times cited"]}>
                  {data.top_documents.map((d) => (
                    <tr key={d.source}>
                      <td>{d.source}</td>
                      <td className="num">{d.count.toLocaleString()}</td>
                    </tr>
                  ))}
                </Table>
              )}
            </div>

            <div style={{ marginTop: "var(--sec-gap)" }}>
              <h3 className="sec-title">Who is asking</h3>
              <Table head={["Name", "Role", "Answers"]}>
                {data.user_stats.map((u) => (
                  <tr key={u.id}>
                    <td>{u.name}</td>
                    <td className="f">{u.role.replace("_", " ")}</td>
                    <td className="num">{u.queries.toLocaleString()}</td>
                  </tr>
                ))}
              </Table>
            </div>

            <div style={{ marginTop: "var(--sec-gap)" }}>
              <h3 className="sec-title">Recent questions</h3>
              {data.top_queries.length === 0 ? (
                <Empty line="No questions yet." why="The most recent questions show here as people ask them." />
              ) : (
                <div className="stack">
                  {data.top_queries.slice(0, 10).map((q) => (
                    <div key={q.id} style={{ borderBottom: "1px solid var(--line-2)", paddingBottom: ".7rem" }}>
                      <p style={{ margin: "0 0 .3rem", fontSize: ".88rem", color: "rgba(244,241,234,.85)" }}>
                        {q.question}
                      </p>
                      <span className="mono-sm">
                        {q.user_name} · {when(q.created_at)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ marginTop: "var(--sec-gap)" }}>
              <h3 className="sec-title">Audit trail</h3>
              <p className="mono-sm" style={{ marginBottom: ".8rem" }}>
                {countOf(data.audit_logs.length, "event")}
              </p>
              <div className="stack">
                {data.audit_logs.slice(0, 20).map((a, i) => (
                  <div key={i} style={{ borderBottom: "1px solid var(--line-2)", paddingBottom: ".7rem" }}>
                    <p style={{ margin: "0 0 .3rem", fontSize: ".86rem", color: "rgba(244,241,234,.8)" }}>{a.detail}</p>
                    <span className="mono-sm">
                      {a.user_name} · {when(a.created_at)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
