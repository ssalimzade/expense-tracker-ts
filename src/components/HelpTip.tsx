import { cloneElement, useEffect, useId, useRef, useState, type ReactElement } from "react";
import { createPortal } from "react-dom";

/**
 * A plain-words explanation for a control.
 *
 * - Mouse: shown while hovering it (a real mouse only — a tap's synthetic hover
 *   doesn't count).
 * - Keyboard: shown while it has focus.
 * - Touch screens have no hover, so a small ⓘ sits beside the control there;
 *   tapping that shows the help. The control itself is never pressed by asking
 *   what it does.
 * - Screen readers get the text as the control's description.
 *
 * Closes on scroll, Escape, or a tap/click elsewhere. Rendered in a portal so
 * no card can clip it.
 */
export default function HelpTip({
  text,
  children,
  className = "",
}: {
  text: string;
  children: ReactElement<{ "aria-describedby"?: string }>;
  className?: string;
}) {
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; above: boolean } | null>(null);
  const width = typeof window === "undefined" ? 288 : Math.min(288, window.innerWidth - 24);

  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    // Under the control unless there's no room, kept inside the screen sideways.
    const above = window.innerHeight - r.bottom < 140 && r.top > 140;
    const left = Math.max(12, Math.min(r.left + r.width / 2 - width / 2, window.innerWidth - width - 12));
    setPos({ top: above ? r.top - 8 : r.bottom + 8, left, above });
  };
  const hide = () => setPos(null);

  // Open, it follows nothing: any scroll, Escape or press elsewhere closes it.
  useEffect(() => {
    if (!pos) return;
    const away = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) hide();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && hide();
    window.addEventListener("scroll", hide, true);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("scroll", hide, true);
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [pos]);

  return (
    <span
      ref={ref}
      className={`inline-flex items-center gap-1 ${className}`}
      onPointerEnter={(e) => e.pointerType === "mouse" && show()}
      onPointerLeave={(e) => e.pointerType === "mouse" && hide()}
      onFocus={show}
      onBlur={hide}
    >
      {cloneElement(children, { "aria-describedby": id })}
      <span id={id} className="sr-only">
        {text}
      </span>
      {/* Touch screens only: the way to ask without pressing the control. */}
      <button
        type="button"
        aria-label="What does this do?"
        // Opens only (focus may already have): a tap elsewhere closes it.
        onClick={show}
        className="hidden h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs text-gray-400 ring-1 ring-gray-200 [@media(pointer:coarse)]:flex dark:ring-gray-700"
      >
        i
      </button>
      {pos &&
        createPortal(
          <div
            role="tooltip"
            style={{ position: "fixed", top: pos.top, left: pos.left, width, transform: pos.above ? "translateY(-100%)" : undefined }}
            className="pointer-events-none z-[9999] rounded-xl bg-gray-900 px-3 py-2 text-xs font-medium leading-relaxed text-white shadow-lg dark:bg-gray-700"
          >
            {text}
          </div>,
          document.body,
        )}
    </span>
  );
}
