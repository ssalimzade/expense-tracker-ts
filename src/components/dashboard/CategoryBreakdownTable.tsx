import type { ReactNode } from "react";
import { gbp0 as gbp } from "../../lib/format";
import { STATUS } from "../../lib/chart";
import { catColor } from "../../lib/repayments";

export interface BreakdownRow {
  category: string;
  budget: number;
  spent: number;
}

/** Share of the budget used; 999 marks spend with no budget at all. */
export const usedPct = (budget: number, spent: number) =>
  budget > 0 ? (spent / budget) * 100 : spent > 0 ? 999 : 0;

export const usedBarColor = STATUS.bar;

/**
 * The desktop category table shared by Budget and History, so the two stay
 * identical. Budget passes an editable budget cell; History shows plain figures
 * and a totals row.
 */
export default function CategoryBreakdownTable({
  rows,
  renderBudget,
  totals,
}: {
  rows: BreakdownRow[];
  renderBudget?: (row: BreakdownRow) => ReactNode;
  totals?: { budget: number; spent: number };
}) {
  const th = "pb-2.5 pt-4 text-[10px] font-bold uppercase tracking-[0.16em] text-gray-400 dark:text-gray-500";
  const num = "py-2.5 pl-4 text-right tabular-nums";

  return (
    <div className="hidden overflow-x-auto md:block">
      <table className="w-full min-w-[640px] text-sm">
        <colgroup>
          <col className="w-[22%]" />
          <col className="w-[13%]" />
          <col className="w-[13%]" />
          <col className="w-[15%]" />
          <col />
        </colgroup>
        <thead>
          <tr className="border-b border-gray-100 dark:border-gray-800">
            <th className={`${th} pl-6 text-left`}>Category</th>
            <th className={`${th} pl-4 text-right`}>Budget</th>
            <th className={`${th} pl-4 text-right`}>Spent</th>
            <th className={`${th} pl-4 text-right`}>Remaining</th>
            <th className={`${th} pl-10 pr-6 text-left`}>Used</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-50 dark:divide-gray-800/60">
          {rows.map((row) => (
            <tr key={row.category} className="transition-colors hover:bg-gray-50 dark:hover:bg-white/[0.02]">
              <td className="py-2.5 pl-6">
                <span className="flex items-center gap-2.5 font-medium text-gray-800 dark:text-gray-100">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: catColor(row.category) }} />
                  {row.category}
                </span>
              </td>
              <td className={`${num} text-gray-900 dark:text-white`}>
                {renderBudget ? renderBudget(row) : gbp(row.budget)}
              </td>
              <td className={`${num} text-gray-500 dark:text-gray-400`}>{gbp(row.spent)}</td>
              <td className={num}>
                <RemainingPill amount={row.budget - row.spent} />
              </td>
              <td className="py-2.5 pl-10 pr-6">
                <UsedBar pct={usedPct(row.budget, row.spent)} />
              </td>
            </tr>
          ))}
        </tbody>
        {totals && (
          <tfoot>
            <tr className="border-t border-gray-100 bg-gray-50/70 dark:border-gray-800 dark:bg-white/[0.025]">
              <td className="py-3 pl-6 text-[11px] font-bold uppercase tracking-[0.14em] text-gray-500 dark:text-gray-400">Total</td>
              <td className={`${num} py-3 font-bold text-gray-900 dark:text-white`}>{gbp(totals.budget)}</td>
              <td className={`${num} py-3 font-bold text-gray-900 dark:text-white`}>{gbp(totals.spent)}</td>
              <td className={`${num} py-3`}>
                <RemainingPill amount={totals.budget - totals.spent} strong />
              </td>
              <td className="py-3 pl-10 pr-6">
                <UsedBar pct={usedPct(totals.budget, totals.spent)} strong />
              </td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

/** Remaining as a soft pill: green left, red over, grey when spot on. */
function RemainingPill({ amount, strong = false }: { amount: number; strong?: boolean }) {
  const n = Math.round(amount);
  const tone =
    n < 0
      ? `bg-[#e0786f]/10 ${STATUS.over}`
      : n > 0
        ? `bg-[#a9c48f]/15 ${STATUS.under}`
        : "bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400";
  return (
    <span className={`inline-block min-w-[3.5rem] rounded-full px-2.5 py-0.5 text-center text-xs tabular-nums ${strong ? "font-bold" : "font-semibold"} ${tone}`}>
      {n < 0 ? `−${gbp(-n)}` : gbp(n)}
    </span>
  );
}

/** Share of the budget used, as a slim bar with the percentage beside it. */
function UsedBar({ pct, strong = false }: { pct: number; strong?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
        <div className={`h-full rounded-full transition-all ${usedBarColor(pct)}`} style={{ width: `${Math.min(pct, 100)}%` }} />
      </div>
      <span className={`w-10 shrink-0 text-right text-xs tabular-nums ${strong ? "font-semibold text-gray-600 dark:text-gray-300" : "text-gray-400"}`}>
        {pct >= 999 ? "—" : `${pct.toFixed(0)}%`}
      </span>
    </div>
  );
}
