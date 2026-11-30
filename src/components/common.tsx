import type { ReactNode } from "react";

export function Card({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-3xl bg-white p-5 ring-1 ring-gray-100 dark:bg-gray-900 dark:ring-gray-800 ${className}`}
    >
      {children}
    </div>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-gray-400">
      {children}
    </h2>
  );
}

/**
 * A section's heading above its card, in the Planner's "The plan" style: a bold
 * title with a short line under it, and the section's action on the right.
 */
export function SectionHeading({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 className="text-lg font-extrabold tracking-tight text-gray-900 dark:text-white">{title}</h2>
        {subtitle && <p className="text-xs text-gray-400">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function QueryState({
  isLoading,
  error,
  children,
}: {
  isLoading: boolean;
  error: unknown;
  children: ReactNode;
}) {
  if (isLoading)
    return (
      <div className="flex items-center justify-center p-12">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent" />
      </div>
    );
  if (error)
    return (
      <div className="rounded-xl bg-red-50 p-4 text-sm text-red-700 dark:bg-red-950 dark:text-red-400">
        {error instanceof Error ? error.message : String(error)}
      </div>
    );
  return <>{children}</>;
}

/**
 * Each tab's own accent for its action buttons, taken from its hero: Budget's
 * indigo, Projections' teal; tabs without a hero (Transactions) use the app's primary button.
 */
export const ACTION_TONE = {
  budget: "bg-gradient-to-br from-[#6366f1] to-[#4f46e5] px-3.5 py-1.5 text-xs font-semibold text-white shadow-md shadow-[#4f46e5]/25 ring-1 ring-white/10 transition hover:-translate-y-px hover:shadow-lg hover:shadow-[#4f46e5]/35",
  projections:
    "bg-gradient-to-br from-[#4d7c8a] to-[#3b6070] px-3.5 py-1.5 text-xs font-semibold text-white shadow-md shadow-[#3b6070]/30 ring-1 ring-white/10 transition hover:-translate-y-px hover:shadow-lg hover:shadow-[#3b6070]/40",
  neutral:
    "bg-gray-900 px-3.5 py-1.5 text-xs font-semibold text-white shadow-md shadow-black/10 transition hover:-translate-y-px hover:bg-gray-800 hover:shadow-lg dark:bg-white dark:text-gray-900 dark:hover:bg-gray-100",
} as const;

/** The app's "Export CSV" button, in the tab's own colours. Hidden on phones. */
export function ExportCsvButton({
  onClick,
  label = "Export CSV",
  tone = "neutral",
}: {
  onClick: () => void;
  label?: string;
  tone?: keyof typeof ACTION_TONE;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`hidden items-center gap-1.5 rounded-full active:translate-y-0 sm:flex ${ACTION_TONE[tone]}`}
    >
      <svg viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5" aria-hidden>
        <path d="M8 1a.75.75 0 0 1 .75.75v6.69l1.97-1.97a.75.75 0 1 1 1.06 1.06L8.53 10.78a.75.75 0 0 1-1.06 0L4.22 7.53a.75.75 0 0 1 1.06-1.06L7.25 8.44V1.75A.75.75 0 0 1 8 1ZM1.5 13.25a.75.75 0 0 1 .75-.75h11.5a.75.75 0 0 1 0 1.5H2.25a.75.75 0 0 1-.75-.75Z" />
      </svg>
      {label}
    </button>
  );
}
