import type { BudgetMap } from "../../types/budget";
import { gbp0 as gbp } from "../../lib/format";
import { MAIN_CATEGORIES } from "../../types/categories";
import CurrencyInput from "../CurrencyInput";

interface Props {
  draft: BudgetMap;
  /** Previous month's budget, for reference. */
  lastMonth: BudgetMap;
  /** Full previous-month name, e.g. "September". */
  lastMonthName: string;
  /** Per-category average of the last 12 months' budgets, for reference. */
  average: BudgetMap;
  /** Flex repayments due in the plan month, per category (only those above £0). */
  flex: BudgetMap;
  onChange: (category: string, value: number) => void;
  onCommit: (category: string, value: number) => void;
  /** Flex due in categories with no plan row (e.g. Savings): listed at the foot. */
  flexElsewhere?: { category: string; amount: number }[];
}

/**
 * One line per category: the plan as a bar, with ticks where the 12-month average
 * and last month sit, so a figure that's out of line stands out before it's typed.
 */
export default function PlannerBudgetTable({ draft, lastMonth, lastMonthName, average, flex, onChange, onCommit, flexElsewhere = [] }: Props) {
  const scale = Math.max(
    1,
    ...MAIN_CATEGORIES.flatMap((c) => [draft[c] ?? 0, lastMonth[c] ?? 0, average[c] ?? 0]),
  );
  const pct = (v: number) => `${Math.min(100, (v / scale) * 100)}%`;

  return (
    // Fills the row's height (the side column sets it when it's taller); the
    // category rows share any extra space so the card ends level with its neighbour.
    <section className="h-full min-w-0">
      <ul className="flex h-full flex-col overflow-hidden rounded-3xl bg-white ring-1 ring-gray-100 dark:bg-gray-900 dark:ring-gray-800">
        {MAIN_CATEGORIES.map((cat) => {
          const planned = draft[cat] ?? 0;
          const avg = average[cat] ?? 0;
          const last = lastMonth[cat] ?? 0;
          const due = flex[cat] ?? 0;
          // Compared in whole pounds, as shown: a plan of £285 against £285.40
          // due isn't flagged as short when both read £285.
          const short = Math.round(due) > Math.round(planned);
          return (
            <li key={cat} className="flex flex-1 items-center gap-3 border-b border-gray-50 px-4 py-3 last:border-0 dark:border-gray-800/60 sm:gap-4 sm:px-5">
              <div className="min-w-0 flex-1">
                {/* Phones put the references on a line of their own, in short form,
                    so a third one (Flex) still fits beside the input. */}
                <div className="flex flex-col gap-0.5 sm:flex-row sm:flex-wrap sm:items-baseline sm:justify-between sm:gap-x-3">
                  <span className="truncate text-sm font-semibold">{cat}</span>
                  <span className="whitespace-nowrap text-[11px] tabular-nums text-gray-400">
                    <span className="sm:hidden">avg</span>
                    <span className="max-sm:hidden">average</span> {gbp(avg)} ·{" "}
                    <span className="text-[#9c8761] dark:text-[#c8b58f]">
                      <span className="sm:hidden">{lastMonthName.slice(0, 3)}</span>
                      <span className="max-sm:hidden">{lastMonthName}</span> {gbp(last)}
                    </span>
                    {due > 0 && (
                      <>
                        {" · "}
                        {/* The one reference you act on: a plan below what Flex will
                            take that month can't cover it, so it says so. */}
                        {/* Information only: what Flex will take from this category this month. */}
                        <span
                          className={short ? "font-semibold text-[#c9584f] dark:text-[#e8938a]" : "font-medium text-[#7d72a3] dark:text-[#a59bc4]"}
                          title={short ? `Plan is ${gbp(due - planned)} short of the Flex repayments due` : "Flex repayments due this month"}
                        >
                          <span className="sm:hidden">Flex</span>
                          <span className="max-sm:hidden">Flex due</span> {gbp(due)}
                          {short && <span className="sr-only"> — plan is short of it</span>}
                        </span>
                      </>
                    )}
                  </span>
                </div>
                <div className="relative mt-2 h-2 rounded-full bg-gray-100 dark:bg-gray-800">
                  <div className="h-full rounded-full bg-gradient-to-r from-[#8ea3c7] to-[#5a6f95] transition-[width] duration-300" style={{ width: pct(planned) }} />
                  {avg > 0 && <span className="absolute -top-1 h-4 w-0.5 -translate-x-1/2 rounded bg-gray-400 dark:bg-gray-500" style={{ left: pct(avg) }} />}
                  {last > 0 && <span className="absolute -top-1 h-4 w-0.5 -translate-x-1/2 rounded bg-[#c8b58f]" style={{ left: pct(last) }} />}
                </div>
              </div>
              <CurrencyInput
                value={planned}
                onLiveChange={(n) => onChange(cat, n)}
                onCommit={(n) => onCommit(cat, n ?? 0)}
                className="w-24 shrink-0 rounded-xl border border-gray-200 bg-transparent px-2 py-1.5 text-center font-bold tabular-nums text-gray-900 focus:border-[#8ea3c7] focus:outline-none dark:border-gray-700 dark:text-white dark:focus:border-[#8ea3c7] sm:w-28"
              />
            </li>
          );
        })}
        {flexElsewhere.length > 0 && (
          <li className="px-4 py-2.5 text-[11px] text-gray-400 sm:px-5">
            Also Flex due:{" "}
            {flexElsewhere.map((r, i) => (
              <span key={r.category}>
                {i > 0 && " · "}
                <span className="font-medium text-[#7d72a3] dark:text-[#a59bc4]">
                  {r.category} {gbp(r.amount)}
                </span>
              </span>
            ))}
          </li>
        )}
      </ul>
    </section>
  );
}

/** "The plan" title and the bar legend; sits above the plan card, outside it. */
export function PlannerHeading({ lastMonthName, flexFailed }: { lastMonthName: string; flexFailed?: boolean }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 className="text-lg font-extrabold tracking-tight">The plan</h2>
        <p className="text-xs text-gray-400">
          Saves as you go
          {/* Without this, missing Flex figures would read as nothing due. */}
          {flexFailed && <span className="text-[#c9584f] dark:text-[#e8938a]"> · Flex repayments couldn't load</span>}
        </p>
      </div>
      <div className="flex items-center gap-3 text-[11px] text-gray-500 dark:text-gray-400">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-4 rounded-full bg-gradient-to-r from-[#8ea3c7] to-[#5a6f95]" /> Plan
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-0.5 rounded bg-gray-400" /> 12-month average
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-0.5 rounded bg-[#c8b58f]" /> {lastMonthName}
        </span>
      </div>
    </div>
  );
}
