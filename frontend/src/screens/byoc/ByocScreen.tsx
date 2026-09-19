import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { PageFrame } from "@/components/PageFrame";
import { Panel } from "@/components/Surface";
import { Button } from "@/components/Button";
import { KeyValue, Led, Tag } from "@/components/Table";
import { FieldGroup } from "@/components/Field";
import { ErrorBox, Skeleton } from "@/components/States";
import { useToast } from "@/components/Toast";
import { when } from "@/types";
import { Copyable } from "@/screens/integrations/Copyable";

type Status = {
  deployment_mode: string;
  has_token: boolean;
  agent_connected?: boolean;
  agent_last_seen?: string | null;
  agent_version?: string | null;
  region?: string | null;
};

/**
 * Archetype F · Receipt — proof of a state the user needs to trust, wrapped
 * in the dashed thread because it concerns the customer's boundary (§5, §7-F).
 * The mode switch below it is the one Configuration group on this screen.
 */
export default function ByocScreen() {
  const toast = useToast();
  const [status, setStatus] = useState<Status | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [token, setToken] = useState("");

  const fetchStatus = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const res = await api.getByocStatus();
      setStatus(res);
      setError("");
    } catch (e) {
      if (!quiet) setError(e instanceof Error ? e.message : "The deployment status couldn't be read.");
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStatus();
    const t = setInterval(() => fetchStatus(true), 10000);
    return () => clearInterval(t);
  }, [fetchStatus]);

  const isByoc = status?.deployment_mode === "byoc_agent";
  const connected = !!status?.agent_connected;

  async function setMode(next: string) {
    setSaving(true);
    setError("");
    try {
      const res = await api.updateByocMode(next);
      setStatus(res);
      toast.push(
        "ok",
        next === "byoc_agent"
          ? "Retrieval now runs on your own agent. Nothing is indexed here."
          : "Retrieval is back on the managed deployment.",
        "Mode changed",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "The deployment mode couldn't be changed.");
    } finally {
      setSaving(false);
    }
  }

  async function generate() {
    setError("");
    try {
      const res = await api.generateByocToken();
      setToken(res.token);
      fetchStatus(true);
      toast.push("ok", "Copy it now — it isn't shown again.", "Token created");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The token couldn't be generated.");
    }
  }

  const dockerCmd = `docker run -d \\
  --name kuzana-byoc-agent \\
  -e KUZANA_CONTROL_PLANE_URL="${window.location.origin}" \\
  -e KUZANA_TENANT_TOKEN="${token || "YOUR_AGENT_TOKEN"}" \\
  -e LLM_PROVIDER="anthropic" \\
  -e ANTHROPIC_API_KEY="sk-ant-..." \\
  -v $(pwd)/private_docs:/app/private_docs \\
  -v $(pwd)/data:/app/data \\
  kuzana/byoc-agent:latest`;

  return (
    <>
      <PageFrame
        eyebrow="Your cloud"
        title="Deployment"
        lede="Jua can run inside your own account. This page is the proof."
      />

      {error && (
        <div style={{ marginBottom: "1rem" }}>
          <ErrorBox onRetry={() => fetchStatus()}>{error}</ErrorBox>
        </div>
      )}

      {loading ? (
        <div className="skel-stack">
          <Skeleton h={260} />
          <Skeleton h={160} />
        </div>
      ) : (
        <>
          {/* The receipt. Dashed perimeter = the customer's boundary (§5). */}
          <div className="vault">
            <svg className="vault-border" preserveAspectRatio="none" aria-hidden="true">
              <rect x="1" y="1" width="99%" height="99%" rx="3" />
            </svg>
            <div className="vault-in">
              <div className="row" style={{ marginBottom: "1.2rem" }}>
                <Led tone={isByoc ? (connected ? "ok" : "acc") : "muted"} />
                <span className="mono-sm" style={{ color: isByoc ? "var(--acc)" : "var(--muted)" }}>
                  {isByoc
                    ? connected
                      ? "Running in your account"
                      : "Your account — agent not reachable"
                    : "Running on the managed deployment"}
                </span>
              </div>

              <KeyValue
                rows={[
                  ["Deployment mode", isByoc ? "Your own cloud" : "Managed by Jua"],
                  [
                    "Documents and index",
                    isByoc ? "Never leave your network" : "Stored in the managed deployment",
                  ],
                  // The agent facts only mean anything once retrieval runs on it.
                  ...(isByoc
                    ? ([
                        ["Agent", connected ? "Connected" : "Waiting for its first connection"],
                        ["Last seen", status?.agent_last_seen ? when(status.agent_last_seen) : "Never"],
                        ["Agent version", status?.agent_version ?? "Reported on connection"],
                        ["Region", status?.region ?? "Set by your own infrastructure"],
                      ] as [string, string][])
                    : []),
                ]}
              />

              {isByoc && <p className="note" style={{ marginTop: "1.2rem" }}>We don't hold your data. That's the product.</p>}
            </div>
          </div>

          {/* The one Configuration group. */}
          <div style={{ marginTop: "var(--sec-gap)" }}>
            <FieldGroup legend="Where retrieval runs">
              <div className="cards">
                <button
                  type="button"
                  className={`tier ${!isByoc ? "on" : ""}`.trim()}
                  onClick={() => setMode("managed")}
                  disabled={saving}
                  aria-pressed={!isByoc}
                >
                  <span className="mono-sm">Managed</span>
                  <h4 style={{ margin: 0, fontSize: ".95rem", fontWeight: 500 }}>Run it for me</h4>
                  <p style={{ margin: 0, fontSize: ".82rem", color: "var(--muted)", lineHeight: 1.5 }}>
                    Documents and the vector index live in the Jua deployment. Nothing to operate.
                  </p>
                </button>

                <button
                  type="button"
                  className={`tier ${isByoc ? "on" : ""}`.trim()}
                  onClick={() => setMode("byoc_agent")}
                  disabled={saving}
                  aria-pressed={isByoc}
                >
                  <span className="mono-sm">Your cloud</span>
                  <h4 style={{ margin: 0, fontSize: ".95rem", fontWeight: 500 }}>Run it myself</h4>
                  <p style={{ margin: 0, fontSize: ".82rem", color: "var(--muted)", lineHeight: 1.5 }}>
                    You run the agent. Documents, embeddings and model calls stay inside your network.
                  </p>
                </button>
              </div>
            </FieldGroup>
          </div>

          {isByoc && (
            <div style={{ marginTop: "var(--sec-gap)" }}>
              <h3 className="sec-title">Start your agent</h3>
              <Panel>
                <div className="row-between" style={{ marginBottom: "1.2rem" }}>
                  <span className="mono-sm">Registration token</span>
                  {status?.has_token ? <Tag tone="ok">Issued</Tag> : <Tag>Not issued</Tag>}
                </div>

                {token ? (
                  <Copyable label="Token — shown once" value={token} />
                ) : (
                  <p style={{ margin: "0 0 1.2rem", fontSize: ".88rem", color: "var(--muted)", maxWidth: "54ch", lineHeight: 1.6 }}>
                    {status?.has_token
                      ? "A token has already been issued. Generating a new one replaces it, and the running agent will need restarting with the new value."
                      : "The agent authenticates to the control plane with this token. It is shown once."}
                  </p>
                )}

                <Button variant={status?.has_token ? "quiet" : "primary"} onClick={generate}>
                  {status?.has_token ? "Generate a replacement token" : "Generate token"}
                </Button>

                <div style={{ marginTop: "1.6rem" }}>
                  <Copyable label="Run this where your documents are" value={dockerCmd} multiline />
                </div>
              </Panel>

              <div style={{ marginTop: "var(--sec-gap)" }}>
                <h3 className="sec-title">What Jua ships in</h3>
                <Panel>
                  <ul className="feed">
                    <li>The application and interface</li>
                    <li>The MCP connector layer</li>
                    <li>Retrieval and ranking updates</li>
                    <li>Support access — read-only, time-boxed, revocable by you</li>
                  </ul>
                </Panel>
              </div>
            </div>
          )}
        </>
      )}
    </>
  );
}
