/**
 * Switch (§8): 34x19 pill. Always paired with a text label that states the
 * state — never colour alone (§11).
 */
export function Switch({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  /** Stated state, e.g. "Connected" / "Not connected". */
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className="sw-row"
      onClick={() => onChange(!checked)}
      style={disabled ? { opacity: 0.5, cursor: "not-allowed" } : undefined}
    >
      <span className="lbl">{label}</span>
      <span className={`sw ${checked ? "on" : ""}`.trim()} aria-hidden="true" />
    </button>
  );
}
