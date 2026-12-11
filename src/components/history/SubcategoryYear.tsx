import { useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { fetchTransactions } from "../../api/transactions";
import { fetchArchive } from "../../api/archive";
import type { ArchiveRow } from "../../types/archive";
import { MAIN_CATEGORIES, SUBCATEGORIES, SUBCATEGORY_TO_CATEGORY } from "../../types/categories";
import { currentMonthKey, gbp0 as gbp } from "../../lib/format";
import { spendByCategory, spendBySubcategory } from "../../lib/spend";
import { monthsOfYear } from "../../lib/years";
import { CHART } from "../../lib/chart";
import { retryUnless404 } from "../../hooks/useArchive";
import { Card } from "../common";
import Select, { type SelectOption } from "../Select";

const STORAGE_KEY = "history-subcategory";
const BAR = CHART.slate;
const OVER = CHART.bad;
const BUDGET_TICK = "#9ca3af";

// The picker: every category as a whole (with its budget), and where a
// category has several sub-categories, each of them indented beneath it.
// Values are "cat:<category>" or "sub:<sub-category>" — Travel and Other are
// both, so the kind has to be part of the value.
const subsOf = (cat: string) => SUBCATEGORIES.filter((s) => SUBCATEGORY_TO_CATEGORY[s] === cat);
// The sub-category named after its own category holds what isn't one of its siblings.
const subLabel = (sub: string, cat: string) => (sub === cat ? "General" : sub);

const OPTIONS: SelectOption[] = MAIN_CATEGORIES.flatMap((cat) => {
  const subs = subsOf(cat);
  const whole: SelectOption = { value: `cat:${cat}`, label: cat, group: subs.length > 1 };
  if (subs.length < 2) return [whole];
  return [
    whole,
    ...subs.map((sub) => ({
      value: `sub:${sub}`,
      label: subLabel(sub, cat),
      selectedLabel: `${subLabel(sub, cat)} · ${cat}`,
      indent: true,
    })),
  ];
});
const VALUES = new Set(OPTIONS.map((o) => o.value));

const readSaved = (): string => {
  try {
    const v = localStorage.getItem(STORAGE_KEY) ?? "";
    if (VALUES.has(v)) return v;
    // Saved before categories were offered: a bare sub-category name.
    const cat = SUBCATEGORY_TO_CATEGORY[v];
    if (cat) return subsOf(cat).length > 1 ? `sub:${v}` : `cat:${cat}`;
  } catch {
    /* storage unavailable: fall back to the first */
  }
  return OPTIONS[0].value;
};

const monthShort = (m: string) =>
  new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1).toLocaleString("en-GB", { month: "short" });

/**
 * A category, or one of its sub-categories, month by month through a year:
 * what it cost and, for a whole category, how that compares with its budget.
 * Closed months of a category read the snapshot; sub-categories (which the
 * snapshots don't keep) and the month in progress come from transactions, by
 * the Budget tab's rule (refunds net off).
 */
