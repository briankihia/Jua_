import type { ReactNode } from "react";

/**
 * The four states (§9). No screen ships with only the happy path.
 */

/**
 * 1. Empty — a serif sentence saying what would be here and why it isn't,
 * plus exactly one primary action. No illustration, no fake demo data.
 */
export function Empty({
  line,
  why,
  action,
}: {
  line: string;
  why?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="state-empty">
      <p>{line}</p>
      {why && <p className="why">{why}</p>}
      {action}
    </div>
  );
}

/** 2. Loading — skeletons at the real content's dimensions. */
export function Skeleton({ h = 16, w = "100%" }: { h?: number | string; w?: number | string }) {
  return <div className="skel" style={{ height: h, width: w }} aria-hidden="true" />;
}

/** A skeleton shaped like a table: header row plus n body rows. */
export function SkeletonTable({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div className="tbl-scroll" aria-busy="true" aria-label="Loading">
      <div style={{ padding: "0.7rem 0.8rem", borderBottom: "1px solid var(--line)" }}>
        <Skeleton h={10} w={`${Math.min(90, cols * 14)}%`} />
      </div>
      <div className="skel-stack" style={{ padding: "0.85rem 0.8rem" }}>
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} h={14} w={`${92 - i * 6}%`} />
        ))}
      </div>
    </div>
  );
}

/** A skeleton shaped like a gallery of cards. */
export function SkeletonCards({ count = 3 }: { count?: number }) {
  return (
    <div className="cards" aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="panel skel-stack">
          <Skeleton h={26} w={26} />
          <Skeleton h={14} w="55%" />
          <Skeleton h={38} w="100%" />
          <Skeleton h={10} w="35%" />
        </div>
      ))}
    </div>
  );
}

/**
 * 3. Error — --err hairline box at 7% fill, plain sentence, retry action.
 * Never a stack trace, never "something went wrong".
 */
export function ErrorBox({ children, onRetry }: { children: ReactNode; onRetry?: () => void }) {
  return (
    <div className="state-err" role="alert">
      <p>{children}</p>
      {onRetry && (
        <button type="button" className="btn-quiet" onClick={onRetry} style={{ minHeight: 0, padding: ".3rem .5rem" }}>
          Try again
        </button>
      )}
    </div>
  );
}

export function OkBox({ children }: { children: ReactNode }) {
  return (
    <div className="state-ok" role="status">
      <p>{children}</p>
    </div>
  );
}

/**
 * 4. Partial — some rows done, some in progress, some failed.
 * Real products live here.
 */
export function Partial({ done, running, failed }: { done: number; running: number; failed: number }) {
  if (!running && !failed) return null;
  return (
    <div className="state-partial">
      <span>{done} ready</span>
      {running > 0 && (
        <>
          <span aria-hidden="true">·</span>
          <span style={{ color: "var(--acc)" }}>{running} in progress</span>
        </>
      )}
      {failed > 0 && (
        <>
          <span aria-hidden="true">·</span>
          <span style={{ color: "var(--err)" }}>{failed} failed</span>
        </>
      )}
    </div>
  );
}

/**
 * Permission denied — say who can grant it (§9). A tier-gated screen is
 * hidden entirely rather than rendered empty, so this is only for the
 * role-gated case.
 */
export function Denied({ what, whoCanGrant = "a workspace admin" }: { what: string; whoCanGrant?: string }) {
  return (
    <div className="state-denied">
      <p>{what} is not available to your role.</p>
      <p className="why" style={{ color: "var(--muted)", fontSize: ".88rem", maxWidth: "54ch", margin: 0 }}>
        Ask {whoCanGrant} to change your role if you need access.
      </p>
    </div>
  );
}
