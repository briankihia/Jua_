import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { PageFrame } from "@/components/PageFrame";
import { Panel } from "@/components/Surface";
import { KeyValue, Tag } from "@/components/Table";
import { Button } from "@/components/Button";
import { Empty, ErrorBox, Skeleton } from "@/components/States";
import { countOf } from "@/types";
import type { GraphLink, GraphNode } from "@/types";
import { useForceLayout } from "./useForceLayout";
import "./graph.css";

type Load = "loading" | "ready" | "failed";

/** Node form carries the scope. Colour never carries it alone (§11). */
const SHAPE: Record<string, string> = {
  workspace: "fill",
  department: "ring",
  management: "ring-bone",
  private: "ring-dash",
};

const EDGE: Record<string, string> = {
  WIKI_LINK: "wiki",
  ENTITY_COREF: "coref",
  SIMILAR_TO: "similar",
};

const EDGE_LABEL: Record<string, string> = {
  wiki: "Linked in text",
  coref: "Shared entity",
  similar: "Semantically close",
};

export default function GraphScreen() {
  const navigate = useNavigate();

  const [nodes, setNodes] = useState<GraphNode[]>([]);
  const [links, setLinks] = useState<GraphLink[]>([]);
  const [state, setState] = useState<Load>("loading");
  const [error, setError] = useState("");
  const [hot, setHot] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);

  const load = useCallback(() => {
    setState("loading");
    api
      .graph()
      .then((data: { nodes: GraphNode[]; links: GraphLink[] }) => {
        setNodes(data.nodes ?? []);
        setLinks(data.links ?? []);
        setState("ready");
      })
      .catch((e: Error) => {
        setError(e.message);
        setState("failed");
      });
  }, []);

  useEffect(load, [load]);

  const { placed, width, height } = useForceLayout(nodes, links);
  const byId = useMemo(() => new Map(placed.map((n) => [n.id, n])), [placed]);

  const focus = hot ?? selected;
  const neighbours = useMemo(() => {
    if (focus == null) return new Set<number>();
    const s = new Set<number>();
    for (const l of links) {
      if (l.source === focus) s.add(l.target);
      if (l.target === focus) s.add(l.source);
    }
    return s;
  }, [focus, links]);

  const selectedNode = selected != null ? byId.get(selected) : undefined;
  const selectedLinks = useMemo(
    () => (selected == null ? [] : links.filter((l) => l.source === selected || l.target === selected)),
    [selected, links],
  );

  return (
    <>
      <PageFrame
        eyebrow="Knowledge"
        title="Knowledge graph"
        lede={
          state === "ready"
            ? `${countOf(nodes.length, "document")} · ${countOf(links.length, "connection")} between them`
            : "How your documents reference one another."
        }
      />

      {state === "failed" && <ErrorBox onRetry={load}>{error}</ErrorBox>}

      {state === "loading" && <Skeleton h={460} />}

      {state === "ready" && nodes.length === 0 && (
        <Empty
          line="There's nothing to map yet."
          why="The graph draws the references between your documents. It appears once there are documents to connect."
          action={<Button onClick={() => navigate("/library")}>Go to the library</Button>}
        />
      )}

      {state === "ready" && nodes.length > 0 && (
        <div className="graph-grid">
          <div className="graph-wrap">
            <svg
              className="graph-svg"
              viewBox={`0 0 ${width} ${height}`}
              role="img"
              aria-label={`${nodes.length} documents and ${links.length} connections`}
            >
              {links.map((l, i) => {
                const s = byId.get(l.source);
                const t = byId.get(l.target);
                if (!s || !t) return null;
                const kind = EDGE[l.relation_type ?? "WIKI_LINK"] ?? "wiki";
                const isHot = focus != null && (l.source === focus || l.target === focus);
                const isDim = focus != null && !isHot;
                return (
                  <line
                    key={i}
                    className={`gedge ${kind} ${isHot ? "hot" : ""} ${isDim ? "dim" : ""}`.trim()}
                    x1={s.x}
                    y1={s.y}
                    x2={t.x}
                    y2={t.y}
                  >
                    <title>{l.provenance || EDGE_LABEL[kind]}</title>
                  </line>
                );
              })}

              {placed.map((n) => {
                const isFocus = focus === n.id;
                const isNeighbour = neighbours.has(n.id);
                const isDim = focus != null && !isFocus && !isNeighbour;
                return (
                  <g
                    key={n.id}
                    className={`gnode ${isDim ? "dim" : ""}`.trim()}
                    transform={`translate(${n.x},${n.y})`}
                    onMouseEnter={() => setHot(n.id)}
                    onMouseLeave={() => setHot(null)}
                    onClick={() => setSelected(selected === n.id ? null : n.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelected(selected === n.id ? null : n.id);
                      }
                    }}
                  >
                    <title>{`${n.label} — ${n.visibility}${n.department_name ? ` · ${n.department_name}` : ""}`}</title>
                    <circle className={SHAPE[n.visibility] ?? "ring"} r={isFocus ? 9 : 6.5} />
                    <text y={-12}>{n.label.length > 22 ? `${n.label.slice(0, 21)}…` : n.label}</text>
                  </g>
                );
              })}
            </svg>

            <div className="glegend">
              <span>
                <svg width="12" height="12" aria-hidden="true">
                  <circle cx="6" cy="6" r="4.5" fill="var(--acc)" />
                </svg>
                Workspace
              </span>
              <span>
                <svg width="12" height="12" aria-hidden="true">
                  <circle cx="6" cy="6" r="4.5" fill="var(--ink)" stroke="var(--acc)" strokeWidth="1.5" />
                </svg>
                Department
              </span>
              <span>
                <svg width="12" height="12" aria-hidden="true">
                  <circle cx="6" cy="6" r="4.5" fill="var(--ink)" stroke="var(--bone)" strokeWidth="1.5" />
                </svg>
                Management
              </span>
              <span>
                <svg width="12" height="12" aria-hidden="true">
                  <circle
                    cx="6"
                    cy="6"
                    r="4.5"
                    fill="var(--ink)"
                    stroke="var(--acc)"
                    strokeWidth="1.5"
                    strokeDasharray="3 3"
                  />
                </svg>
                Private
              </span>
              <span>
                <svg width="20" height="6" aria-hidden="true">
                  <line x1="0" y1="3" x2="20" y2="3" stroke="var(--acc)" strokeWidth="1" />
                </svg>
                Linked in text
              </span>
              <span>
                <svg width="20" height="6" aria-hidden="true">
                  <line x1="0" y1="3" x2="20" y2="3" stroke="var(--acc)" strokeWidth="1" strokeDasharray="4 4" />
                </svg>
                Shared entity
              </span>
              <span>
                <svg width="20" height="6" aria-hidden="true">
                  <line x1="0" y1="3" x2="20" y2="3" stroke="var(--acc)" strokeWidth="1" strokeDasharray="1 3" />
                </svg>
                Semantically close
              </span>
            </div>
          </div>

          <Panel>
            {selectedNode ? (
              <>
                <h4>{selectedNode.label}</h4>
                <KeyValue
                  rows={[
                    ["Visibility", selectedNode.visibility],
                    ["Department", selectedNode.department_name ?? "—"],
                    ["Connections", String(selectedLinks.length)],
                  ]}
                />
                <div style={{ marginTop: "1.2rem" }} className="stack">
                  {selectedLinks.map((l, i) => {
                    const otherId = l.source === selectedNode.id ? l.target : l.source;
                    const other = byId.get(otherId);
                    if (!other) return null;
                    const kind = EDGE[l.relation_type ?? "WIKI_LINK"] ?? "wiki";
                    return (
                      <button
                        key={i}
                        type="button"
                        className="snav"
                        onMouseEnter={() => setHot(otherId)}
                        onMouseLeave={() => setHot(null)}
                        onClick={() => setSelected(otherId)}
                      >
                        <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>
                          {other.label}
                        </span>
                        <span className="cnt">{EDGE_LABEL[kind]}</span>
                      </button>
                    );
                  })}
                </div>
                {/* Every connection drawn is followable through to its evidence (§5). */}
                <div style={{ marginTop: "1.2rem" }}>
                  <Button onClick={() => navigate(`/library/${selectedNode.id}`)}>Open this document</Button>
                </div>
              </>
            ) : (
              <>
                <span className="mono-sm">Inspector</span>
                <h4 style={{ marginTop: ".5rem" }}>Nothing selected</h4>
                <p style={{ margin: 0, fontSize: ".86rem", color: "var(--muted)", lineHeight: 1.6 }}>
                  Pick a document to see what it connects to, and follow any connection through to the
                  document itself.
                </p>
                <div style={{ marginTop: "1.2rem" }}>
                  <Tag tone="acc">{countOf(nodes.length, "document")}</Tag>{" "}
                  <Tag>{countOf(links.length, "connection")}</Tag>
                </div>
              </>
            )}
          </Panel>
        </div>
      )}
    </>
  );
}
