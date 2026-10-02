import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { useSession } from "@/session";
import { PageFrame } from "@/components/PageFrame";
import { Button } from "@/components/Button";
import { Table, Tag } from "@/components/Table";
import { Modal } from "@/components/Modal";
import { Field, Input, Select } from "@/components/Field";
import { Empty, ErrorBox, SkeletonTable } from "@/components/States";
import { useToast } from "@/components/Toast";
import { countOf, when } from "@/types";
import type { Department, Role, WorkspaceUser } from "@/types";
import { AnalyticsDrawer } from "./AnalyticsDrawer";

type Load = "loading" | "ready" | "failed";

/**
 * Archetype B · Collection — approvals and members, each a table of one
 * thing. Editing one opens a Configuration modal.
 */
export default function AdminScreen() {
  const { me } = useSession();
  const navigate = useNavigate();
  const toast = useToast();

  const [users, setUsers] = useState<WorkspaceUser[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [state, setState] = useState<Load>("loading");
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [editing, setEditing] = useState<WorkspaceUser | null>(null);
  const [showAnalytics, setShowAnalytics] = useState(false);

  const load = useCallback(() => {
    setState("loading");
    api
      .getWorkspaceUsers()
      .then((list: WorkspaceUser[]) => {
        setUsers(list);
        setState("ready");
      })
      .catch((e: Error) => {
        setError(e.message);
        setState("failed");
      });
    api.getDepartments().then(setDepartments).catch(() => {});
  }, []);

  useEffect(load, [load]);

  const pending = users.filter((u) => u.status === "pending_approval");
  const active = users.filter((u) => u.status !== "pending_approval");

  async function decide(id: number, approve: boolean, name: string) {
    setBusyId(id);
    setError("");
    try {
      if (approve) await api.approveUser(id);
      else await api.rejectUser(id);
      toast.push("ok", approve ? `${name} can now sign in.` : `${name}'s request was turned down.`, approve ? "Approved" : "Rejected");
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't go through.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <PageFrame
        eyebrow="Governance"
        title="Workspace admin"
        lede={
          state === "ready"
            ? `${countOf(active.length, "member")}${pending.length ? ` · ${pending.length} waiting for approval` : ""}`
            : "Who is in this workspace, and what they can reach."
        }
        action={
          <div className="row">
            <Button variant="quiet" onClick={() => navigate("/admin/departments")}>
              Departments
            </Button>
            <Button variant="quiet" onClick={() => setShowAnalytics(true)}>
              Analytics
            </Button>
          </div>
        }
      />

      {error && (
        <div style={{ marginBottom: "1rem" }}>
          <ErrorBox onRetry={load}>{error}</ErrorBox>
        </div>
      )}

      {state === "loading" && <SkeletonTable rows={5} cols={5} />}

      {state === "ready" && (
        <>
          {pending.length > 0 && (
            <div style={{ marginBottom: "var(--sec-gap)" }}>
              <h3 className="sec-title">Waiting for approval</h3>
              <Table head={["Name", "Email", "Requested", ""]}>
                {pending.map((u) => (
                  <tr key={u.id}>
                    <td>{u.name}</td>
                    <td className="f">{u.email}</td>
                    <td className="f">{when(u.created_at)}</td>
                    <td>
                      <div className="tbl-actions">
                        <Button
                          variant="quiet"
                          onClick={() => decide(u.id, true, u.name)}
                          loading={busyId === u.id}
                          loadingLabel="Approving"
                        >
                          Approve
                        </Button>
                        <Button variant="quiet" onClick={() => decide(u.id, false, u.name)} disabled={busyId === u.id}>
                          Reject
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </Table>
            </div>
          )}

          <h3 className="sec-title">Members</h3>
          {active.length === 0 ? (
            <Empty line="Nobody has joined this workspace yet." why="Members appear here once they sign up and are approved." />
          ) : (
            <Table head={["Name", "Email", "Role", "Department", "Status", ""]}>
              {active.map((u) => (
                <tr key={u.id}>
                  <td>
                    {u.name}
                    {u.id === me?.id && (
                      <>
                        {" "}
                        <Tag tone="acc">You</Tag>
                      </>
                    )}
                  </td>
                  <td className="f">{u.email}</td>
                  <td className="f">{u.role.replace("_", " ")}</td>
                  <td className="f">
                    {u.department_name ?? departments.find((d) => d.id === u.department_id)?.name ?? "—"}
                  </td>
                  <td>
                    {u.status === "active" ? <Tag tone="ok">Active</Tag> : <Tag tone="err">Suspended</Tag>}
                  </td>
                  <td>
                    <div className="tbl-actions">
                      <Button variant="quiet" onClick={() => setEditing(u)}>
                        Edit
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </>
      )}

      {editing && (
        <EditMember
          user={editing}
          departments={departments}
          isSelf={editing.id === me?.id}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}

      {showAnalytics && <AnalyticsDrawer onClose={() => setShowAnalytics(false)} />}
    </>
  );
}

function EditMember({
  user,
  departments,
  isSelf,
  onClose,
  onSaved,
}: {
  user: WorkspaceUser;
  departments: Department[];
  isSelf: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState(user.name);
  const [role, setRole] = useState<Role>(user.role);
  const [status, setStatus] = useState(user.status);
  const [deptId, setDeptId] = useState<number | "">(user.department_id ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    if (!name.trim()) {
      setError("A member needs a name.");
      return;
    }
    // Lockout guard: an admin cannot remove their own way back in.
    if (isSelf && status !== "active") {
      setError("You can't suspend your own account — another admin has to do it.");
      return;
    }
    if (isSelf && role !== "admin") {
      setError("You can't remove your own admin role — another admin has to do it.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      await api.updateWorkspaceUser(user.id, {
        name: name.trim(),
        role,
        status,
        department_id: deptId === "" ? null : Number(deptId),
      });
      toast.push("ok", `${name} was updated.`, "Saved");
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The change couldn't be saved.");
      setSaving(false);
    }
  }

  return (
    <Modal
      title={`Edit ${user.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} loading={saving} loadingLabel="Saving">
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

      <Field label="Name">
        {(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} />}
      </Field>

      <Field label="Role" hint="Admins govern the workspace. Management sees management-scoped documents.">
        {(id) => (
          <Select id={id} value={role} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="member">Member</option>
            <option value="management">Management</option>
            <option value="admin">Admin</option>
          </Select>
        )}
      </Field>

      <Field label="Department">
        {(id) => (
          <Select id={id} value={deptId} onChange={(e) => setDeptId(e.target.value ? Number(e.target.value) : "")}>
            <option value="">Unassigned</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        )}
      </Field>

      <Field label="Status">
        {(id) => (
          <Select id={id} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="active">Active — can sign in</option>
            <option value="suspended">Suspended — cannot sign in</option>
          </Select>
        )}
      </Field>
    </Modal>
  );
}
