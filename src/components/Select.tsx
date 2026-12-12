import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface SelectOption {
  value: string;
  label: string;
  /** Shown on the closed control instead of `label` — e.g. a child's parent too. */
  selectedLabel?: string;
  /** A child of the option above it: indented in the menu. */
  indent?: boolean;
  /** A parent of the indented options below it: set in a stronger weight. */
  group?: boolean;
}

interface Props {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  className?: string;
  capitalize?: boolean;
  /** Shown when no option matches the current value. */
  placeholder?: string;
  /** Accessible name for what's being chosen, when no visible label wraps it. */
  ariaLabel?: string;
}

interface Coords {
  top: number;
  left: number;
  width: number;
  openUp: boolean;
  maxHeight: number;
}

const MENU_MAX = 280; // px — desired max menu height

/**
 * Custom dropdown that replaces native <select>. The menu renders in a portal
 * with fixed positioning so it is never clipped by overflow containers and
 * always opens downward (flipping up only when there isn't enough room below).
 */
export default function Select({
  value,
  onChange,
  options,
  className = "",
  capitalize = false,
  placeholder = "Select…",
  ariaLabel,
}: Props) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<Coords | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.value === value);

  const reposition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - r.bottom;
    const spaceAbove = r.top;
    // Prefer opening downward; flip up only if below can't fit a reasonable
    // menu and above has more room.
    const openUp = spaceBelow < Math.min(MENU_MAX, 200) && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(MENU_MAX, (openUp ? spaceAbove : spaceBelow) - 12));
    setCoords({ top: openUp ? r.top : r.bottom, left: r.left, width: r.width, openUp, maxHeight });
  };

  useLayoutEffect(() => {
    if (open) reposition();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onScroll = () => reposition();
    const onResize = () => reposition();
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const renderOption = (o: SelectOption) => {
    const on = o.value === value;
    return (
      <button
        key={o.value}
        type="button"
        // An indented child is read with its parent ("General · Travel"), so
        // two children with the same name are still told apart.
        aria-label={o.selectedLabel ?? o.label}
        aria-pressed={on}
        onClick={() => {
          onChange(o.value);
          setOpen(false);
        }}
        className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm transition-colors ${
          on
            ? "bg-indigo-50 font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200"
            : o.indent
              ? "text-gray-500 hover:bg-gray-50 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-white/5 dark:hover:text-gray-100"
              : `text-gray-800 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-white/5 ${o.group ? "font-semibold" : ""}`
        }`}
      >
        <span className="truncate">{o.label}</span>
        {on && (
          <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4 shrink-0" aria-hidden>
            <path fillRule="evenodd" d="M16.7 5.3a1 1 0 0 1 0 1.4l-8 8a1 1 0 0 1-1.4 0l-4-4a1 1 0 1 1 1.4-1.4L8 12.6l7.3-7.3a1 1 0 0 1 1.4 0Z" clipRule="evenodd" />
          </svg>
        )}
      </button>
    );
  };

  return (
    <>
      <button
        ref={triggerRef}
        aria-label={ariaLabel ? `${ariaLabel}: ${selected?.selectedLabel ?? selected?.label ?? placeholder}` : undefined}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`flex items-center justify-between gap-2 text-left ${capitalize ? "capitalize" : ""} ${className}`}
      >
        <span className={`truncate ${selected ? "" : "text-gray-400"}`}>
          {selected ? selected.selectedLabel ?? selected.label : placeholder}
        </span>
        <svg
          viewBox="0 0 20 20"
          fill="currentColor"
          className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${open ? "rotate-180" : ""}`}
        >
          <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.17l3.71-3.94a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0L5.21 8.27a.75.75 0 0 1 .02-1.06Z" clipRule="evenodd" />
        </svg>
      </button>

      {open && coords &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: "fixed",
              top: coords.openUp ? undefined : coords.top + 4,
              bottom: coords.openUp ? window.innerHeight - coords.top + 4 : undefined,
              left: coords.left,
              minWidth: coords.width,
              maxHeight: coords.maxHeight,
            }}
            className={`z-[9999] overflow-auto rounded-2xl border border-gray-200 bg-white p-1 shadow-xl dark:border-gray-700 dark:bg-gray-800 ${capitalize ? "capitalize" : ""}`}
          >
            {groupOptions(options).map((g) =>
              g.children ? (
                // Children hang off a soft guide line, not text dashes.
                <div key={g.children[0].value} className="ml-3.5 border-l border-gray-200 pl-1.5 dark:border-gray-700">
                  {g.children.map((o) => renderOption(o))}
                </div>
              ) : (
                renderOption(g.option)
              ),
            )}
          </div>,
          document.body,
        )}
    </>
  );
}

/** Runs of indented options become one group, so they can share a guide line. */
function groupOptions(options: SelectOption[]) {
  const out: ({ option: SelectOption; children?: undefined } | { option?: undefined; children: SelectOption[] })[] = [];
  for (const o of options) {
    const last = out[out.length - 1];
    if (o.indent) {
      if (last?.children) last.children.push(o);
      else out.push({ children: [o] });
    } else out.push({ option: o });
  }
  return out;
}
