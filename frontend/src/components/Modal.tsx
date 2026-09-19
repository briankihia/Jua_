import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

/**
 * Modal (§8): --ink-2 panel, --line border, max-width 480px, page behind
 * dimmed to rgba(10,12,17,.7) with no blur. Escape and backdrop close it
 * unless it is destructive. Never nest modals.
 */
export function Modal({
  title,
  onClose,
  children,
  footer,
  wide = false,
  /** Destructive modals do not close on Escape or backdrop click. */
  destructive = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  destructive?: boolean;
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (destructive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, destructive]);

  // Move focus into the dialog so keyboard users land inside it.
  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  return (
    <div
      className="modal-scrim"
      onClick={destructive ? undefined : onClose}
      role="presentation"
    >
      <div
        ref={panelRef}
        className={`modal ${wide ? "is-wide" : ""}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h3 className="modal-title">{title}</h3>
          <button type="button" className="modal-close" onClick={onClose}>
            Close
          </button>
        </div>
        {children}
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}
