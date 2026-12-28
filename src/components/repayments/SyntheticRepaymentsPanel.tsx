import { useState } from "react";
import {
  useSyntheticRepayments,
  useSyncSyntheticRepayments,
  useDeleteSyntheticRepayments,
  useSyntheticPreview,
} from "../../hooks/useRepayments";
import { gbp, gbp0, formatMonthLabel, londonToday } from "../../lib/format";
import { livePaydayMonth } from "../../lib/payday";
import { catColor } from "../../lib/repayments";
import { Card } from "../common";
import type { SyntheticRepayment } from "../../types/repayment";

interface Props {
  visibleMonths: string[];
}

type Confirm = { month: string; action: "replace" | "remove" };

const LockIcon = () => (
  <svg viewBox="0 0 16 16" fill="none" className="h-3 w-3" aria-hidden>
    <rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor" />
    <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);

const ROW = "grid grid-cols-[1fr_5.5rem_5.5rem] items-center gap-x-3 px-3";

/**
 * Shows the synthetic Monzo rows generated from each month's repayment totals.
 * These are auto-created on the 1st of a new month (budget categories only —
 * Savings is excluded) so Flex repayments count as spend on the dashboard.
 *
 * Once pushed, a month's figures are what the budget runs on, so they're
 * protected (the server enforces the same): a month can be re-synced only until
 * its 10th — from the 11th it's the live payday month (livePaydayMonth) and
 * locked — and replacing or removing always goes through a confirm that shows
 * the pushed figures against what a sync would push now.
 */
