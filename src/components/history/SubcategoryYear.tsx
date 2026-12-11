import { useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { fetchTransactions } from "../../api/transactions";
import { fetchArchive } from "../../api/archive";
import type { ArchiveRow } from "../../types/archive";
import { SUBCATEGORIES, SUBCATEGORY_TO_CATEGORY } from "../../types/categories";
import { currentMonthKey, gbp0 as gbp } from "../../lib/format";
import { spendBySubcategory } from "../../lib/spend";
import { monthsOfYear } from "../../lib/years";
import { Card } from "../common";
import ChartLegend from "../ChartLegend";
import Select from "../Select";

const STORAGE_KEY = "history-subcategory";
const BAR = "#7f9cc0"; // CHART.slate
const BAR_SELECTED = "#5d6480"; // the History hero's own colour
const BUDGET_TICK = "#9ca3af";

// A sub-category that is its category's only one (Groceries, Lunch…) can be set
// against that category's budget; one that shares it (Going Out, Dating) can't.
const parentCount = Object.values(SUBCATEGORY_TO_CATEGORY).reduce<Record<string, number>>(
  (n, c) => ({ ...n, [c]: (n[c] ?? 0) + 1 }),
  {},
);
const soleParent = (sub: string) => {
  const parent = SUBCATEGORY_TO_CATEGORY[sub];
  return parent && parentCount[parent] === 1 ? parent : undefined;
};

const OPTIONS = SUBCATEGORIES.map((s) => {
  const parent = SUBCATEGORY_TO_CATEGORY[s];
  return { value: s, label: parent && parent !== s ? `${s} · ${parent}` : s };
});

const readSaved = (): string => {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v && (SUBCATEGORIES as readonly string[]).includes(v)) return v;
  } catch {
    /* storage unavailable: fall back to the first */
  }
  return SUBCATEGORIES[0];
};

const monthShort = (m: string) =>
  new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1).toLocaleString("en-GB", { month: "short" });

/**
 * One sub-category, month by month through a year: what it cost, and — where
 * it has a budget of its own — how that compares. The monthly snapshots only
 * keep main categories, so the figures come from each month's transactions,
 * by the Budget tab's rule (refunds net off).
 */
export default function SubcategoryYear({
  year,
  selectedMonth,
  firstMonth,
}: {
  year: string;
  /** The month picked above, highlighted here. */
  selectedMonth: string;
  /** The earliest month there's data for. */
  firstMonth: string;
}) {
  const [sub, setSub] = useState(readSaved);
  const pick = (v: string) => {
    setSub(v);
    try {
      localStorage.setItem(STORAGE_KEY, v);
    } catch {
      /* not remembered, still shown */
    }
  };

  const current = currentMonthKey();
  const months = monthsOfYear(year).filter((m) => m >= firstMonth && m <= current);
  const parent = soleParent(sub);

  const txs = useQueries({
    queries: months.map((m) => ({ queryKey: ["transactions", m], queryFn: () => fetchTransactions(m) })),
  });
  const archives = useQueries({
    queries: months.map((m) => ({
      queryKey: ["archive", m],
      queryFn: () => fetchArchive(m),
      enabled: !!parent,
      // The month in progress has no snapshot yet; a 404 is an answer.
      retry: (count: number, err: unknown) =>
        !String(err instanceof Error ? err.message : err).startsWith("404") && count < 3,
    })),
  });

  const loading = txs.some((q) => q.isLoading);
  const failed = txs.some((q) => q.isError);
  const rows = months.map((m, i) => {
    const data = txs[i].data;
    const budget = parent
      ? ((archives[i].data ?? []) as ArchiveRow[]).find((r) => r.Category === parent)?.["Budget (£)"]
      : undefined;
    return { month: m, spent: data ? spendBySubcategory(data)[sub] ?? 0 : null, budget };
  });
  const known = rows.filter((r) => r.spent !== null) as { month: string; spent: number; budget?: number }[];
  const total = known.reduce((s, r) => s + r.spent, 0);
  const avg = known.length ? total / known.length : 0;
  const peak = known.reduce<(typeof known)[number] | undefined>((p, r) => (!p || r.spent > p.spent ? r : p), undefined);
  const scale = Math.max(1, ...known.map((r) => Math.max(r.spent, r.budget ?? 0)));
  const showBudget = rows.some((r) => (r.budget ?? 0) > 0);

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-gray-400">{sub} through {year}</h2>
          <p className="mt-1 text-xs tabular-nums text-gray-500 dark:text-gray-400">
            {loading
              ? "Loading…"
              : known.length === 0
                ? "No months yet"
                : `${gbp(total)} so far · ${gbp(avg)} a month on average${peak && peak.spent > 0 ? ` · most in ${monthShort(peak.month)}` : ""}`}
          </p>
        </div>
        <Select value={sub} onChange={pick} options={OPTIONS} ariaLabel="Sub-category" className="w-full sm:w-56" />
      </div>
      {showBudget && (
        <ChartLegend
          className="mb-3"
          items={[
            { label: sub, color: BAR },
            { label: `${parent} budget`, color: BUDGET_TICK },
          ]}
        />
      )}
      {failed && <p className="mb-2 text-xs text-[#c9584f] dark:text-[#e8938a]">Some months couldn't load.</p>}
      {months.length === 0 ? (
        <p className="py-6 text-center text-sm text-gray-400">Nothing recorded for {year} yet.</p>
      ) : (
        // Capped, so on a wide screen each month's figure stays near its name.
        <ul className="max-w-3xl space-y-2">
          {rows.map((r) => {
            const selected = r.month === selectedMonth;
            const over = r.budget != null && r.budget > 0 && (r.spent ?? 0) > r.budget;
            return (
              <li
                key={r.month}
                className="grid grid-cols-[2.75rem_minmax(0,1fr)_4.5rem] items-center gap-3 text-sm sm:grid-cols-[4rem_minmax(0,1fr)_6rem]"
              >
                <span className={selected ? "font-bold text-gray-900 dark:text-white" : "text-gray-600 dark:text-gray-400"}>
                  {monthShort(r.month)}
                  {r.month === current && <span className="sr-only"> (so far)</span>}
                </span>
                <div className="relative h-2.5 rounded-full bg-gray-100 dark:bg-gray-800">
                  <span
                    className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-300"
                    style={{
                      width: `${((r.spent ?? 0) / scale) * 100}%`,
                      backgroundColor: over ? "#e0786f" : selected ? BAR_SELECTED : BAR,
                    }}
                  />
                  {r.budget != null && r.budget > 0 && (
                    <span
                      className="absolute -top-1 h-[1.125rem] w-0.5 -translate-x-1/2 rounded"
                      style={{ left: `${Math.min(100, (r.budget / scale) * 100)}%`, backgroundColor: BUDGET_TICK }}
                      title={`${parent} budget ${gbp(r.budget)}`}
                    />
                  )}
                </div>
                <span
                  className={`text-right text-xs font-semibold tabular-nums ${
                    over ? "text-[#c9584f] dark:text-[#e8938a]" : "text-gray-900 dark:text-white"
                  }`}
                >
                  {r.spent === null ? "—" : gbp(r.spent)}
                  {r.month === current && <span className="font-normal text-gray-400"> so far</span>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