export default function SubcategoryYear({
  year,
  selectedMonth,
  firstMonth,
  archived,
}: {
  year: string;
  /** The month picked above, highlighted here. */
  selectedMonth: string;
  /** The earliest month there's data for. */
  firstMonth: string;
  /** Months with a snapshot (closed months). */
  archived: string[];
}) {
  const [choice, setChoice] = useState(readSaved);
  const pick = (v: string) => {
    setChoice(v);
    try {
      localStorage.setItem(STORAGE_KEY, v);
    } catch {
      /* not remembered, still shown */
    }
  };

  const current = currentMonthKey();
  const months = monthsOfYear(year).filter((m) => m >= firstMonth && m <= current);
  const isCategory = choice.startsWith("cat:");
  const name = choice.slice(4);
  const category = isCategory ? name : SUBCATEGORY_TO_CATEGORY[name];
  const title = isCategory ? name : name === category ? `${category} · general` : name;
  const hasSnapshot = new Set(archived);
  // A whole category reads a closed month's snapshot — the same figure, and
  // budget, as the Category Breakdown below. Sub-categories (and the month in
  // progress) come from transactions.
  const fromSnapshot = (m: string) => isCategory && hasSnapshot.has(m);

  const txs = useQueries({
    // Only the months a snapshot doesn't answer. A closed month's transactions
    // barely change; keep them ten minutes rather than refetching on remount.
    queries: months.map((m) => ({
      queryKey: ["transactions", m],
      queryFn: () => fetchTransactions(m),
      enabled: !fromSnapshot(m),
      staleTime: m < current ? 10 * 60_000 : undefined,
    })),
  });
  const archives = useQueries({
    queries: months.map((m) => ({
      queryKey: ["archive", m],
      queryFn: () => fetchArchive(m),
      enabled: fromSnapshot(m),
      retry: retryUnless404,
    })),
  });

  // Each month waits on whichever source answers it, so figures don't jump.
  const source = (i: number) => (fromSnapshot(months[i]) ? archives[i] : txs[i]);
  const loading = months.some((_, i) => source(i).isLoading);
  const failed = months.some((_, i) => source(i).isError);
  const rows = months.map((m, i) => {
    if (fromSnapshot(m)) {
      const snapshot = archives[i].data as ArchiveRow[] | undefined;
      const snap = snapshot?.find((r) => r.Category === name);
      return { month: m, spent: snapshot ? snap?.["Spent (£)"] ?? 0 : null, budget: snap?.["Budget (£)"] };
    }
    const data = txs[i].data;
    const spend = data ? (isCategory ? spendByCategory(data) : spendBySubcategory(data))[name] ?? 0 : null;
    return { month: m, spent: spend, budget: undefined as number | undefined };
  });
  const known = rows.filter((r) => r.spent !== null) as { month: string; spent: number; budget?: number }[];
  const total = known.reduce((s, r) => s + r.spent, 0);
  // The month in progress counts towards the total, but not the average or the
  // peak — a part-month would drag both down.
  const whole = known.filter((r) => r.month !== current);
  const avg = whole.length ? whole.reduce((s, r) => s + r.spent, 0) / whole.length : 0;
  const peak = whole.reduce<(typeof whole)[number] | undefined>((p, r) => (!p || r.spent > p.spent ? r : p), undefined);
  const scale = Math.max(1, ...known.map((r) => Math.max(r.spent, r.budget ?? 0)));
  const showBudget = rows.some((r) => (r.budget ?? 0) > 0);
  const budgeted = known.filter((r) => (r.budget ?? 0) > 0);
  const overCount = budgeted.filter((r) => r.spent > (r.budget ?? 0)).length;
  const summary = loading
    ? "Loading…"
    : known.length === 0
      ? "No months yet"
      : `${gbp(total)} so far · ${gbp(avg)} a month on average${peak && peak.spent > 0 ? ` · most in ${monthShort(peak.month)}` : ""}`;
  const picker = (className: string) => (
    <Select
      value={choice}
      onChange={pick}
      options={OPTIONS}
      ariaLabel="Sub-category"
      className={`rounded-2xl border-0 bg-white px-3 py-2.5 text-sm ring-1 ring-gray-200 dark:bg-gray-900 dark:ring-gray-800 ${className}`}
    />
  );

  return (
    <Card>
      {/* Laptops: the months on the left, the picker and the year's figures in a
          column beside them. Phones: one column, the figures as a line. */}
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_15rem] lg:gap-10">
      <div className="min-w-0">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-gray-400">{title} through {year}</h2>
          <p className="mt-1 text-xs tabular-nums text-gray-500 dark:text-gray-400 lg:hidden">{summary}</p>
        </div>
        {picker("w-full sm:w-56 lg:hidden")}
      </div>
      {showBudget && (
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-500 dark:text-gray-400">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-4 rounded-full" style={{ backgroundColor: BAR }} /> Spent
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-4 rounded-full" style={{ backgroundColor: OVER }} /> Over budget
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-0.5 rounded" style={{ backgroundColor: BUDGET_TICK }} /> {category} budget
          </span>
        </div>
      )}
      {failed && <p className="mb-2 text-xs text-[#c9584f] dark:text-[#e8938a]">Some months couldn't load.</p>}
      {months.length === 0 ? (
        <p className="py-6 text-center text-sm text-gray-400">Nothing recorded for {year} yet.</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => {
            const selected = r.month === selectedMonth;
            const over = r.budget != null && r.budget > 0 && (r.spent ?? 0) > r.budget;
            return (
              <li
                key={r.month}
                // The picked month is marked across its whole row.
                className={`-mx-2 grid grid-cols-[2.75rem_minmax(0,1fr)_4.5rem] items-center gap-3 rounded-lg px-2 py-0.5 text-sm sm:grid-cols-[4rem_minmax(0,1fr)_6rem] ${
                  selected ? "bg-gray-50 dark:bg-white/5" : ""
                }`}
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
                      backgroundColor: over ? OVER : BAR,
                    }}
                  />
                  {r.budget != null && r.budget > 0 && (
                    <span
                      className="absolute -top-1 h-[1.125rem] w-0.5 -translate-x-1/2 rounded"
                      style={{ left: `${Math.min(100, (r.budget / scale) * 100)}%`, backgroundColor: BUDGET_TICK }}
                      title={`${category} budget ${gbp(r.budget)}`}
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
      </div>
      <aside className="hidden lg:flex lg:flex-col lg:gap-5 lg:border-l lg:border-gray-100 lg:pl-8 dark:lg:border-gray-800">
        {picker("w-full")}
        {!loading && known.length > 0 && (
          <dl className="grid gap-4">
            <Stat label="So far" value={gbp(total)} />
            <Stat label="A month on average" value={gbp(avg)} sub={whole.length < known.length ? `not counting ${monthShort(current)}` : undefined} />
            {peak && peak.spent > 0 && <Stat label="Most in a month" value={gbp(peak.spent)} sub={monthShort(peak.month)} />}
            {budgeted.length > 0 && (
              <Stat label="Over budget" value={`${overCount} of ${budgeted.length}`} sub="months" warn={overCount > 0} />
            )}
          </dl>
        )}
      </aside>
      </div>
    </Card>
  );
}

/** A year figure: its label directly above it. */
function Stat({ label, value, sub, warn }: { label: string; value: string; sub?: string; warn?: boolean }) {
  return (
    <div>
      <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-gray-400">{label}</dt>
      <dd className={`mt-0.5 text-xl font-extrabold tabular-nums ${warn ? "text-[#c9584f] dark:text-[#e8938a]" : "text-gray-900 dark:text-white"}`}>
        {value}
        {sub && <span className="ml-1.5 text-xs font-medium text-gray-400">{sub}</span>}
      </dd>
    </div>
  );
}
