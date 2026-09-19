import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "@/lib/api";
import { useSession } from "@/session";
import { PageFrame } from "@/components/PageFrame";
import { Button } from "@/components/Button";
import { Panel } from "@/components/Surface";
import { KeyValue, Tag } from "@/components/Table";
import { Modal } from "@/components/Modal";
import { Field, Input, Select, Textarea, Checkbox, FieldGroup } from "@/components/Field";
import { ErrorBox, Skeleton } from "@/components/States";
import { useToast } from "@/components/Toast";
import type { Department } from "@/types";

type Detail = {
  id: number;
  source: string;
  content: string;
  visibility: string;
  is_personal: boolean;
  participants: string;
  mine: boolean;
  department_id: number | null;
};

const BLANK: Detail = {
  id: 0,
  source: "",
  content: "",
  visibility: "private",
  is_personal: false,
  participants: "",
  mine: true,
  department_id: null,
};

/**
 * Archetype D · Record — one object in depth.
 * Page frame -> key/value block -> related content -> destructive actions last.
 */
export default function DocumentScreen() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { me } = useSession();
  const toast = useToast();

  const isNew = id === "new";
  const [doc, setDoc] = useState<Detail | null>(isNew ? BLANK : null);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(isNew);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(() => {
    if (isNew) return;
    setError("");
    api
      .getDocument(Number(id))
      .then(setDoc)
      .catch((e: Error) => setError(e.message));
  }, [id, isNew]);

  useEffect(() => {
    load();
    api.getDepartments().then(setDepartments).catch(() => {});
  }, [load]);

  const isAdmin = me?.role === "admin";
  const mayEdit = !!doc && (doc.mine || isAdmin);
  const deptName = departments.find((d) => d.id === doc?.department_id)?.name;

  function patch(next: Partial<Detail>) {
    setDoc((d) => (d ? { ...d, ...next } : d));
  }

  async function save() {
    if (!doc) return;
    if (!doc.source.trim()) {
      setError("Give the document a name before saving.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const body = {
        content: doc.content,
        visibility: doc.visibility,
        is_personal: doc.is_personal,
        participants: doc.participants,
        department_id: doc.visibility === "department" ? doc.department_id : null,
      };
      if (isNew) {
        const created = await api.createDoc({ source: doc.source.trim(), ...body });
        toast.push("ok", `${doc.source} is indexed and answerable.`, "Saved");
        navigate(`/library/${created.id}`, { replace: true });
      } else {
        await api.updateDocText(doc.id, body);
        toast.push("ok", "Your changes are indexed.", "Saved");
        setEditing(false);
        load();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "The document couldn't be saved.");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!doc) return;
    setDeleting(true);
    try {
      await api.deleteDoc(doc.id);
      toast.push("ok", `${doc.source} was removed from the library.`, "Deleted");
      navigate("/library", { replace: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : "The document couldn't be deleted.");
      setDeleting(false);
      setConfirmDelete(false);
    }
  }

  if (error && !doc) {
    return (
      <>
        <PageFrame eyebrow="Knowledge" title="Document" />
        <ErrorBox onRetry={load}>{error}</ErrorBox>
        <div style={{ marginTop: "1rem" }}>
          <Button variant="quiet" onClick={() => navigate("/library")}>
            Back to library
          </Button>
        </div>
      </>
    );
  }

  if (!doc) {
    return (
      <>
        <PageFrame eyebrow="Knowledge" title="Document" />
        <div className="skel-stack">
          <Skeleton h={120} />
          <Skeleton h={220} />
        </div>
      </>
    );
  }

  return (
    <>
      <PageFrame
        eyebrow="Knowledge · Document"
        title={isNew ? "New note" : doc.source}
        lede={
          isNew
            ? "Written here, indexed on save, answerable immediately."
            : doc.is_personal
              ? "A personal conversation. Its content is masked in answers — Jua points at the participants instead."
              : "Stored in your bucket, indexed in your account."
        }
        action={
          <Button variant="quiet" onClick={() => navigate("/library")}>
            Back to library
          </Button>
        }
      />

      {error && (
        <div style={{ marginBottom: "1rem" }}>
          <ErrorBox>{error}</ErrorBox>
        </div>
      )}

      {editing ? (
        <>
          <FieldGroup legend="The document">
            {isNew && (
              <Field label="Name">
                {(fid) => (
                  <Input
                    id={fid}
                    value={doc.source}
                    placeholder="Travel policy.md"
                    onChange={(e) => patch({ source: e.target.value })}
                  />
                )}
              </Field>
            )}
            <Field label="Content" hint="Markdown. Front matter overrides the settings below.">
              {(fid) => (
                <Textarea
                  id={fid}
                  value={doc.content}
                  rows={16}
                  onChange={(e) => patch({ content: e.target.value })}
                />
              )}
            </Field>
          </FieldGroup>

          <FieldGroup legend="Who can retrieve it">
            <Field label="Visibility">
              {(fid) => (
                <Select id={fid} value={doc.visibility} onChange={(e) => patch({ visibility: e.target.value })}>
                  <option value="private">Private — only you</option>
                  <option value="management">Management</option>
                  <option value="workspace">The whole workspace</option>
                  <option value="department">A single department</option>
                </Select>
              )}
            </Field>
            {doc.visibility === "department" && (
              <Field label="Department">
                {(fid) => (
                  <Select
                    id={fid}
                    value={doc.department_id ?? ""}
                    onChange={(e) => patch({ department_id: e.target.value ? Number(e.target.value) : null })}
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
            <Checkbox
              checked={doc.is_personal}
              onChange={(v) => patch({ is_personal: v })}
              label="This is a personal conversation — mask its content"
            />
            {doc.is_personal && (
              <div style={{ marginTop: "1rem" }}>
                <Field label="Participants">
                  {(fid) => (
                    <Input
                      id={fid}
                      value={doc.participants}
                      placeholder="Kyle, Felicity"
                      onChange={(e) => patch({ participants: e.target.value })}
                    />
                  )}
                </Field>
              </div>
            )}
          </FieldGroup>

          <div className="row">
            <Button onClick={save} loading={saving} loadingLabel="Saving">
              {isNew ? "Create and index" : "Save changes"}
            </Button>
            <Button
              variant="quiet"
              onClick={() => {
                if (isNew) navigate("/library");
                else {
                  setEditing(false);
                  load();
                }
              }}
            >
              Cancel
            </Button>
          </div>
        </>
      ) : (
        <>
          <Panel>
            <KeyValue
              rows={[
                ["Visibility", doc.visibility === "department" ? (deptName ?? "Department") : doc.visibility],
                ["Uploaded by", doc.mine ? "You" : "A colleague"],
                ["Handling", doc.is_personal ? "Masked — personal conversation" : "Quoted in answers"],
                ...(doc.is_personal && doc.participants
                  ? ([["Participants", doc.participants]] as [string, string][])
                  : []),
                ["Content", `${doc.content.length.toLocaleString()} characters`],
              ]}
            />
          </Panel>

          {doc.content && (
            <div style={{ marginTop: "var(--sec-gap)" }}>
              <h3 className="sec-title">Content</h3>
              <Panel>
                <pre
                  style={{
                    margin: 0,
                    whiteSpace: "pre-wrap",
                    fontFamily: "var(--mono)",
                    fontSize: ".78rem",
                    lineHeight: 1.7,
                    color: "rgba(244,241,234,.8)",
                  }}
                >
                  {doc.content}
                </pre>
              </Panel>
            </div>
          )}

          {mayEdit && (
            <>
              <div className="row" style={{ marginTop: "var(--sec-gap)" }}>
                <Button onClick={() => setEditing(true)}>Edit</Button>
                {isAdmin && doc.visibility !== "workspace" && (
                  <Button
                    variant="quiet"
                    onClick={async () => {
                      await api.updateDoc(doc.id, "workspace");
                      toast.push("ok", `${doc.source} is now visible to the whole workspace.`, "Promoted");
                      load();
                    }}
                  >
                    Promote to workspace
                  </Button>
                )}
              </div>

              {/* Destructive actions last (§7-D). */}
              <div className="fieldset is-destructive" style={{ marginTop: "var(--sec-gap)" }}>
                <span className="mono-sm" style={{ color: "var(--err)", display: "block", marginBottom: ".6rem" }}>
                  Remove
                </span>
                <p style={{ margin: "0 0 1rem", fontSize: ".86rem", color: "var(--muted)", maxWidth: "54ch" }}>
                  Deleting removes the document and its chunks from the index. Answers that cited it will
                  stop citing it.
                </p>
                <Button variant="danger" onClick={() => setConfirmDelete(true)}>
                  Delete this document
                </Button>
              </div>
            </>
          )}
        </>
      )}

      {confirmDelete && (
        <Modal
          title="Delete this document?"
          destructive
          onClose={() => setConfirmDelete(false)}
          footer={
            <>
              <Button variant="quiet" onClick={() => setConfirmDelete(false)}>
                Keep it
              </Button>
              <Button variant="danger" confirm onClick={remove} loading={deleting} loadingLabel="Deleting">
                Delete {doc.source}
              </Button>
            </>
          }
        >
          <p style={{ margin: 0, fontSize: ".9rem", lineHeight: 1.7, color: "rgba(244,241,234,.8)" }}>
            {doc.source} and its {doc.content.length > 0 ? "indexed chunks" : "index entry"} will be removed.
            This can't be undone.
          </p>
        </Modal>
      )}
    </>
  );
}
