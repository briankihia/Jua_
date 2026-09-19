import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "@/lib/api";
import { useSession } from "@/session";
import { PageFrame } from "@/components/PageFrame";
import { Panel } from "@/components/Surface";
import { Button } from "@/components/Button";
import { Field, Input, Select, FieldGroup } from "@/components/Field";
import { Switch } from "@/components/Switch";
import { Table, Tag } from "@/components/Table";
import { Empty, ErrorBox, Skeleton } from "@/components/States";
import { useToast } from "@/components/Toast";
import { when } from "@/types";
import type { Department } from "@/types";
import { connectorFor } from "./connectors";
import { Copyable } from "./Copyable";

const BASE = (import.meta.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000").replace(/\/+$/, "");

type Common = { department_id: number | null; default_visibility: string; is_active: boolean };
type TallyCfg = Common & { webhook_secret: string };
type MetaCfg = Common & { ad_account_id: string; access_token: string; verify_token: string; app_secret: string };

/** Archetype E · Configuration — grouped fields, mono legend, save pinned. */
export default function ConnectorConfigScreen() {
  const { provider } = useParams<{ provider: string }>();
  const navigate = useNavigate();
  const { me } = useSession();
  const toast = useToast();
  const connector = connectorFor(provider);

  const [departments, setDepartments] = useState<Department[]>([]);
  const [logs, setLogs] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const [tally, setTally] = useState<TallyCfg>({
    webhook_secret: "",
    department_id: null,
    default_visibility: "workspace",
    is_active: true,
  });
  const [meta, setMeta] = useState<MetaCfg>({
    ad_account_id: "",
    access_token: "",
    verify_token: "",
    app_secret: "",
    department_id: null,
    default_visibility: "workspace",
    is_active: true,
  });

  const load = useCallback(() => {
    if (provider === "mcp") {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    const req = provider === "tally" ? api.getTallyConfig() : api.getMetaConfig();
    req
      .then((data) => {
        if (data.config) {
          if (provider === "tally") {
            setTally({
              webhook_secret: data.config.webhook_secret || "",
              department_id: data.config.department_id ?? null,
              default_visibility: data.config.default_visibility || "workspace",
              is_active: data.config.is_active ?? true,
            });
          } else {
            setMeta({
              ad_account_id: data.config.ad_account_id || "",
              access_token: data.config.access_token || "",
              verify_token: data.config.verify_token || "",
              app_secret: data.config.app_secret || "",
              department_id: data.config.department_id ?? null,
              default_visibility: data.config.default_visibility || "workspace",
              is_active: data.config.is_active ?? true,
            });
          }
        }
        setDepartments(data.departments || []);
        setLogs(data.logs || []);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [provider]);

  useEffect(load, [load]);

  async function save() {
    setSaving(true);
    setError("");
    try {
      if (provider === "tally") await api.updateTallyConfig(tally);
      else await api.updateMetaConfig(meta);
      toast.push("ok", `${connector?.name} settings saved.`, "Saved");
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The settings couldn't be saved.");
    } finally {
      setSaving(false);
    }
  }

  if (!connector) {
    return (
      <>
        <PageFrame eyebrow="Sources" title="Unknown connector" />
        <Empty
          line="There's no connector at this address."
          why="It may have been removed, or the link may be out of date."
          action={<Button onClick={() => navigate("/integrations")}>Back to connectors</Button>}
        />
      </>
    );
  }

  const cfg: Common = provider === "tally" ? tally : meta;
  const setCommon = (patch: Partial<Common>) => {
    if (provider === "tally") setTally((c) => ({ ...c, ...patch }));
    else setMeta((c) => ({ ...c, ...patch }));
  };

  const back = (
    <Button variant="quiet" onClick={() => navigate("/integrations")}>
      Back to connectors
    </Button>
  );

  if (provider === "mcp") {
    const snippet = JSON.stringify(
      { mcpServers: { jua: { url: `${BASE}/sse`, headers: { Authorization: "Bearer <your agent key>" } } } },
      null,
      2,
    );
    return (
      <>
        <PageFrame
          eyebrow="Sources · Connector"
          title="Custom MCP server"
          lede="Jua speaks the Model Context Protocol in both directions. Any MCP client can read your workspace, and any MCP server you run can become a source."
          action={back}
        />
        <Panel>
          <h4>Point an MCP client at Jua</h4>
          <p style={{ margin: "0 0 1.2rem", fontSize: ".88rem", color: "var(--muted)", maxWidth: "65ch", lineHeight: 1.6 }}>
            Add this to your client's configuration — Claude Desktop, Cursor, or anything else that
            speaks MCP. The key comes from the agent keys screen, and retrieval stays filtered by that
            key's role and scopes.
          </p>
          <Copyable label="Client configuration" value={snippet} multiline />
          <Button onClick={() => navigate("/developer")}>Create an agent key</Button>
        </Panel>
      </>
    );
  }

  return (
    <>
      <PageFrame
        eyebrow="Sources · Connector"
        title={connector.name}
        lede={connector.description}
        action={back}
      />

      {error && (
        <div style={{ marginBottom: "1rem" }}>
          <ErrorBox onRetry={load}>{error}</ErrorBox>
        </div>
      )}

      {loading ? (
        <div className="skel-stack">
          <Skeleton h={160} />
          <Skeleton h={220} />
        </div>
      ) : (
        <>
          <div style={{ marginBottom: "var(--sec-gap)" }}>
            <Switch
              checked={cfg.is_active}
              onChange={(v) => setCommon({ is_active: v })}
              label={cfg.is_active ? "On — deliveries are ingested" : "Off — deliveries are discarded"}
            />
          </div>

          {provider === "tally" && (
            <FieldGroup legend="Webhook">
              <Field label="Shared secret" hint="Tally signs each delivery with this. Change it and update Tally.">
                {(id) => (
                  <Input
                    id={id}
                    value={tally.webhook_secret}
                    onChange={(e) => setTally((c) => ({ ...c, webhook_secret: e.target.value }))}
                    placeholder="A long random string"
                  />
                )}
              </Field>
              <Copyable
                label="Webhook URL — paste this into Tally"
                value={`${BASE}/api/v1/integrations/tally/webhook?workspace_id=${me?.workspace_id ?? 1}&secret=${encodeURIComponent(tally.webhook_secret)}`}
              />
            </FieldGroup>
          )}

          {provider === "meta" && (
            <>
              <FieldGroup legend="Meta app">
                <Field label="Ad account ID">
                  {(id) => (
                    <Input
                      id={id}
                      value={meta.ad_account_id}
                      onChange={(e) => setMeta((c) => ({ ...c, ad_account_id: e.target.value }))}
                      placeholder="act_000000000000000"
                    />
                  )}
                </Field>
                <Field label="Access token">
                  {(id) => (
                    <Input
                      id={id}
                      type="password"
                      value={meta.access_token}
                      onChange={(e) => setMeta((c) => ({ ...c, access_token: e.target.value }))}
                    />
                  )}
                </Field>
                <Field label="App secret">
                  {(id) => (
                    <Input
                      id={id}
                      type="password"
                      value={meta.app_secret}
                      onChange={(e) => setMeta((c) => ({ ...c, app_secret: e.target.value }))}
                    />
                  )}
                </Field>
                <Field label="Verify token" hint="Meta echoes this back when it verifies the webhook.">
                  {(id) => (
                    <Input
                      id={id}
                      value={meta.verify_token}
                      onChange={(e) => setMeta((c) => ({ ...c, verify_token: e.target.value }))}
                    />
                  )}
                </Field>
                <Copyable
                  label="Webhook URL — paste this into Meta"
                  value={`${BASE}/api/v1/integrations/meta/webhook?workspace_id=${me?.workspace_id ?? 1}`}
                />
              </FieldGroup>
            </>
          )}

          <FieldGroup legend="Where submissions land">
            <Field label="Visibility">
              {(id) => (
                <Select
                  id={id}
                  value={cfg.default_visibility}
                  onChange={(e) => setCommon({ default_visibility: e.target.value })}
                >
                  <option value="workspace">The whole workspace</option>
                  <option value="management">Management</option>
                  <option value="department">A single department</option>
                  <option value="private">Private</option>
                </Select>
              )}
            </Field>
            {cfg.default_visibility === "department" && (
              <Field label="Department">
                {(id) => (
                  <Select
                    id={id}
                    value={cfg.department_id ?? ""}
                    onChange={(e) => setCommon({ department_id: e.target.value ? Number(e.target.value) : null })}
                  >
                    <option value="">Select a department</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            )}
          </FieldGroup>

          <Button onClick={save} loading={saving} loadingLabel="Saving">
            Save settings
          </Button>

          <div style={{ marginTop: "var(--sec-gap)" }}>
            <h3 className="sec-title">Recent deliveries</h3>
            {logs.length === 0 ? (
              <Empty
                line="Nothing has arrived yet."
                why="Deliveries appear here as soon as the first submission reaches the webhook."
              />
            ) : (
              <Table head={["Received", "Reference", "Status"]}>
                {logs.slice(0, 20).map((l, i) => (
                  <tr key={i}>
                    <td className="f">{when(String(l.created_at ?? ""))}</td>
                    <td>{String(l.form_name ?? l.reference ?? l.lead_id ?? "—")}</td>
                    <td>
                      {String(l.status ?? "ok") === "ok" ? (
                        <Tag tone="ok">Ingested</Tag>
                      ) : (
                        <Tag tone="err">{String(l.status)}</Tag>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </>
      )}
    </>
  );
}
