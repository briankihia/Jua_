import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useSession } from "@/session";
import { PageFrame } from "@/components/PageFrame";
import { Button } from "@/components/Button";
import { Switch } from "@/components/Switch";
import { Modal } from "@/components/Modal";
import { IconBox } from "@/components/Icon";
import { Tag } from "@/components/Table";
import { Empty, ErrorBox, Partial, Skeleton } from "@/components/States";
import { useToast } from "@/components/Toast";
import { countOf, when } from "@/types";
import type { Department, Msg, Thread } from "@/types";
import { Answer } from "./Answer";
import "./ask.css";

const EXAMPLES = [
  "What is the refund policy?",
  "When are reimbursements paid?",
  "Why is the cohort kickoff being delayed?",
];

const ACCEPT = ".pdf,.txt,.md,.docx";

type Attachment = {
  key: number;
  name: string;
  state: "indexing" | "done" | "failed";
  chunks?: number;
  error?: string;
};

let attachKey = 1;

export default function AskScreen() {
  const { me, credits, setCredits } = useSession();
  const toast = useToast();

  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<Msg[]>([]);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  const [loadingHistory, setLoadingHistory] = useState(true);

  const [isPrivate, setIsPrivate] = useState(false);
  const [scope, setScope] = useState("workspace");
  const [departments, setDepartments] = useState<Department[]>([]);

  const [threads, setThreads] = useState<Thread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [showThreads, setShowThreads] = useState(false);

  const [attachments, setAttachments] = useState<Attachment[]>([]);

  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const fetchThreads = useCallback(() => {
    api.threads().then(setThreads).catch(() => {});
  }, []);

  useEffect(() => {
    setLoadingHistory(true);
    Promise.all([
      api.history().then(setMessages).catch(() => setMessages([])),
      api.getDepartments().then(setDepartments).catch(() => setDepartments([])),
    ]).finally(() => setLoadingHistory(false));
    fetchThreads();
  }, [fetchThreads]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  async function selectThread(id: string) {
    try {
      const msgs = await api.history(id);
      setMessages(msgs);
      setActiveThreadId(id);
      setError("");
      setShowThreads(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That conversation couldn't be opened.");
    }
  }

  function newThread() {
    setMessages([]);
    setActiveThreadId(null);
    setAttachments([]);
    setError("");
    setShowThreads(false);
  }

  /**
   * Attach a document mid-conversation. It is ingested as private, which the
   * retrieval layer always includes for its own uploader — except under
   * department scope, which is called out below rather than failing quietly.
   */
  async function attach(files: FileList | null) {
    if (!files?.length) return;
    for (const file of Array.from(files)) {
      const key = attachKey++;
      setAttachments((a) => [...a, { key, name: file.name, state: "indexing" }]);
      try {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("visibility", "private");
        fd.append("is_personal", "false");
        fd.append("participants", "");
        const res = await api.ingest(fd);
        setAttachments((a) =>
          a.map((x) => (x.key === key ? { ...x, state: "done", chunks: res.chunks } : x)),
        );
        toast.push("ok", `${file.name} is indexed — you can ask about it now.`, "Attached");
      } catch (e) {
        setAttachments((a) =>
          a.map((x) =>
            x.key === key
              ? { ...x, state: "failed", error: e instanceof Error ? e.message : "Upload failed." }
              : x,
          ),
        );
      }
    }
    if (fileRef.current) fileRef.current.value = "";
  }

  async function ask(preset?: string) {
    const q = (preset ?? question).trim();
    if (!q || asking) return;

    setError("");
    setAsking(true);
    setMessages((m) => [...m, { role: "user", content: q }, { role: "assistant", content: "" }]);
    setQuestion("");

    try {
      const res = await api.queryStream(q, isPrivate, activeThreadId || undefined, scope);
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail || `The request failed (${res.status}).`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() || "";

        for (const ev of events) {
          const line = ev.replace(/^data: /, "").trim();
          if (!line) continue;
          const data = JSON.parse(line);

          if (data.type === "token") {
            setMessages((m) => {
              const c = [...m];
              c[c.length - 1] = { ...c[c.length - 1], content: c[c.length - 1].content + data.text };
              return c;
            });
          } else if (data.type === "done") {
            setMessages((m) => {
              const c = [...m];
              c[c.length - 1] = { ...c[c.length - 1], sources: data.sources };
              return c;
            });
            setCredits(data.credits_remaining);
            if (data.thread_id) setActiveThreadId(data.thread_id);
          } else if (data.type === "error") {
            throw new Error(data.message);
          }
        }
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : "The answer stopped partway.";
      setError(message);
      setMessages((m) => m.slice(0, -1));
    } finally {
      setAsking(false);
      fetchThreads();
    }
  }

  const myDept = departments.find((d) => d.id === me?.department_id);
  const canAsk = question.trim().length > 0 && !asking;

  const indexing = attachments.filter((a) => a.state === "indexing").length;
  const indexed = attachments.filter((a) => a.state === "done").length;
  const failed = attachments.filter((a) => a.state === "failed").length;
  /** An attachment is private, so department scope would exclude it. */
  const scopeHidesAttachments = indexed > 0 && scope === "department";

  const historyList = (
    <div className="hist-list">
      {threads.map((t) => (
        <button
          key={t.id}
          type="button"
          className={`hist-item ${t.id === activeThreadId ? "on" : ""}`.trim()}
          onClick={() => selectThread(t.id)}
        >
          <span className="t">{t.title}</span>
          <span className="w">{when(t.created_at)}</span>
        </button>
      ))}
    </div>
  );

  return (
    <>
      <PageFrame
        eyebrow="Workspace"
        title="What do you want to know?"
        lede={`${countOf(credits, "credit")} left this cycle`}
        action={
          <div className="row">
            {threads.length > 0 && (
              <Button
                variant="quiet"
                onClick={() => setShowThreads(true)}
                className="hist-btn"
              >
                History
              </Button>
            )}
            {messages.length > 0 && (
              <Button variant="quiet" onClick={newThread}>
                New conversation
              </Button>
            )}
          </div>
        }
      />

      <div className="ask-layout">
        <div className="ask-main">
          <div className="ask-input">
            <textarea
              rows={1}
              placeholder="Ask about contracts, policies, suppliers…"
              value={question}
              aria-label="Your question"
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  ask();
                }
              }}
            />

            <input
              ref={fileRef}
              type="file"
              accept={ACCEPT}
              multiple
              className="sr-only"
              onChange={(e) => attach(e.target.files)}
            />
            <button
              type="button"
              className="ask-attach"
              onClick={() => fileRef.current?.click()}
              disabled={indexing > 0}
              aria-label="Attach a document to this workspace"
            >
              <IconBox />
              {indexing > 0 ? "Indexing" : "Attach"}
            </button>

            <button type="button" className="ask-go" onClick={() => ask()} disabled={!canAsk}>
              {asking ? "Asking" : "↵ Ask"}
            </button>
          </div>

          {attachments.length > 0 && (
            <>
              <div className="attached">
                {attachments.map((a) => (
                  <span
                    key={a.key}
                    className={`att ${a.state === "done" ? "is-done" : ""} ${a.state === "failed" ? "is-failed" : ""}`.trim()}
                  >
                    {a.state === "indexing" && <span className="dots" aria-hidden="true" />}
                    <span className="n">{a.name}</span>
                    {a.state === "done" && <Tag tone="ok">{countOf(a.chunks ?? 0, "chunk")}</Tag>}
                    {a.state === "failed" && <Tag tone="err">Failed</Tag>}
                    {a.state !== "indexing" && (
                      <button
                        type="button"
                        className="x"
                        onClick={() => setAttachments((list) => list.filter((x) => x.key !== a.key))}
                        aria-label={`Dismiss ${a.name}`}
                      >
                        Dismiss
                      </button>
                    )}
                  </span>
                ))}
              </div>

              {failed > 0 && (
                <p className="mono-sm" style={{ color: "var(--err)", marginTop: ".6rem" }}>
                  {attachments.find((a) => a.state === "failed")?.error}
                </p>
              )}

              {(indexing > 0 || failed > 0) && (
                <div style={{ marginTop: ".6rem" }}>
                  <Partial done={indexed} running={indexing} failed={failed} />
                </div>
              )}

              {/* An attachment is private, so department scope would exclude it. */}
              {scopeHidesAttachments && (
                <p className="mono-sm" style={{ marginTop: ".6rem" }}>
                  Attachments are private, so this scope won't reach them.{" "}
                  <button
                    type="button"
                    style={{ color: "var(--acc)", font: "inherit" }}
                    onClick={() => setScope("workspace")}
                  >
                    Search the whole workspace instead
                  </button>
                </p>
              )}
            </>
          )}

          <div className="ask-opts">
            <Switch
              checked={isPrivate}
              onChange={setIsPrivate}
              label={isPrivate ? "Private — not shared with peers" : "Shared with peers"}
            />
            <div className="ask-scope">
              <span className="mono-sm">Scope</span>
              <select value={scope} onChange={(e) => setScope(e.target.value)} aria-label="Search scope">
                <option value="workspace">Entire workspace</option>
                {myDept && <option value="department">{myDept.name} department</option>}
                <option value="private">My private space</option>
              </select>
            </div>
          </div>

          {error && (
            <div style={{ marginTop: 16 }}>
              <ErrorBox onRetry={() => ask(messages[messages.length - 1]?.content)}>{error}</ErrorBox>
            </div>
          )}

          {loadingHistory ? (
            <div className="turns">
              <Skeleton h={22} w="48%" />
              <div className="panel skel-stack">
                <Skeleton h={10} w="18%" />
                <Skeleton h={14} w="92%" />
                <Skeleton h={14} w="84%" />
                <Skeleton h={14} w="61%" />
              </div>
            </div>
          ) : messages.length === 0 ? (
            <div style={{ marginTop: "var(--sec-gap)" }}>
              <Empty
                line="Nothing asked yet."
                why="Answers here are drawn from your workspace's documents and arrive tied to the ones they came from. When there's no grounding, Jua says so rather than guessing."
                action={
                  <div className="chips">
                    {EXAMPLES.map((ex) => (
                      <button key={ex} type="button" className="chip" onClick={() => ask(ex)}>
                        {ex}
                      </button>
                    ))}
                  </div>
                }
              />
            </div>
          ) : (
            <div className="turns">
              {messages.map((m, i) =>
                m.role === "user" ? (
                  <p key={i} className="turn-q">
                    {m.content}
                  </p>
                ) : (
                  <Answer
                    key={i}
                    content={m.content}
                    sources={m.sources}
                    streaming={asking && i === messages.length - 1}
                    onCopy={() => {
                      navigator.clipboard.writeText(m.content).then(
                        () => toast.push("ok", "Answer copied to your clipboard."),
                        () => toast.push("err", "Your browser blocked the copy."),
                      );
                    }}
                  />
                ),
              )}
              <div ref={endRef} />
            </div>
          )}
        </div>

        {/* Conversations — a Collection in the margin, not a second subject. */}
        <aside className="ask-history" aria-label="Conversations">
          <div className="hist-head">
            <span className="mono-sm">Conversations</span>
            {messages.length > 0 && (
              <button
                type="button"
                className="mono-sm"
                style={{ color: "var(--acc)" }}
                onClick={newThread}
              >
                New
              </button>
            )}
          </div>

          {loadingHistory ? (
            <div className="skel-stack">
              <Skeleton h={30} />
              <Skeleton h={30} />
              <Skeleton h={30} />
            </div>
          ) : threads.length === 0 ? (
            <p style={{ margin: 0, fontSize: ".82rem", color: "var(--muted)", lineHeight: 1.6 }}>
              Your past conversations collect here once you've asked something.
            </p>
          ) : (
            historyList
          )}
        </aside>
      </div>

      {showThreads && (
        <Modal title="Conversations" onClose={() => setShowThreads(false)}>
          {historyList}
        </Modal>
      )}
    </>
  );
}
