import { useId, useState } from "react";
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

type FieldShellProps = {
  label: string;
  /** Error text — names the problem and the fix in one line (§8). */
  error?: string | null;
  /** Passed validation. Renders the 50%-opacity green border. */
  valid?: boolean;
  hint?: ReactNode;
  children: (id: string) => ReactNode;
};

/**
 * Field (§8): mono label -> input -> error animating from max-height:0.
 * Validate on blur, re-validate on input once a field has already failed.
 */
export function Field({ label, error, valid = false, hint, children }: FieldShellProps) {
  const id = useId();
  const cls = ["field", error ? "bad" : "", valid && !error ? "good" : ""].filter(Boolean).join(" ");
  return (
    <div className={cls}>
      <label className="mono-sm" htmlFor={id}>
        {label}
      </label>
      <div className="field-wrap">{children(id)}</div>
      <div className="field-err" role={error ? "alert" : undefined}>
        {error}
      </div>
      {hint && <div className="field-hint">{hint}</div>}
    </div>
  );
}

export function Input({ className = "", ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`inp ${className}`.trim()} {...rest} />;
}

export function Textarea({ className = "", ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`inp ${className}`.trim()} {...rest} />;
}

export function Select({ className = "", children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={`inp ${className}`.trim()} {...rest}>
      {children}
    </select>
  );
}

/** Password input with the mock's Show/Hide affordance. */
export function PasswordInput({ className = "", ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  const [shown, setShown] = useState(false);
  return (
    <>
      <input
        className={`inp ${className}`.trim()}
        type={shown ? "text" : "password"}
        style={{ paddingRight: "4rem" }}
        {...rest}
      />
      <button
        type="button"
        className="field-peek"
        onClick={() => setShown((s) => !s)}
        aria-label={shown ? "Hide password" : "Show password"}
      >
        {shown ? "Hide" : "Show"}
      </button>
    </>
  );
}

/** Checkbox. Always carries a text label stating what it does. */
export function Checkbox({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      className={`check ${checked ? "on" : ""}`.trim()}
      onClick={() => onChange(!checked)}
    >
      <span className="box" aria-hidden="true" />
      {label}
    </button>
  );
}

/** Configuration group (§7-E): a mono legend per group. */
export function FieldGroup({
  legend,
  destructive = false,
  children,
}: {
  legend: string;
  destructive?: boolean;
  children: ReactNode;
}) {
  return (
    <fieldset className={`fieldset ${destructive ? "is-destructive" : ""}`.trim()}>
      <legend>{legend}</legend>
      {children}
    </fieldset>
  );
}
