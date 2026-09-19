import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";

export type ToastKind = "ok" | "err";
export type Toast = { id: number; kind: ToastKind; eyebrow: string; text: string };

type Ctx = {
  /** Replaces the old `msg.startsWith("⚠️")` string-sniffing with a real kind. */
  push: (kind: ToastKind, text: string, eyebrow?: string) => void;
};

const ToastCtx = createContext<Ctx>({ push: () => {} });

export function useToast() {
  return useContext(ToastCtx);
}

let nextId = 1;

export function ToastHost({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const push = useCallback((kind: ToastKind, text: string, eyebrow?: string) => {
    const id = nextId++;
    setToasts((t) => [...t, { id, kind, eyebrow: eyebrow ?? (kind === "ok" ? "Done" : "Problem"), text }]);
  }, []);

  const dismiss = useCallback((id: number) => {
    setToasts((t) => t.filter((x) => x.id !== id));
  }, []);

  return (
    <ToastCtx.Provider value={{ push }}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} onDismiss={dismiss} />
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/** Auto-dismiss at 5s except on error (§8). */
function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: (id: number) => void }) {
  useEffect(() => {
    if (toast.kind === "err") return;
    const t = setTimeout(() => onDismiss(toast.id), 5000);
    return () => clearTimeout(t);
  }, [toast, onDismiss]);

  return (
    <div className={`toast ${toast.kind}`} onClick={() => onDismiss(toast.id)}>
      <span className="eyebrow">{toast.eyebrow}</span>
      <p>{toast.text}</p>
    </div>
  );
}
