import { useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * A plain-words explanation for a control: shown on hover, while the control
 * has keyboard focus, and on a long press on touch screens (which have no
 * hover). Rendered in a portal so no card can clip it.
 */
export default function HelpTip({ text, children, className = "" }: { text: string; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const press = useRef<number | undefined>(undefined);
  const [pos, setPos] = useState<{ top: number; left: number; above: boolean } | null>(null);

  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const width = Math.min(288, window.innerWidth - 24);
    // Under the control unless there's no room, kept inside the screen sideways.
    const above = window.innerHeight - r.bottom < 140 && r.top > 140;
    const left = Math.max(12, Math.min(r.left + r.width / 2 - width / 2, window.innerWidth - width - 12));
    setPos({ top: above ? r.top - 8 : r.bottom + 8, left, above });
  };
  const hide = () => {
    window.clearTimeout(press.current);
    setPos(null);
  };

  return (
    <span
      ref={ref}
      className={`inline-flex ${className}`}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      onTouchStart={() => {
        press.current = window.setTimeout(show, 450);
      }}
      onTouchEnd={() => window.clearTimeout(press.current)}
      onTouchMove={hide}
    >
      {children}
      {pos &&
        createPortal(
          <div
            role="tooltip"
            style={{
              position: "fixed",
              top: pos.top,
              left: pos.left,
              width: Math.min(288, window.innerWidth - 24),
              transform: pos.above ? "translateY(-100%)" : undefined,
            }}
            className="pointer-events-none z-[9999] rounded-xl bg-gray-900 px-3 py-2 text-xs font-medium leading-relaxed text-white shadow-lg dark:bg-gray-700"
          >
            {text}
          </div>,
          document.body,
        )}
    </span>
  );
}
