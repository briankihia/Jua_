import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { PageFrame } from "@/components/PageFrame";
import { Button } from "@/components/Button";
import { Table, Tag } from "@/components/Table";
import { Modal } from "@/components/Modal";
import { Field, Input, Select, FieldGroup } from "@/components/Field";
import { Empty, ErrorBox, SkeletonTable } from "@/components/States";
import { useToast } from "@/components/Toast";
import { countOf } from "@/types";
import type { AdminWorkspace, Tier } from "@/types";
import { AnalyticsDrawer } from "@/screens/admin/AnalyticsDrawer";

/** Workspaces = archetype B. Tiers and workspace details = archetype E. */
export default function SuperAdminScreen() {
  const toast = useToast();

  const [workspaces, setWorkspaces] = useState<AdminWorkspace[]>([]);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);

  const [editingWs, setEditingWs] = useState<AdminWorkspace | null>(null);
  const [editingTier, setEditingTier] = useState<Tier | null>(null);
  const [creating, setCreating] = useState(false);
  const [analyticsFor, setAnalyticsFor] = useState<number | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    Promise.all([
      api.superAdmin.getWorkspaces().then(setWorkspaces),
      api.getTiers().then(setTiers).catch(() => setTiers([])),
    ])
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  async function toggleActive(w: AdminWorkspace) {
    setBusyId(w.id);
    setError("");
    try {
      await api.superAdmin.toggleWorkspaceActive(w.id);
      toast.push("ok", `${w.name} is now ${w.is_active ? "suspended" : "active"}.`, "Changed");
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That couldn't be changed.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <PageFrame
        eyebrow="Platform"
        title="System admin"
        lede={
          loading
            ? "Every workspace on this deployment."
            : `${countOf(workspaces.length, "workspace")} · ${countOf(tiers.length, "plan")}`
        }
        action={<Button onClick={() => setCreating(true)}>Onboard a company</Button>}
      />

      {error && (
        <div style={{ marginBottom: "1rem" }}>
          <ErrorBox onRetry={load}>{error}</ErrorBox>
        </div>
      )}

      <h3 className="sec-title">Workspaces</h3>
      {loading ? (
        <SkeletonTable rows={4} cols={6} />
      ) : workspaces.length === 0 ? (
        <Empty
          line="No company has been onboarded yet."
          why="Each workspace is one customer organisation, with its own members, documents and billing cycle."
          action={<Button onClick={() => setCreating(true)}>Onboard the first company</Button>}
        />
      ) : (
        <Table head={["Company", "Domains", "Plan", "People", "Documents", "Status", ""]}>
          {workspaces.map((w) => (
            <tr key={w.id}>
              <td>{w.name}</td>
              <td className="f">{w.allowed_domains || "—"}</td>
              <td className="f">{w.tier}</td>
              <td className="num">{w.user_count}</td>
              <td className="num">{w.doc_count}</td>
              <td>{w.is_active ? <Tag tone="ok">Active</Tag> : <Tag tone="err">Suspended</Tag>}</td>
              <td>
                <div className="tbl-actions">
                  <Button variant="quiet" onClick={() => setAnalyticsFor(w.id)}>
                    Analytics
                  </Button>
                  <Button variant="quiet" onClick={() => setEditingWs(w)}>
                    Edit
                  </Button>
                  <Button variant="quiet" onClick={() => toggleActive(w)} disabled={busyId === w.id}>
                    {w.is_active ? "Suspend" : "Restore"}
                  </Button>
                </div>
              </td>
            </tr>
          ))}
        </Table>
      )}

      <div style={{ marginTop: "var(--sec-gap)" }}>
        <h3 className="sec-title">Plans</h3>
        {loading ? (
          <SkeletonTable rows={3} cols={4} />
        ) : (
          <Table head={["Plan", "Price", "Answers per month", "Seats", ""]}>
            {tiers.map((t) => (
              <tr key={t.name}>
                <td>{t.display_name}</td>
                <td className="num">{t.monthly_price_usdc} USDC</td>
                <td className="num">{t.monthly_query_limit.toLocaleString()}</td>
                <td className="num">{t.max_users}</td>
                <td>
                  <div className="tbl-actions">
                    <Button variant="quiet" onClick={() => setEditingTier(t)}>
                      Edit
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </div>

      {creating && <CreateWorkspace tiers={tiers} onClose={() => setCreating(false)} onDone={load} />}
      {editingWs && (
        <EditWorkspace
          workspace={editingWs}
          tiers={tiers}
          onClose={() => setEditingWs(null)}
          onDone={() => {
            setEditingWs(null);
            load();
          }}
        />
      )}
      {editingTier && (
        <EditTier
          tier={editingTier}
          onClose={() => setEditingTier(null)}
          onDone={() => {
            setEditingTier(null);
            load();
          }}
        />
      )}
      {analyticsFor != null && (
        <AnalyticsDrawer workspaceId={analyticsFor} onClose={() => setAnalyticsFor(null)} />
      )}
    </>
  );
}

function CreateWorkspace({ tiers, onClose, onDone }: { tiers: Tier[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [domains, setDomains] = useState("");
  const [tier, setTier] = useState(tiers[0]?.name ?? "free");
  const [credits, setCredits] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function create() {
    if (!name.trim()) {
      setError("The company needs a name.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.superAdmin.createWorkspace({
        name: name.trim(),
        allowed_domains: domains.trim(),
        credit_balance: Number(credits) || 0,
        tier,
      });
      toast.push("ok", `${name} was onboarded. People on its domains can now sign up.`, "Created");
      onDone();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The workspace couldn't be created.");
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Onboard a company"
      onClose={onClose}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={create} loading={busy} loadingLabel="Creating">
            Create workspace
          </Button>
        </>
      }
    >
      {error && (
        <div style={{ marginBottom: "1rem" }}>
          <ErrorBox>{error}</ErrorBox>
        </div>
      )}
      <Field label="Company name">
        {(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} placeholder="Kuzana Group" />}
      </Field>
      <Field label="Allowed email domains" hint="Comma separated. Only these domains may sign up.">
        {(id) => (
          <Input id={id} value={domains} onChange={(e) => setDomains(e.target.value)} placeholder="kuzana.co, kuzana.io" />
        )}
      </Field>
      <Field label="Plan">
        {(id) => (
          <Select id={id} value={tier} onChange={(e) => setTier(e.target.value)}>
            {tiers.map((t) => (
              <option key={t.name} value={t.name}>
                {t.display_name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Starting credits">
        {(id) => (
          <Input id={id} type="number" min={0} value={credits} onChange={(e) => setCredits(Number(e.target.value))} />
        )}
      </Field>
    </Modal>
  );
}

function EditWorkspace({
  workspace,
  tiers,
  onClose,
  onDone,
}: {
  workspace: AdminWorkspace;
  tiers: Tier[];
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState(workspace.name);
  const [domains, setDomains] = useState(workspace.allowed_domains);
  const [tier, setTier] = useState(workspace.tier);
  const [limit, setLimit] = useState(workspace.monthly_query_limit);
  const [seats, setSeats] = useState(workspace.max_users);
  const [credits, setCredits] = useState(workspace.credit_balance);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const iso = (s: string | null) => (s ? s.slice(0, 10) : "");
  const [start, setStart] = useState(iso(workspace.billing_cycle_start));
  const [end, setEnd] = useState(iso(workspace.billing_cycle_end));

  async function save() {
    if (!name.trim()) {
      setError("The company needs a name.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.superAdmin.updateWorkspace(workspace.id, {
        name: name.trim(),
        allowed_domains: domains.trim(),
        tier,
        monthly_query_limit: Number(limit),
        max_users: Number(seats),
        billing_cycle_start: start,
        billing_cycle_end: end,
      });
      if (credits !== workspace.credit_balance) {
        await api.superAdmin.updateWorkspaceCredits(workspace.id, Number(credits));
      }
      toast.push("ok", `${name} was updated.`, "Saved");
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The workspace couldn't be saved.");
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Edit ${workspace.name}`}
      onClose={onClose}
      wide
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} loading={busy} loadingLabel="Saving">
            Save changes
          </Button>
        </>
      }
    >
      {error && (
        <div style={{ marginBottom: "1rem" }}>
          <ErrorBox>{error}</ErrorBox>
        </div>
      )}

      <FieldGroup legend="Identity">
        <Field label="Company name">
          {(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label="Allowed email domains" hint="Comma separated.">
          {(id) => <Input id={id} value={domains} onChange={(e) => setDomains(e.target.value)} />}
        </Field>
      </FieldGroup>

      <FieldGroup legend="Plan and limits">
        <Field label="Plan">
          {(id) => (
            <Select id={id} value={tier} onChange={(e) => setTier(e.target.value)}>
              {tiers.map((t) => (
                <option key={t.name} value={t.name}>
                  {t.display_name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Answers per month">
          {(id) => <Input id={id} type="number" min={0} value={limit} onChange={(e) => setLimit(Number(e.target.value))} />}
        </Field>
        <Field label="Seats">
          {(id) => <Input id={id} type="number" min={1} value={seats} onChange={(e) => setSeats(Number(e.target.value))} />}
        </Field>
        <Field label="Credit balance">
          {(id) => (
            <Input id={id} type="number" min={0} value={credits} onChange={(e) => setCredits(Number(e.target.value))} />
          )}
        </Field>
      </FieldGroup>

      <FieldGroup legend="Billing cycle">
        <Field label="Starts">
          {(id) => <Input id={id} type="date" value={start} onChange={(e) => setStart(e.target.value)} />}
        </Field>
        <Field label="Ends">
          {(id) => <Input id={id} type="date" value={end} onChange={(e) => setEnd(e.target.value)} />}
        </Field>
      </FieldGroup>
    </Modal>
  );
}

function EditTier({ tier, onClose, onDone }: { tier: Tier; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [displayName, setDisplayName] = useState(tier.display_name);
  const [price, setPrice] = useState(tier.monthly_price_usdc);
  const [limit, setLimit] = useState(tier.monthly_query_limit);
  const [seats, setSeats] = useState(tier.max_users);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setBusy(true);
    setError("");
    try {
      await api.superAdmin.updateTier(tier.name, {
        display_name: displayName.trim(),
        monthly_price_usdc: Number(price),
        monthly_query_limit: Number(limit),
        max_users: Number(seats),
      });
      toast.push("ok", `The ${displayName} plan was updated for every workspace on it.`, "Saved");
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The plan couldn't be saved.");
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Edit the ${tier.display_name} plan`}
      onClose={onClose}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} loading={busy} loadingLabel="Saving">
            Save plan
          </Button>
        </>
      }
    >
      {error && (
        <div style={{ marginBottom: "1rem" }}>
          <ErrorBox>{error}</ErrorBox>
        </div>
      )}
      <p className="field-hint" style={{ marginBottom: "1.2rem" }}>
        This changes the plan for every workspace already on it.
      </p>
      <Field label="Display name">
        {(id) => <Input id={id} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />}
      </Field>
      <Field label="Price per month in USDC">
        {(id) => (
          <Input id={id} type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(Number(e.target.value))} />
        )}
      </Field>
      <Field label="Answers per month">
        {(id) => <Input id={id} type="number" min={0} value={limit} onChange={(e) => setLimit(Number(e.target.value))} />}
      </Field>
      <Field label="Seats">
        {(id) => <Input id={id} type="number" min={1} value={seats} onChange={(e) => setSeats(Number(e.target.value))} />}
      </Field>
    </Modal>
  );
}
