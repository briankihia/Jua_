import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useSession } from "@/session";
import { PageFrame } from "@/components/PageFrame";
import { Panel } from "@/components/Surface";
import { Button } from "@/components/Button";
import { Table, Tag } from "@/components/Table";
import { Modal } from "@/components/Modal";
import { Field, Input, Checkbox, FieldGroup } from "@/components/Field";
import { Empty, ErrorBox, SkeletonTable } from "@/components/States";
import { useToast } from "@/components/Toast";
import { countOf, when } from "@/types";
import type { AgentApiKey } from "@/types";
import { Copyable } from "@/screens/integrations/Copyable";

const BASE = (import.meta.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000").replace(/\/+$/, "");

type Scopes = { read: boolean; write: boolean; admin: boolean };

/** Archetype B · Collection, with an E group for creating one. */
export default function DeveloperScreen() {
  const { me } = useSession();
  const toast = useToast();

  const [keys, setKeys] = useState<AgentApiKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<AgentApiKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [freshKey, setFreshKey] = useState<string | null>(null);

  const isMember = me?.role === "member";

  const load = useCallback(() => {
    setLoading(true);
    api
      .getApiKeys()
      .then(setKeys)
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  async function revoke() {
    if (!revoking) return;
    setBusy(true);
    try {
      await api.deleteApiKey(revoking.id);
      toast.push("ok", `${revoking.name} was revoked. Agents using it are disconnected.`, "Revoked");
      setRevoking(null);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The key couldn't be revoked.");
    } finally {
      setBusy(false);
    }
  }

  const snippet = JSON.stringify(
    { mcpServers: { jua: { url: `${BASE}/sse`, headers: { Authorization: "Bearer <your agent key>" } } } },
    null,
    2,
  );

  return (
    <>
      <PageFrame
        eyebrow="Developer"
        title="Agent keys"
        lede={
          loading
            ? "Keys let an agent ask Jua on your behalf, inside your permissions."
            : `${countOf(keys.length, "active key")}. Retrieval stays filtered by the key's role and scopes.`
        }
        action={<Button onClick={() => setCreating(true)}>New key</Button>}
      />

      {error && (
        <div style={{ marginBottom: "1rem" }}>
          <ErrorBox onRetry={load}>{error}</ErrorBox>
        </div>
      )}

      {loading ? (
        <SkeletonTable rows={3} cols={4} />
      ) : keys.length === 0 ? (
        <Empty
          line="No agent has been given a key yet."
          why="A key lets a tool like Claude Desktop or Cursor query this workspace over MCP, under your own access rules."
          action={<Button onClick={() => setCreating(true)}>Create the first key</Button>}
        />
      ) : (
        <Table head={["Name", "Scopes", "Created", ""]}>
          {keys.map((k) => (
            <tr key={k.id}>
              <td>{k.name}</td>
              <td>
                {k.scopes.split(",").filter(Boolean).map((s) => (
                  <span key={s} style={{ marginRight: ".3rem" }}>
                    <Tag tone={s === "admin" ? "err" : s === "write" ? "acc" : "muted"}>{s}</Tag>
                  </span>
                ))}
              </td>
              <td className="f">{when(k.created_at)}</td>
              <td>
                <div className="tbl-actions">
                  <Button variant="quiet" onClick={() => setRevoking(k)}>
                    Revoke
                  </Button>
                </div>
              </td>
            </tr>
          ))}
        </Table>
      )}

      <div style={{ marginTop: "var(--sec-gap)" }}>
        <h3 className="sec-title">Connect an MCP client</h3>
        <Panel>
          <p style={{ margin: "0 0 1.2rem", fontSize: ".88rem", color: "var(--muted)", maxWidth: "65ch", lineHeight: 1.6 }}>
            Add this to your client's configuration. The key you create above goes in the Authorization
            header — it inherits your role, so an agent can never retrieve what you couldn't.
          </p>
          <Copyable label="Client configuration" value={snippet} multiline />
        </Panel>
      </div>

      {creating && (
        <CreateKey
          isMember={isMember}
          onClose={() => setCreating(false)}
          onCreated={(raw) => {
            setCreating(false);
            setFreshKey(raw);
            load();
          }}
        />
      )}

      {freshKey && (
        <Modal
          title="Copy this key now"
          onClose={() => setFreshKey(null)}
          footer={
            <Button variant="quiet" onClick={() => setFreshKey(null)}>
              Done
            </Button>
          }
        >
          <p style={{ margin: "0 0 1.2rem", fontSize: ".9rem", color: "rgba(244,241,234,.8)", lineHeight: 1.7 }}>
            This is the only time the key is shown. If you lose it, revoke it and create another.
          </p>
          <Copyable label="Agent key" value={freshKey} />
        </Modal>
      )}

      {revoking && (
        <Modal
          title="Revoke this key?"
          destructive
          onClose={() => setRevoking(null)}
          footer={
            <>
              <Button variant="quiet" onClick={() => setRevoking(null)}>
                Keep it
              </Button>
              <Button variant="danger" confirm onClick={revoke} loading={busy} loadingLabel="Revoking">
                Revoke {revoking.name}
              </Button>
            </>
          }
        >
          <p style={{ margin: 0, fontSize: ".9rem", color: "rgba(244,241,234,.8)", lineHeight: 1.7 }}>
            Any agent still using {revoking.name} is disconnected immediately. This can't be undone.
          </p>
        </Modal>
      )}
    </>
  );
}

function CreateKey({
  isMember,
  onClose,
  onCreated,
}: {
  isMember: boolean;
  onClose: () => void;
  onCreated: (rawKey: string) => void;
}) {
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<Scopes>({ read: true, write: false, admin: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function create() {
    if (!name.trim()) {
      setError("Give the key a name so you can tell it apart later.");
      return;
    }
    const chosen = Object.entries(scopes)
      .filter(([, on]) => on)
      .map(([k]) => k)
      .join(",");
    if (!chosen) {
      setError("Pick at least one scope — a key with none can't do anything.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      const res = await api.createApiKey(name.trim(), chosen);
      onCreated(res.raw_key);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The key couldn't be created.");
      setBusy(false);
    }
  }

  return (
    <Modal
      title="New agent key"
      onClose={onClose}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={create} loading={busy} loadingLabel="Creating">
            Create key
          </Button>
        </>
      }
    >
      {error && (
        <div style={{ marginBottom: "1rem" }}>
          <ErrorBox>{error}</ErrorBox>
        </div>
      )}

      <Field label="Name" hint="Where this key will be used — “Claude Desktop, laptop”.">
        {(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} />}
      </Field>

      <FieldGroup legend="What it may do">
        <div className="stack">
          <Checkbox
            checked={scopes.read}
            onChange={(v) => setScopes((s) => ({ ...s, read: v }))}
            label="Read — ask questions and retrieve documents"
          />
          <Checkbox
            checked={scopes.write}
            onChange={(v) => setScopes((s) => ({ ...s, write: v }))}
            label="Write — add and update documents"
            disabled={isMember}
          />
          <Checkbox
            checked={scopes.admin}
            onChange={(v) => setScopes((s) => ({ ...s, admin: v }))}
            label="Admin — manage the workspace"
            disabled={isMember}
          />
        </div>
        {isMember && (
          <p className="field-hint" style={{ marginTop: ".8rem" }}>
            Write and admin are available to management and admins. Ask an admin if an agent needs them.
          </p>
        )}
      </FieldGroup>
    </Modal>
  );
}
