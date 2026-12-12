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
 * The category breakdown shared by Budget and History: one slim full-width row
 * per category — name and share used, what was spent against the budget, a
 * progress bar, and what's left. The total lives in each tab's hero, not here.
 *
 * Budget passes an editable budget (`renderBudget`); History shows plain figures.
 */
export default function CategoryBreakdownTable({
  rows,
  renderBudget,
}: {
  rows: BreakdownRow[];
  renderBudget?: (row: BreakdownRow) => ReactNode;
}) {
  return (
    <div className="p-2.5 sm:p-3">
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
  if (budget <= 0 && spent <= 0) return { over: false, text: "No budget", tone: STATUS.quiet, chip: STATUS.quietChip };
  return {
    over: left < 0,
    text:
      left < 0
        ? `${gbp(-left)} over`
        : left > 0
          ? `${gbp(left)} left`
          : "On budget",
    tone: left < 0 ? STATUS.over : left > 0 ? STATUS.under : STATUS.quiet,
    chip: left < 0 ? STATUS.overChip : left > 0 ? STATUS.underChip : STATUS.quietChip,
  };
}

/** The bar: its track is the budget; past it, it fills red with a notch where the budget ran out. */
function Progress({ budget, spent, over }: { budget: number; spent: number; over: boolean }) {
  const scale = Math.max(1, budget, spent);
  return (
    <div
      className={`relative overflow-hidden rounded-full bg-gray-200/70 dark:bg-white/[0.07] h-1.5`}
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
      <div className="flex min-w-0 items-center justify-between gap-3 sm:w-[21rem] sm:shrink-0">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-semibold text-gray-800 dark:text-gray-100">
            {row.category}
          </span>
          {pct !== null && (
            <span
              className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                s.over ? `${STATUS.overChip} ${STATUS.over}` : `${STATUS.quietChip} ${STATUS.quiet}`
              }`}
            >
              {pct}%
            </span>
          )}
        </div>
        {/* Spent and budget as one two-part pill: what went, out of what was allowed. Each
            half has one width, labels left and figures right, so every row's pill lines up. */}
        <p className="flex shrink-0 items-stretch whitespace-nowrap rounded-full text-xs tabular-nums ring-1 ring-gray-200 dark:ring-white/10">
          <span
            className={`flex min-w-[5.5rem] items-baseline justify-between gap-1 rounded-l-full px-2 py-0.5 ${s.over ? STATUS.overChip : "bg-white dark:bg-white/[0.07]"}`}
          >
            <span className="text-[10px] text-gray-400">Spent</span>
            <span className={`font-extrabold tracking-tight ${s.over ? STATUS.over : "text-gray-900 dark:text-white"}`}>
              {gbp(spent)}
            </span>
          </span>
          {/* A label, so a tap anywhere on this half reaches the budget field on the Budget tab. */}
          <label className="flex min-w-[4.5rem] items-baseline justify-between gap-1 border-l border-gray-200 px-2 py-0.5 dark:border-white/10">
            <span className="text-[10px] text-gray-400">of</span>
            <span className="font-medium text-gray-500 dark:text-gray-400">{budgetCell}</span>
          </label>
        </p>
      </div>
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className="flex-1">
          <Progress budget={budget} spent={spent} over={s.over} />
        </div>
        {/* A chip of one width for ordinary figures, so the bars are the same length. */}
        <p
          className={`min-w-[5.25rem] shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-center text-[11px] font-semibold tabular-nums ${s.chip} ${s.tone}`}
        >
          {s.text}
        </p>
      </div>
    </li>
  );
}
