import type { BudgetMap } from "../types/budget";
import { MAIN_CATEGORIES } from "../types/categories";
import { addMonths } from "./savingsGoal";
import { toMonthKey } from "./format";

/** How far back the planner's "average" tick looks. */
export const AVERAGE_MONTHS = 12;

/**
 * Per-category average over the saved budgets in the `AVERAGE_MONTHS` months
 * before `planMonth` — a rolling window, so it never goes stale at New Year.
 * Months still to come are left out (they're guesses, not budgets lived by),
 * and months without a saved budget are skipped rather than counted as £0.
 */
export function recentAverage(all: Record<string, BudgetMap>, planMonth: string, now = new Date()): BudgetMap {
  const from = addMonths(planMonth, -AVERAGE_MONTHS);
  const current = toMonthKey(now);
  const months = Object.keys(all).filter((m) => m >= from && m < planMonth && m <= current);
  if (months.length === 0) return {};
  const avg: BudgetMap = {};
  for (const cat of MAIN_CATEGORIES) {
    const sum = months.reduce((s, m) => s + (all[m][cat] ?? 0), 0);
    avg[cat] = Math.round(sum / months.length);
  }
  return avg;
}
