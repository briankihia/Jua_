import { useState } from "react";
import { useToast } from "@/components/Toast";

/** A value the user has to move somewhere else. Mono, selectable, copyable. */
export function Copyable({ label, value, multiline = false }: { label: string; value: string; multiline?: boolean }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);

  function copy() {
    navigator.clipboard.writeText(value).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      },
      () => toast.push("err", "Your browser blocked the copy. Select the text instead."),
    );
  }

  return (
    <div className="field">
      <div className="row-between" style={{ marginBottom: ".45rem" }}>
        <span className="mono-sm">{label}</span>
        <button type="button" className="mono-sm" onClick={copy} style={{ color: copied ? "var(--ok)" : "var(--acc)" }}>
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre
        style={{
          margin: 0,
          background: "var(--ink)",
          border: "1px solid var(--line)",
          borderRadius: "var(--r)",
          padding: ".8rem 1rem",
          fontFamily: "var(--mono)",
          fontSize: ".72rem",
          lineHeight: 1.7,
          color: "rgba(244,241,234,.8)",
          overflowX: "auto",
          whiteSpace: multiline ? "pre" : "pre-wrap",
          wordBreak: multiline ? "normal" : "break-all",
        }}
      >
        {value}
      </pre>
    </div>
  );
}
