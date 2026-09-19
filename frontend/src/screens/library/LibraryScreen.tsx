import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { useSession } from "@/session";
import { PageFrame } from "@/components/PageFrame";
import { Button } from "@/components/Button";
import { Table, Tag } from "@/components/Table";
import { Empty, ErrorBox, Partial, SkeletonTable } from "@/components/States";
import { countOf } from "@/types";
import type { Department, Doc } from "@/types";
import { UploadModal } from "./UploadModal";

type Load = "loading" | "ready" | "failed";

/** Visibility reads as a word, never as a colour alone (§11). */
function visibilityTone(v: string) {
  if (v === "workspace") return "acc" as const;
  if (v === "private") return "muted" as const;
  return "muted" as const;
}

export default function LibraryScreen() {
  const { me } = useSession();
  const navigate = useNavigate();

  const [docs, setDocs] = useState<Doc[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [state, setState] = useState<Load>("loading");
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);

  const load = useCallback(() => {
    setState("loading");
    api
      .documents()
      .then((d: Doc[]) => {
        setDocs(d);
        setState("ready");
      })
      .catch((e: Error) => {
        setError(e.message);
        setState("failed");
      });
    api.getDepartments().then(setDepartments).catch(() => {});
  }, []);

  useEffect(load, [load]);

  const isAdmin = me?.role === "admin";
  const indexed = docs.filter((d) => (d.chunks ?? 0) > 0);
  const embedding = docs.filter((d) => (d.chunks ?? 0) === 0);
  const deptName = (id?: number | null) => departments.find((d) => d.id === id)?.name;

  return (
    <>
      <PageFrame
        eyebrow="Knowledge"
        title="Library"
        lede={
          state === "ready"
            ? `Everything Jua can answer from. ${countOf(docs.length, "document")} · stored in your own account.`
            : "Everything Jua can answer from."
        }
        action={<Button onClick={() => setUploading(true)}>Add document</Button>}
      />

      {state === "failed" && <ErrorBox onRetry={load}>{error}</ErrorBox>}

      {state === "loading" && <SkeletonTable rows={6} cols={5} />}

      {state === "ready" && docs.length === 0 && (
        <Empty
          line="There's nothing indexed yet."
          why="Jua answers only from documents it can point back to, so the library is empty until you add the first one."
          action={<Button onClick={() => setUploading(true)}>Add your first document</Button>}
        />
      )}

      {state === "ready" && docs.length > 0 && (
        <>
          <Partial done={indexed.length} running={embedding.length} failed={0} />
          <Table head={["Document", "Visibility", "Uploaded by", "Chunks", "Status"]}>
            {docs.map((d) => (
              <tr key={d.id} className="is-clickable" onClick={() => navigate(`/library/${d.id}`)}>
                <td>
                  {d.source}
                  {d.is_personal && (
                    <>
                      {" "}
                      <Tag>Personal</Tag>
                    </>
                  )}
                </td>
                <td>
                  <Tag tone={visibilityTone(d.visibility)}>
                    {d.visibility === "department" ? deptName(d.department_id) ?? "Department" : d.visibility}
                  </Tag>
                </td>
                <td className="f">{d.mine ? "You" : d.uploader}</td>
                <td className="num">{d.chunks ? d.chunks.toLocaleString() : "—"}</td>
                <td>
                  {d.chunks > 0 ? <Tag tone="ok">Indexed</Tag> : <Tag tone="acc">Embedding</Tag>}
                </td>
              </tr>
            ))}
          </Table>

          <p className="mono-sm" style={{ marginTop: "1rem" }}>
            {isAdmin
              ? "You see every document in the workspace and can change where each one sits."
              : "You see workspace documents, your department's, and your own."}
          </p>
        </>
      )}

      {uploading && (
        <UploadModal departments={departments} onClose={() => setUploading(false)} onDone={load} />
      )}
    </>
  );
}
