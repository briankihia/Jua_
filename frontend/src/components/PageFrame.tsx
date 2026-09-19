import type { ReactNode } from "react";

type Props = {
  /** Where you are. Mono, uppercase. */
  eyebrow: string;
  /** What this is. Serif. */
  title: string;
  /** One sentence — often a live count or status. */
  lede?: ReactNode;
  /** Optional control pushed to the right of the title row. */
  action?: ReactNode;
};

/**
 * The page frame (§6). Every screen in the product opens identically.
 * This one pattern does more for consistency than anything else in the
 * design system — applied to a screen nobody specced, it still looks like Jua.
 */
export function PageFrame({ eyebrow, title, lede, action }: Props) {
  return (
    <div className="frame">
      <div className="row-between" style={{ alignItems: "flex-end" }}>
        <div style={{ minWidth: 0 }}>
          <span className="frame-eyebrow">{eyebrow}</span>
          <h2 className="frame-title">{title}</h2>
        </div>
        {action}
      </div>
      {lede && <p className="frame-lede">{lede}</p>}
    </div>
  );
}
