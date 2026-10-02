import type { ButtonHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "quiet" | "danger";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  /** Shows the inline spinner and disables the button. Spinners live only in buttons (§8). */
  loading?: boolean;
  /** Present participle shown while loading — "Saving", "Signing in". */
  loadingLabel?: string;
  /** Fills its container. */
  block?: boolean;
  /** Filled red. Only for confirmed destruction inside a modal (§8). */
  confirm?: boolean;
  children?: ReactNode;
};

const CLASS: Record<Variant, string> = {
  primary: "btn",
  quiet: "btn-quiet",
  danger: "btn-danger",
};

export function Button({
  variant = "primary",
  loading = false,
  loadingLabel,
  block = false,
  confirm = false,
  className = "",
  disabled,
  children,
  type = "button",
  ...rest
}: Props) {
  const classes = [
    CLASS[variant],
    block ? "btn-block" : "",
    confirm && variant === "danger" ? "is-confirm" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button type={type} className={classes} disabled={disabled || loading} {...rest}>
      {loading && <span className="spin" aria-hidden="true" />}
      <span>{loading && loadingLabel ? loadingLabel : children}</span>
    </button>
  );
}
