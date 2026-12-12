import type { ReactNode } from "react";
import { gbp0 as gbp } from "../../lib/format";
import { CHART, STATUS } from "../../lib/chart";

export interface BreakdownRow {
  category: string;
  budget: number;
  spent: number;
}

const BAR = CHART.slate;
const OVER = CHART.bad;

/**
 * The category breakdown shared by Budget and History: a total tile across the
 * top, then one compact tile per category — name and share used, what was
 * spent against the budget, a progress bar, and what's left. Everything about a
 * category sits together in its own tile, at every width.
 *
 * Budget passes an editable budget (`renderBudget`); History shows plain figures.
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
  return (
    <div className="space-y-2.5 p-2.5 sm:space-y-3 sm:p-3">
      {totals && <TotalTile budget={totals.budget} spent={totals.spent} />}
      <ul className="space-y-2">
        {rows.map((row) => (
          <Tile
            key={row.category}
            row={row}
            budgetCell={renderBudget ? renderBudget(row) : gbp(row.budget)}
          />
        ))}
      </ul>
    </div>
  );
}

/** Left / over / spot on, from budget and spend, in whole pounds. */
function standing(budget: number, spent: number) {
  const left = Math.round(budget - spent) || 0; // never −0
  return {
    left,
    over: left < 0,
    text:
      left < 0
        ? `${gbp(-left)} over`
        : left > 0
          ? `${gbp(left)} left`
          : "On budget",
    tone: left < 0 ? STATUS.over : left > 0 ? STATUS.under : "text-gray-400",
  };
}

/** The bar: its track is the budget; past it, it fills red with a notch where the budget ran out. */
function Progress({
  budget,
  spent,
  thick = false,
}: {
  budget: number;
  spent: number;
  thick?: boolean;
}) {
  const over = Math.round(spent - budget) > 0;
  const scale = Math.max(1, budget, spent);
  return (
    <div
      className={`relative overflow-hidden rounded-full bg-gray-200/70 dark:bg-white/[0.07] ${thick ? "h-2.5" : "h-1.5"}`}
    >
      <span
        className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-500"
        style={{
          width: `${(spent / scale) * 100}%`,
          backgroundColor: over ? OVER : BAR,
        }}
      />
      {over && budget > 0 && (
        <span
          className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white/90 dark:bg-gray-950/80"
          style={{ left: `${(budget / scale) * 100}%` }}
          title={`Budget ${gbp(budget)}`}
        />
      )}
    </div>
  );
}

function Tile({
  row,
  budgetCell,
}: {
  row: BreakdownRow;
  budgetCell: ReactNode;
}) {
  const { budget, spent } = row;
  const s = standing(budget, spent);
  const pct = budget > 0 ? Math.round((spent / budget) * 100) : null;
  return (
    // Phone: name | spent, then the bar with its status right beside it. Wider: one slim line,
    // the label block a fixed width so every bar starts at the same place.
    <li className="flex flex-col gap-2 rounded-xl bg-gray-50 px-3.5 py-2.5 ring-1 ring-gray-100 transition hover:ring-gray-200 dark:bg-white/[0.03] dark:ring-white/[0.06] dark:hover:ring-white/[0.12] sm:flex-row sm:items-center sm:gap-5 sm:px-4">
      <div className="flex min-w-0 items-center justify-between gap-3 sm:w-[22rem] sm:shrink-0">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-semibold text-gray-800 dark:text-gray-100">
            {row.category}
          </span>
          {pct !== null && (
            <span
              className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                s.over
                  ? "bg-[#e0786f]/15 text-[#c9584f] dark:text-[#e8938a]"
                  : "bg-gray-200/70 text-gray-500 dark:bg-white/[0.06] dark:text-gray-400"
              }`}
            >
              {pct}%
            </span>
          )}
        </div>
        <p className="flex shrink-0 items-baseline gap-x-1 whitespace-nowrap tabular-nums">
          <span className="text-xs text-gray-400">Spent</span>
          <span
            className={`text-base font-extrabold tracking-tight ${s.over ? STATUS.over : "text-gray-900 dark:text-white"}`}
          >
            {gbp(spent)}
          </span>
          <span className="text-xs text-gray-400">of</span>
          <span className="text-xs font-medium text-gray-500 dark:text-gray-400">
            {budgetCell}
          </span>
        </p>
      </div>
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className="flex-1">
          <Progress budget={budget} spent={spent} />
        </div>
        <p
          className={`min-w-[4.5rem] shrink-0 whitespace-nowrap text-right text-xs font-semibold tabular-nums ${s.tone}`}
        >
          {s.text}
        </p>
      </div>
    </li>
  );
}

function TotalTile({ budget, spent }: { budget: number; spent: number }) {
  const s = standing(budget, spent);
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-gray-50 p-4 ring-1 ring-gray-100 dark:bg-white/[0.03] dark:ring-white/[0.06] sm:flex-row sm:items-center sm:gap-6 sm:p-5">
      <div className="shrink-0">
        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-gray-400">
          Total
        </p>
        <p className="mt-1 flex items-baseline gap-1 tabular-nums">
          <span
            className={`text-2xl font-extrabold tracking-tight ${s.over ? STATUS.over : "text-gray-900 dark:text-white"}`}
          >
            {gbp(spent)}
          </span>
          <span className="text-sm text-gray-400">of {gbp(budget)}</span>
        </p>
      </div>
      <div className="flex-1">
        <Progress budget={budget} spent={spent} thick />
      </div>
      <span
        className={`w-fit shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${
          s.over
            ? `bg-[#e0786f]/15 ${STATUS.over}`
            : s.left > 0
              ? `bg-[#a9c48f]/15 ${STATUS.under}`
              : "bg-gray-200/70 text-gray-500 dark:bg-white/[0.06]"
        }`}
      >
        {s.text}
      </span>
    </div>
  );
}