export default function SyntheticRepaymentsPanel({ visibleMonths }: Props) {
  const { data: synthetic = [] } = useSyntheticRepayments();
  const sync = useSyncSyntheticRepayments();
  const remove = useDeleteSyntheticRepayments();
  const [confirm, setConfirm] = useState<Confirm | null>(null);

  const byMonth = new Map<string, SyntheticRepayment[]>();
  for (const s of synthetic) {
    const list = byMonth.get(s.month) ?? [];
    list.push(s);
    byMonth.set(s.month, list);
  }

  const busy = sync.isPending || remove.isPending;

  const today = londonToday();
  const thisMonth = today.slice(0, 7);
  const lockedUpTo = livePaydayMonth(today);
  // The repayment window skips to next month from the 8th, but the current
  // month is the one that auto-pushes — keep it listed so its state is visible.
  const months = [...new Set([thisMonth, ...visibleMonths])].sort();

  return (
    <Card className="p-0 overflow-hidden max-md:!p-0">
      <div className="border-b border-gray-100 px-4 py-3 dark:border-gray-800 sm:px-6 sm:py-4">
        <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-gray-400">
          Pushed to Monzo
        </h2>
        <p className="mt-1 text-xs text-gray-400">
          Each month's repayments are pushed on the 1st so they count as spend.
          A month can be re-synced until its 10th, then it's locked.
        </p>
      </div>

      <div className="divide-y divide-gray-100 dark:divide-gray-800">
        {months.map((month) => {
          const entries = (byMonth.get(month) ?? []).slice().sort((a, b) =>
            a.category.localeCompare(b.category),
          );
          const total = entries.reduce((sum, e) => sum + Math.abs(e.amount), 0);
          const synced = entries.length > 0;
          const locked = synced && month <= lockedUpTo;
          // The current month would just be pushed again by the next auto-sync.
          const removable = month > thisMonth;
          const open = confirm?.month === month ? confirm : null;

          return (
            <div key={month} className="px-4 py-3 sm:px-6 sm:py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-gray-700 dark:text-gray-300">
                    {formatMonthLabel(month)}
                  </span>
                  {synced ? (
                    <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                      {gbp0(total)} · {entries.length} entries
                    </span>
                  ) : (
                    <span className="text-xs text-gray-400">Not synced</span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {locked ? (
                    <span
                      title="Pushed figures can't be changed after the 10th"
                      className="inline-flex items-center gap-1 rounded-md bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500 dark:bg-gray-800 dark:text-gray-400"
                    >
                      <LockIcon />
                      Locked
                    </span>
                  ) : synced ? (
                    !open && (
                      <>
                        <button
                          disabled={busy}
                          onClick={() => setConfirm({ month, action: "replace" })}
                          className="rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 dark:bg-indigo-950 dark:text-indigo-300"
                        >
                          Re-sync
                        </button>
                        {removable && (
                          <button
                            disabled={busy}
                            onClick={() => setConfirm({ month, action: "remove" })}
                            className="rounded-lg px-3 py-1.5 text-xs font-medium text-gray-500 hover:text-red-600 disabled:opacity-50 dark:text-gray-400 dark:hover:text-red-400"
                          >
                            Remove
                          </button>
                        )}
                      </>
                    )
                  ) : (
                    <button
                      disabled={busy}
                      onClick={() => sync.mutate({ month })}
                      className="rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 dark:bg-indigo-950 dark:text-indigo-300"
                    >
                      Sync
                    </button>
                  )}
                </div>
              </div>

              {open && !locked ? (
                <ConfirmPanel
                  month={month}
                  action={open.action}
                  entries={entries}
                  busy={busy}
                  onCancel={() => setConfirm(null)}
                  onConfirm={(expect) => {
                    const done = { onSettled: () => setConfirm(null) };
                    if (open.action === "replace") sync.mutate({ month, expect }, done);
                    else remove.mutate(month, done);
                  }}
                />
              ) : (
                synced && (
                  <ul className="ml-1 mt-2 space-y-1 border-l-2 border-gray-100 pl-3 pr-2.5 dark:border-gray-800">
                    {entries.map((e) => (
                      <li key={e.id} className="flex items-center justify-between text-xs">
                        <span className="font-medium" style={{ color: catColor(e.category) }}>
                          {e.category}
                        </span>
                        <span className="font-medium tabular-nums" style={{ color: catColor(e.category) }}>
                          {gbp0(Math.abs(e.amount))}
                        </span>
                      </li>
                    ))}
                  </ul>
                )
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

interface ConfirmProps {
  month: string;
  action: Confirm["action"];
  entries: SyntheticRepayment[];
  busy: boolean;
  onCancel: () => void;
  /** `expect`: the new totals the user saw, which the server checks against. */
  onConfirm: (expect: Record<string, number>) => void;
}

/** Pushed figures against what would replace them, before anything is written. */
function ConfirmPanel({ month, action, entries, busy, onCancel, onConfirm }: ConfirmProps) {
  const replacing = action === "replace";
  const preview = useSyntheticPreview(replacing ? month : null);
  const pushed = new Map(entries.map((e) => [e.category, Math.abs(e.amount)]));
  const next: Record<string, number> | undefined = replacing ? preview.data?.totals : {};
  // While (re)fetching, the figures on screen may not be the ones that get pushed.
  const loading = replacing && (!next || preview.isFetching);

  const categories = [...new Set([...pushed.keys(), ...Object.keys(next ?? {})])].sort();
  const pushedTotal = [...pushed.values()].reduce((s, v) => s + v, 0);
  const nextTotal = Object.values(next ?? {}).reduce((s, v) => s + v, 0);
  const delta = nextTotal - pushedTotal;
  const same =
    replacing && !loading &&
    categories.every((c) => Math.abs((pushed.get(c) ?? 0) - ((next ?? {})[c] ?? 0)) < 0.005);

  const label = formatMonthLabel(month);

  return (
    <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-900/60 dark:bg-amber-950/30 sm:max-w-lg sm:p-4">
      <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
        {replacing ? `Replace ${label}'s pushed figures?` : `Remove ${label}'s pushed figures?`}
      </p>
      <p className="mt-0.5 text-xs text-amber-800/80 dark:text-amber-300/80">
        {replacing
          ? "The budget runs on the pushed figures. Replacing them changes this month's spend."
          : "Its repayments stop counting as spend until it's pushed again on the 1st."}
      </p>

      {preview.isError ? (
        <p className="mt-3 text-xs font-medium text-red-600 dark:text-red-400">
          Couldn't work out the new figures.
        </p>
      ) : !next ? (
        <p className="mt-3 text-xs text-gray-400">Working out the new figures…</p>
      ) : (
        <div className="mt-3 overflow-hidden rounded-lg bg-white/80 dark:bg-gray-900/60">
          <div className={`${ROW} border-b border-gray-100 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-400 dark:border-gray-800`}>
            <span>Category</span>
            <span className="text-right">Pushed</span>
            <span className="text-right">{replacing ? "New" : "After"}</span>
          </div>
          {categories.map((c) => {
            const was = pushed.get(c) ?? 0;
            const now = next[c] ?? 0;
            const changed = Math.abs(was - now) >= 0.005;
            return (
              <div key={c} className={`${ROW} py-1.5 text-xs`}>
                <span className="font-medium" style={{ color: catColor(c) }}>{c}</span>
                <span className={`text-right tabular-nums ${changed ? "text-gray-400 line-through" : "text-gray-600 dark:text-gray-300"}`}>
                  {was ? gbp(was) : "—"}
                </span>
                <span
                  className={`text-right tabular-nums ${
                    !now ? "text-gray-400" : changed ? "font-semibold text-gray-900 dark:text-gray-100" : "text-gray-600 dark:text-gray-300"
                  }`}
                >
                  {now ? gbp(now) : "—"}
                </span>
              </div>
            );
          })}
          <div className={`${ROW} border-t border-gray-100 py-2 text-xs dark:border-gray-800`}>
            <span className="flex items-center gap-2 font-semibold text-gray-700 dark:text-gray-200">
              Total
              {!same && (
                <span className="rounded-md bg-gray-100 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-gray-700 dark:bg-gray-800 dark:text-gray-200">
                  {delta > 0 ? "+" : "−"}{gbp(Math.abs(delta))}
                </span>
              )}
            </span>
            <span className="text-right font-semibold tabular-nums text-gray-500 dark:text-gray-400">{gbp(pushedTotal)}</span>
            <span className="text-right font-semibold tabular-nums text-gray-900 dark:text-gray-100">{gbp(nextTotal)}</span>
          </div>
        </div>
      )}

      {same && (
        <p className="mt-2 text-xs text-emerald-700 dark:text-emerald-300">
          Nothing has changed: the pushed figures already match.
        </p>
      )}

      <div className="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button
          onClick={onCancel}
          disabled={busy}
          className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700 sm:w-auto"
        >
          {same ? "Close" : "Keep pushed figures"}
        </button>
        {!same && (
          <button
            onClick={() => onConfirm(next ?? {})}
            disabled={busy || loading || preview.isError}
            className="w-full rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 sm:w-auto"
          >
            {replacing ? "Replace" : "Remove"}
          </button>
        )}
      </div>
    </div>
  );
}
