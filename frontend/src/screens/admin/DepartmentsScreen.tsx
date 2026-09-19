import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { PageFrame } from "@/components/PageFrame";
import { Button } from "@/components/Button";
import { Table } from "@/components/Table";
import { Field, Input, FieldGroup } from "@/components/Field";
import { Empty, ErrorBox, SkeletonTable } from "@/components/States";
import { useToast } from "@/components/Toast";
import { countOf } from "@/types";
import type { Department, WorkspaceUser } from "@/types";

/** Archetype E · Configuration — one group, save pinned to it. */
export default function DepartmentsScreen() {
  const navigate = useNavigate();
  const toast = useToast();

  const [departments, setDepartments] = useState<Department[]>([]);
  const [users, setUsers] = useState<WorkspaceUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    Promise.all([
      api.getDepartments().then(setDepartments),
      api.getWorkspaceUsers().then(setUsers).catch(() => setUsers([])),
    ])
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  async function create() {
    const clean = name.trim();
    if (!clean) {
      setError("Give the department a name.");
      return;
    }
    if (departments.some((d) => d.name.toLowerCase() === clean.toLowerCase())) {
      setError(`There's already a department called ${clean}.`);
      return;
    }
    setCreating(true);
    setError("");
    try {
      await api.createDepartment(clean);
      toast.push("ok", `${clean} was created. Members can now be assigned to it.`, "Created");
      setName("");
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The department couldn't be created.");
    } finally {
      setCreating(false);
    }
  }

  const headcount = (id: number) => users.filter((u) => u.department_id === id).length;

  return (
    <>
      <PageFrame
        eyebrow="Governance"
        title="Departments"
        lede="A department scopes what its members can retrieve. Documents filed to one are invisible to everyone outside it, apart from admins and management."
        action={
          <Button variant="quiet" onClick={() => navigate("/admin")}>
            Back to admin
          </Button>
        }
      />

      {error && (
        <div style={{ marginBottom: "1rem" }}>
          <ErrorBox>{error}</ErrorBox>
        </div>
      )}

      <FieldGroup legend="Add a department">
        <div className="row" style={{ alignItems: "flex-start" }}>
          <div style={{ flex: 1, minWidth: "min(100%, 260px)" }}>
            <Field label="Name">
              {(id) => (
                <Input
                  id={id}
                  value={name}
                  placeholder="Finance"
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && create()}
                />
              )}
            </Field>
          </div>
          <Button onClick={create} loading={creating} loadingLabel="Creating">
            Create
          </Button>
        </div>
      </FieldGroup>

      <h3 className="sec-title">Existing departments</h3>
      {loading ? (
        <SkeletonTable rows={3} cols={2} />
      ) : departments.length === 0 ? (
        <Empty
          line="There are no departments yet."
          why="Without one, every document is scoped to the workspace, to management, or to a single person."
        />
      ) : (
        <Table head={["Department", "Members"]}>
          {departments.map((d) => (
            <tr key={d.id}>
              <td>{d.name}</td>
              <td className="f">{countOf(headcount(d.id), "member")}</td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
