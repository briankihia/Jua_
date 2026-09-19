import { useState } from "react";
import { api } from "@/lib/api";
import { useSession } from "@/session";
import { Modal } from "@/components/Modal";
import { Button } from "@/components/Button";
import { Field, Select, Input, Checkbox, FieldGroup } from "@/components/Field";
import { ErrorBox } from "@/components/States";
import { useToast } from "@/components/Toast";
import type { Department } from "@/types";

export function UploadModal({
  departments,
  onClose,
  onDone,
}: {
  departments: Department[];
  onClose: () => void;
  onDone: () => void;
}) {
  const { me } = useSession();
  const toast = useToast();

  const [file, setFile] = useState<File | null>(null);
  const [visibility, setVisibility] = useState("private");
  const [departmentId, setDepartmentId] = useState<number | "">(me?.department_id || "");
  const [isPersonal, setIsPersonal] = useState(false);
  const [participants, setParticipants] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  /** Members may only file under their own department; admins categorise globally. */
  const canPickDepartment = me?.role === "admin" || me?.role === "management";
  const ownDept = departments.find((d) => d.id === me?.department_id);

  async function upload() {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("visibility", visibility);
      if (visibility === "department" && departmentId) fd.append("department_id", String(departmentId));
      fd.append("is_personal", String(isPersonal));
      fd.append("participants", participants);

      const name = file.name;
      const res = await api.ingest(fd);
      const auto = res.is_personal && !isPersonal ? ", auto-flagged as personal" : "";
      toast.push("ok", `${name} is indexed — ${res.chunks} chunks, ${res.visibility}${auto}.`, "Indexed");
      onDone();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The upload didn't complete.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Add a document"
      onClose={onClose}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={upload} disabled={!file} loading={busy} loadingLabel="Indexing">
            Upload and index
          </Button>
        </>
      }
    >
      {error && (
        <div style={{ marginBottom: "1rem" }}>
          <ErrorBox>{error}</ErrorBox>
        </div>
      )}

      <FieldGroup legend="The file">
        <Field label="Document" hint="PDF, Markdown, plain text or Word.">
          {(id) => (
            <Input
              id={id}
              type="file"
              accept=".pdf,.txt,.md,.docx"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          )}
        </Field>
      </FieldGroup>

      <FieldGroup legend="Who can retrieve it">
        <Field label="Visibility">
          {(id) => (
            <Select id={id} value={visibility} onChange={(e) => setVisibility(e.target.value)}>
              <option value="private">Private — only you</option>
              <option value="management">Management</option>
              <option value="workspace">The whole workspace</option>
              <option value="department">A single department</option>
            </Select>
          )}
        </Field>

        {visibility === "department" && (
          <Field
            label="Department"
            hint={canPickDepartment ? undefined : "Members file under their own department."}
          >
            {(id) =>
              canPickDepartment ? (
                <Select
                  id={id}
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value ? Number(e.target.value) : "")}
                >
                  <option value="">Select a department</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input id={id} value={ownDept?.name ?? "Unassigned"} readOnly />
              )
            }
          </Field>
        )}
      </FieldGroup>

      <FieldGroup legend="Handling">
        <Checkbox
          checked={isPersonal}
          onChange={setIsPersonal}
          label="This is a personal conversation — mask its content"
        />
        {isPersonal && (
          <div style={{ marginTop: "1rem" }}>
            <Field label="Participants" hint="Jua points people at them instead of quoting the conversation.">
              {(id) => (
                <Input
                  id={id}
                  placeholder="Kyle, Felicity"
                  value={participants}
                  onChange={(e) => setParticipants(e.target.value)}
                />
              )}
            </Field>
          </div>
        )}
      </FieldGroup>
    </Modal>
  );
}
