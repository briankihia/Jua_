import type { HTMLAttributes, ReactNode } from "react";

/** Panel — anything sitting on the page surface. */
export function Panel({ className = "", children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`panel ${className}`.trim()} {...rest}>
      {children}
    </div>
  );
}

/** Gallery grid (§7-C): 1 / 2 / 3 columns at 0 / 680 / 1200px, gap 12px. */
export function Cards({ className = "", children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`cards ${className}`.trim()} {...rest}>
      {children}
    </div>
  );
}

/**
 * Card (§8): glyph square, 500-weight title, optional control pushed right,
 * muted description that flexes, mono status line last. Every card in a
 * gallery is identical in structure so they stretch to equal height.
 */
export function Card({
  glyph,
  title,
  control,
  description,
  status,
  children,
  onClick,
}: {
  glyph: ReactNode;
  title: string;
  control?: ReactNode;
  description?: ReactNode;
  /** Mono status line. Always last. */
  status?: ReactNode;
  children?: ReactNode;
  onClick?: () => void;
}) {
  return (
    <div className="card" onClick={onClick} style={onClick ? { cursor: "pointer" } : undefined}>
      <div className="card-top">
        <span className="card-glyph" aria-hidden="true">
          {glyph}
        </span>
        <h4>{title}</h4>
        {control && <span className="push">{control}</span>}
      </div>
      {description && <p>{description}</p>}
      {children}
      {status && <span className="card-status">{status}</span>}
    </div>
  );
}
