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
import { useAllBudgets } from "../../hooks/useBudget";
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

type Choice = { kind: "cat" | "sub"; name: string; title: string };

// One walk over the categories gives both the menu and what each value means.
const ENTRIES: { option: SelectOption; choice: Choice }[] = MAIN_CATEGORIES.flatMap((cat) => {
  const subs = subsOf(cat);
  const whole = {
    option: { value: `cat:${cat}`, label: cat },
    choice: { kind: "cat" as const, name: cat, title: cat },
  };
  if (subs.length < 2) return [whole];
  return [
    whole,
    ...subs.map((sub) => {
      const title = `${subLabel(sub, cat)} · ${cat}`;
      return {
        option: { value: `sub:${sub}`, label: subLabel(sub, cat), selectedLabel: title, indent: true },
        choice: { kind: "sub" as const, name: sub, title },
      };
    }),
  ];
});
const OPTIONS: SelectOption[] = ENTRIES.map((e) => e.option);
// What each value means, looked up rather than parsed back out of the string.
const CHOICES = new Map<string, Choice>(ENTRIES.map((e) => [e.option.value, e.choice]));

const readSaved = (): string => {
  try {
    const v = localStorage.getItem(STORAGE_KEY) ?? "";
    if (CHOICES.has(v)) return v;
    // Saved before categories were offered: a bare sub-category name.
    const cat = Object.prototype.hasOwnProperty.call(SUBCATEGORY_TO_CATEGORY, v) ? SUBCATEGORY_TO_CATEGORY[v] : undefined;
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
 * A whole category reads each closed month's snapshot — the same figures, and
 * budget, as the Category Breakdown below. Sub-categories (which snapshots
 * don't keep) and the month in progress come from transactions, by the Budget
 * tab's rule (refunds net off within each). So a category's months match the
 * breakdown, but needn't equal its sub-categories added up: a snapshot keeps
 * how rows were categorised when the month closed, and a sub-category's net
 * refund reads £0 on its own while it offsets its siblings in the category.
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
  const picked = CHOICES.get(choice) ?? CHOICES.get(OPTIONS[0].value)!;
  const { kind, name, title } = picked;
  const hasSnapshot = new Set(archived);
  const fromSnapshot = (m: string) => kind === "cat" && hasSnapshot.has(m);

  // Only the months a snapshot doesn't answer. A closed month's transactions
  // barely change; keep them ten minutes rather than refetching on remount.
  const txs = useQueries({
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
  // A month with no snapshot (the one in progress) takes the saved budget.
  const needsBudgets = kind === "cat" && months.some((m) => !fromSnapshot(m));
  const budgets = useAllBudgets(needsBudgets);
  const source = (i: number) => (fromSnapshot(months[i]) ? archives[i] : txs[i]);
  const loading = months.some((_, i) => source(i).isLoading) || (needsBudgets && budgets.isLoading);
  const failed = months.some((_, i) => source(i).isError) || (needsBudgets && budgets.isError);
  const rows = months.map((m, i) => {
    if (fromSnapshot(m)) {
      const snapshot = archives[i].data as ArchiveRow[] | undefined;
      const snap = snapshot?.find((r) => r.Category === name);
      return { month: m, spent: snapshot ? snap?.["Spent (£)"] ?? 0 : null, budget: snap?.["Budget (£)"] };
    }
    const data = txs[i].data;
    const spent = data ? (kind === "cat" ? spendByCategory(data) : spendBySubcategory(data))[name] ?? 0 : null;
    // A budget is set per category, so only a whole category is held to one.
    const budget = kind === "cat" ? budgets.data?.[m]?.[name] : undefined;
    return { month: m, spent, budget };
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
  // In whole pounds, like the bars' colour.
  const overCount = budgeted.filter((r) => Math.round(r.spent) > Math.round(r.budget ?? 0)).length;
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
      ariaLabel="Category"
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
        <div className="mb-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-gray-500 dark:text-gray-400 sm:gap-x-3">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-4 rounded-full" style={{ backgroundColor: BAR }} /> Spent
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-4 rounded-full" style={{ backgroundColor: OVER }} /> Over budget
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded" style={{ backgroundColor: BUDGET_TICK }} /> Budget
          </span>
          {rows.some((r) => r.month === current) && (
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-4 rounded-full opacity-50" style={{ backgroundColor: BAR }} /> {monthShort(current).slice(0, 3)} so far
            </span>
          )}
        </div>
      )}
      {failed && <p className="mb-2 text-xs text-[#c9584f] dark:text-[#e8938a]">Some months couldn't load.</p>}
      {months.length === 0 ? (
        <p className="py-6 text-center text-sm text-gray-400">Nothing recorded for {year} yet.</p>
      ) : (
        // Months left to right, the way time reads; each column's track is the
        // year's biggest month, the dash across it is that month's budget.
        <ol className="grid h-52 grid-cols-12 items-stretch gap-1 sm:h-60 sm:gap-2">
          {rows.map((r) => {
            const selected = r.month === selectedMonth;
            const so = r.month === current;
            // In whole pounds, as the figures show — £150.40 against £150 is on budget, not over.
            const over = r.budget != null && r.budget > 0 && Math.round(r.spent ?? 0) > Math.round(r.budget);
            const pct = ((r.spent ?? 0) / scale) * 100;
            const budgetPct = r.budget != null && r.budget > 0 ? Math.min(100, (r.budget / scale) * 100) : 0;
            // Where the budget figure goes: inside the bar when the bar runs well past the line
            // (white, to read on it); just above the bar's top when it only just passes it, so it
            // never straddles the edge; otherwise just above the line. ~8% of a column fits it.
            const labelInBar = pct - budgetPct >= 8;
            const labelAt = pct > budgetPct && !labelInBar ? pct : budgetPct;
            return (
              <li
                key={r.month}
                // Each month keeps its own column, even in a year that starts late.
                style={{ gridColumnStart: Number(r.month.slice(5, 7)) }}
                className="flex min-w-0 flex-col items-center gap-1.5 px-0.5 pb-1.5 pt-1"
              >
                {/* The top margin is the room for the highest budget's figure. */}
                <div
                  className={`relative w-full max-w-[2.5rem] flex-1 rounded-md ${
                    // The picked month: the same column, its track a little lighter.
                    selected ? "bg-gray-200 dark:bg-white/[0.1]" : "bg-gray-100 dark:bg-white/[0.04]"
                  } ${showBudget ? "mt-5" : "mt-1"}`}
                  // On the whole column, so the figures sitting over the bar still show it.
                  title={`${monthShort(r.month)}: ${r.spent === null ? "—" : gbp(r.spent)}${so ? " so far" : ""}${
                    budgetPct > 0 ? ` of a ${gbp(r.budget ?? 0)} budget` : ""
                  }`}
                >
                  <span
                    className={`absolute inset-x-0 bottom-0 rounded-md transition-[height] duration-300 ${so ? "opacity-50" : ""}`}
                    style={{ height: `${pct}%`, backgroundColor: over ? OVER : BAR }}
                  />
                  {/* What was spent sits low in the bar, so the budget can sit on its line. */}
                  <span className="absolute inset-x-0 bottom-1 whitespace-nowrap text-center text-[8px] font-bold tabular-nums tracking-tight text-gray-900 dark:text-white dark:[text-shadow:0_1px_2px_rgb(0_0_0/0.35)] sm:text-[11px]">
                    {/* Phones: a short figure to fit the column; wider: the exact one. */}
                    <span aria-hidden className="sm:hidden">{r.spent === null ? "—" : short(r.spent)}</span>
                    <span aria-hidden className="hidden sm:inline">{r.spent === null ? "—" : gbp(r.spent)}</span>
                    <span className="sr-only">{r.spent === null ? "nothing recorded" : `spent ${gbp(r.spent)}`}</span>
                  </span>
                  {budgetPct > 0 && (
                    <>
                      <span
                        className="absolute -inset-x-0.5 h-0.5 translate-y-1/2 rounded sm:-inset-x-1"
                        style={{ bottom: `${budgetPct}%`, backgroundColor: BUDGET_TICK }}
                      />
                      {/* The budget as plain text by its line (see labelAt). Kept clear of the
                          spent figure when the budget is tiny against the year. */}
                      <span
                        className={`absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-[8px] font-semibold leading-tight tabular-nums sm:text-[10px] ${
                          labelInBar
                            ? "text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.35)]"
                            : "text-gray-500 dark:text-gray-300"
                        }`}
                        style={{ bottom: `max(calc(${labelAt}% + 2px), 1.5rem)` }}
                      >
                        <span aria-hidden className="sm:hidden">{short(r.budget ?? 0)}</span>
                        <span aria-hidden className="hidden sm:inline">{gbp(r.budget ?? 0)}</span>
                        {r.spent !== null && <span className="sr-only">of a {gbp(r.budget ?? 0)} budget</span>}
                      </span>
                    </>
                  )}
                </div>
                <span
                  className={`text-[10px] sm:text-xs ${selected ? "font-bold text-gray-900 dark:text-white" : "text-gray-500 dark:text-gray-400"}`}
                >
                  {monthShort(r.month).slice(0, 3)}
                  {so && <span className="sr-only"> (so far)</span>}
                </span>
              </li>
            );
          })}
        </ol>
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

/** A column's figure, short enough to sit over a narrow column: £308, £1.2k. */
function short(n: number) {
  const k = Math.round(n) / 1000;
  if (Math.abs(k) < 1) return gbp(n);
  // A round figure stays round: £1k, not £1.0k.
  return `£${Math.abs(k) >= 9.95 ? Math.round(k) : Number(k.toFixed(1))}k`;
}
