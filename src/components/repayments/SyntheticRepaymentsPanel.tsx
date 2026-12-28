import { useState } from "react";
import {
  useSyntheticRepayments,
  useSyncSyntheticRepayments,
  useDeleteSyntheticRepayments,
  useSyntheticPreview,
} from "../../hooks/useRepayments";
import { gbp, gbp0, formatMonthLabel, londonToday } from "../../lib/format";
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

/**
 * Shows the synthetic Monzo rows generated from each month's repayment totals.
 * These are auto-created on the 1st of a new month (budget categories only —
 * Savings is excluded) so Flex repayments count as spend on the dashboard.
 *
 * Once a month is pushed its figures are what the budget was planned against,
 * so they're protected: a past month is locked (the server refuses too), and
 * the current or a future one is only replaced or removed after a confirm that
 * shows the pushed figures against what a sync would push now.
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

  // The repayment window skips to next month from the 8th, but the current
  // month is the one that auto-pushes — keep it listed so its state is visible.
  const thisMonth = londonToday().slice(0, 7);
  const months = [...new Set([thisMonth, ...visibleMonths])].sort();

  return (
    <Card className="p-0 overflow-hidden max-md:!p-0">
      <div className="border-b border-gray-100 px-4 py-3 dark:border-gray-800 sm:px-6 sm:py-4">
        <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-gray-400">
          Pushed to Monzo
        </h2>
        <p className="mt-1 text-xs text-gray-400">
          Auto-created on the 1st from each month's repayment totals (budget
          categories only) so they show as spend on the dashboard. Once pushed,
          a month's figures are kept: past months are locked, and replacing the
          current one asks first.
        </p>
      </div>

      <div className="divide-y divide-gray-100 dark:divide-gray-800">
        {months.map((month) => {
          const entries = (byMonth.get(month) ?? []).slice().sort((a, b) =>
            a.category.localeCompare(b.category),
          );
          const total = entries.reduce((sum, e) => sum + Math.abs(e.amount), 0);
          const synced = entries.length > 0;
          const locked = synced && month < thisMonth;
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
                <div className="flex items-center gap-2">
                  {locked ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                      <LockIcon />
                      Locked
                    </span>
                  ) : synced ? (
                    !open && (
                      <>
                        <button
                          disabled={busy}
                          onClick={() => setConfirm({ month, action: "replace" })}
                          className="rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 dark:bg-indigo-950 dark:text-indigo-300"
                        >
                          Re-sync…
                        </button>
                        <button
                          disabled={busy}
                          onClick={() => setConfirm({ month, action: "remove" })}
                          className="rounded-lg px-2.5 py-1 text-xs font-medium text-gray-400 hover:text-red-600 disabled:opacity-50"
                        >
                          Remove…
                        </button>
                      </>
                    )
                  ) : (
                    <button
                      disabled={busy}
                      onClick={() => sync.mutate({ month })}
                      className="rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 dark:bg-indigo-950 dark:text-indigo-300"
                    >
                      Sync
                    </button>
                  )}
                </div>
              </div>

              {open ? (
                <ConfirmPanel
                  month={month}
                  action={open.action}
                  entries={entries}
                  busy={busy}
                  onCancel={() => setConfirm(null)}
                  onConfirm={() => {
                    const done = { onSettled: () => setConfirm(null) };
                    if (open.action === "replace") sync.mutate({ month, replace: true }, done);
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
  onConfirm: () => void;
}

/** Pushed figures against what would replace them, before anything is written. */
function ConfirmPanel({ month, action, entries, busy, onCancel, onConfirm }: ConfirmProps) {
  const preview = useSyntheticPreview(action === "replace" ? month : null);
  const pushed = new Map(entries.map((e) => [e.category, Math.abs(e.amount)]));
  const next = action === "replace" ? preview.data?.totals : {};
  const loading = action === "replace" && !next;

  const categories = [...new Set([...pushed.keys(), ...Object.keys(next ?? {})])].sort();
  const pushedTotal = [...pushed.values()].reduce((s, v) => s + v, 0);
  const nextTotal = Object.values(next ?? {}).reduce((s, v) => s + v, 0);
  const delta = nextTotal - pushedTotal;
  const same = !loading && Math.abs(delta) < 0.005 &&
    categories.every((c) => Math.abs((pushed.get(c) ?? 0) - ((next ?? {})[c] ?? 0)) < 0.005);

  const label = formatMonthLabel(month);
  const title =
    action === "replace"
      ? `Replace ${label}'s pushed figures?`
      : `Remove ${label}'s pushed figures?`;

  return (
    <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-900/60 dark:bg-amber-950/30 sm:p-4">
      <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">{title}</p>
      <p className="mt-0.5 text-xs text-amber-800/80 dark:text-amber-300/80">
        {action === "replace"
          ? "The budget was planned against the pushed figures. Replacing them changes this month's spend."
          : "This takes the month's repayments out of its spend on the dashboard."}
      </p>

      {preview.isError ? (
        <p className="mt-3 text-xs font-medium text-red-600">Couldn't work out the new figures.</p>
      ) : loading ? (
        <p className="mt-3 text-xs text-gray-400">Working out the new figures…</p>
      ) : (
        <div className="mt-3 overflow-hidden rounded-lg bg-white/80 dark:bg-gray-900/60">
          <div className="grid grid-cols-[1fr_auto_auto] gap-x-4 border-b border-gray-100 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-400 dark:border-gray-800">
            <span>Category</span>
            <span className="text-right">Pushed</span>
            <span className="w-20 text-right">{action === "replace" ? "New" : "After"}</span>
          </div>
          {categories.map((c) => {
            const was = pushed.get(c) ?? 0;
            const now = (next ?? {})[c] ?? 0;
            const changed = Math.abs(was - now) >= 0.005;
            return (
              <div key={c} className="grid grid-cols-[1fr_auto_auto] items-center gap-x-4 px-3 py-1.5 text-xs">
                <span className="font-medium" style={{ color: catColor(c) }}>{c}</span>
                <span className={`text-right tabular-nums ${changed ? "text-gray-400 line-through" : "text-gray-600 dark:text-gray-300"}`}>
                  {gbp(was)}
                </span>
                <span className={`w-20 text-right tabular-nums ${changed ? "font-semibold text-gray-900 dark:text-gray-100" : "text-gray-600 dark:text-gray-300"}`}>
                  {gbp(now)}
                </span>
              </div>
            );
          })}
          <div className="grid grid-cols-[1fr_auto_auto] items-center gap-x-4 border-t border-gray-100 px-3 py-2 text-xs dark:border-gray-800">
            <span className="font-semibold text-gray-700 dark:text-gray-200">
              Total
              {!same && (
                <span className={`ml-2 rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${delta < 0 ? "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300" : "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200"}`}>
                  {delta > 0 ? "+" : "−"}{gbp(Math.abs(delta))}
                </span>
              )}
            </span>
            <span className="text-right font-semibold tabular-nums text-gray-500">{gbp(pushedTotal)}</span>
            <span className="w-20 text-right font-semibold tabular-nums text-gray-900 dark:text-gray-100">{gbp(nextTotal)}</span>
          </div>
        </div>
      )}

      {same && action === "replace" && (
        <p className="mt-2 text-xs text-emerald-700 dark:text-emerald-300">
          Nothing has changed: the pushed figures already match.
        </p>
      )}

      <div className="mt-3 flex items-center justify-end gap-2">
        <button
          onClick={onCancel}
          disabled={busy}
          className="rounded-lg px-3 py-1.5 text-xs font-medium text-gray-500 hover:bg-white/70 disabled:opacity-50 dark:text-gray-400 dark:hover:bg-gray-800"
        >
          {same && action === "replace" ? "Close" : "Keep pushed figures"}
        </button>
        {!(same && action === "replace") && (
          <button
            onClick={onConfirm}
            disabled={busy || loading || preview.isError}
            className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
          >
            {action === "replace" ? "Replace" : "Remove"}
          </button>
        )}
      </div>
    </div>
  );
}
