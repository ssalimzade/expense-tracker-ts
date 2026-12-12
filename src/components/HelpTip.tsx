import { cloneElement, useEffect, useId, useRef, useState, type ReactElement } from "react";
import { createPortal } from "react-dom";

/**
 * A plain-words explanation for a control.
 *
 * - Mouse: shown while hovering it (a real mouse only — a tap's synthetic hover
 *   doesn't count).
 * - Keyboard: shown while it has keyboard focus.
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
  const infoRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; above: boolean } | null>(null);
  const width = typeof window === "undefined" ? 288 : Math.min(288, window.innerWidth - 24);

  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    // Under the control unless there's no room, kept inside the screen sideways.
    const above = window.innerHeight - r.bottom < 140 && r.top > 140;
    const left = Math.max(16, Math.min(r.left + r.width / 2 - width / 2, window.innerWidth - width - 20));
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
      className={`inline-flex items-center gap-2 ${className}`}
      onPointerEnter={(e) => e.pointerType === "mouse" && show()}
      onPointerLeave={(e) => e.pointerType === "mouse" && hide()}
      // Keyboard focus only: a tap focuses the button on Android, and that must not open it.
      onFocus={(e) => keyboardFocus(e.target) && show()}
      // Pressing anything inside other than the ⓘ (Recapture, Unfreeze…) is an answer, not a question.
      onClickCapture={(e) => !infoRef.current?.contains(e.target as Node) && hide()}
      onBlur={hide}
    >
      {cloneElement(children, { "aria-describedby": id })}
      <span id={id} hidden>
        {text}
      </span>
      {/* Touch screens only: the way to ask without pressing the control. */}
      <button
        type="button"
        aria-label="What does this do?"
        // Opens only (focus may already have): a tap elsewhere closes it.
        ref={infoRef}
        onClick={() => (pos ? hide() : show())}
        // A 24px icon with a 40px tap area, the same solid info glyph as the cards use.
        className="relative hidden h-6 w-6 shrink-0 items-center justify-center rounded-full text-gray-400 after:absolute after:-inset-2 hover:text-gray-200 [@media(any-pointer:coarse)]:flex"
      >
        <InfoGlyph className="h-4 w-4" />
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

/** Focus that came from the keyboard; older engines without :focus-visible count every focus. */
function keyboardFocus(el: EventTarget) {
  try {
    return (el as Element).matches(":focus-visible");
  } catch {
    return true;
  }
}

/** The solid "i in a circle" used for every help button. */
export function InfoGlyph({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden>
      <path d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1Zm0 3.25a.9.9 0 1 1 0 1.8.9.9 0 0 1 0-1.8ZM7.1 7.2h1.4a.4.4 0 0 1 .4.4v3.4h.5a.4.4 0 0 1 0 .8H6.6a.4.4 0 0 1 0-.8h.5V8H7.1a.4.4 0 0 1 0-.8Z" />
    </svg>
  );
}
