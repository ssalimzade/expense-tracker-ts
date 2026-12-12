import { useRef, useState } from "react";

interface Props {
  value: number | null;
  /** Fired on every keystroke with the parsed number (for live recalculation). */
  onLiveChange?: (n: number) => void;
  /** Fired on blur / Enter with the final value. */
  onCommit: (n: number | null) => void;
  allowEmpty?: boolean;
  /** Force the stored value negative (repayments). Display is always positive. */
  forceNegative?: boolean;
  className?: string;
  placeholder?: string;
  /** Accessible name, for a field with no visible label. */
  ariaLabel?: string;
  /** Size the field to its text (for figures inline in a sentence). */
  autoSize?: boolean;
}

/**
 * Text input that shows a glued "£200" at rest and a raw editable number on focus.
 * The £ sits immediately before the digits, right-aligned, so it never drifts.
 */
export default function CurrencyInput({
  value,
  onLiveChange,
  onCommit,
  allowEmpty = false,
  forceNegative = false,
  className = "",
  placeholder = "—",
  autoSize = false,
  ariaLabel,
}: Props) {
  const [editing, setEditing] = useState(false);
  const [raw, setRaw] = useState("");
  // Only commit when actually typed into, so clicking in/out doesn't re-save.
  const touched = useRef(false);
  // Capture value at focus time; onLiveChange mutates the prop before blur fires.
  const valueAtFocus = useRef<number | null>(null);

  const display =
    value === null || value === undefined
      ? ""
      : `£${Math.abs(value).toLocaleString("en-GB", { maximumFractionDigits: 2 })}`;

  const parse = (s: string): number | null => {
    const cleaned = s.replace(/[^0-9.]/g, "");
    if (cleaned === "") return allowEmpty ? null : 0;
    const n = parseFloat(cleaned);
    if (!Number.isFinite(n)) return allowEmpty ? null : 0;
    return forceNegative ? -Math.abs(n) : n;
  };

  const input = (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      value={editing ? raw : display}
      placeholder={editing ? "" : placeholder}
      onFocus={(e) => {
        setEditing(true);
        touched.current = false;
        valueAtFocus.current = value ?? null;
        setRaw(value === null || value === undefined ? "" : String(Math.abs(value)));
        requestAnimationFrame(() => e.target.select());
      }}
      onChange={(e) => {
        touched.current = true;
        setRaw(e.target.value);
        const n = parse(e.target.value);
        if (onLiveChange && n !== null) onLiveChange(n);
      }}
      onBlur={() => {
        setEditing(false);
        if (!touched.current) return;
        const n = parse(raw);
        if (n !== valueAtFocus.current) onCommit(n);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setEditing(false);
          (e.target as HTMLInputElement).blur();
        }
      }}
      onWheel={(e) => (e.target as HTMLInputElement).blur()}
      className={autoSize ? `absolute inset-0 h-full w-full px-1 ${className}` : className}
    />
  );
  if (!autoSize) return input;
  // A hidden copy of the text sets the width; the field sits exactly over it.
  // The padding (cancelled by negative margins) makes a bigger tap area without moving the text.
  return (
    <span className="relative -mx-1 -my-1 inline-block px-1 py-1">
      <span aria-hidden className={`invisible whitespace-pre pr-0.5 ${className}`}>
        {(editing ? raw : display) || placeholder}
      </span>
      {input}
    </span>
  );
}
