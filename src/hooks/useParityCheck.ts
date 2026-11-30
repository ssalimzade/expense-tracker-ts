import { useTransactions } from "./useTransactions";
import { useBudget } from "./useBudget";
import { useArchive } from "./useArchive";
import { useBalance, useBalanceHistory } from "./useBalance";
import { useRepayments } from "./useRepayments";
import { AUTO_SOURCES } from "../lib/balances";
import { flexSchedule } from "../lib/repayments";
import { totalSpend } from "../lib/spend";
import { addMonths } from "../lib/savingsGoal";
import { MAIN_CATEGORIES } from "../types/categories";
import type { BudgetMap } from "../types/budget";

export const budgetTotal = (b: BudgetMap | undefined) => MAIN_CATEGORIES.reduce((a, c) => a + (b?.[c] ?? 0), 0);

/** "2026-11" → "2026-10-31". */
export const lastDayBefore = (month: string) => {
  const d = new Date(`${month}-01T12:00:00Z`);
  d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
};

/**
 * Last month's closing Remaining and its transactions — the estimated opening
 * figure needs both. A past month reads its frozen archive when one exists,
 * exactly as the Budget tab does. Pass null to skip fetching.
 */
export function usePreviousMonth(month: string | null) {
  const prev = month ? addMonths(month, -1) : "";
  const tx = useTransactions(prev);
  const budget = useBudget(prev);
  const archive = useArchive(prev || null);
  // undefined = still loading; null = settled without data (a failed request),
  // so callers can stop waiting and run the check without the opening figure.
  if (!month) return undefined;
  if (tx.isLoading || budget.isLoading || archive.isLoading) return undefined;
  if (!tx.data) return null;
  const rows = archive.isSuccess ? archive.data ?? [] : [];
  const spent = rows.length ? rows.reduce((s, r) => s + r["Spent (£)"], 0) : totalSpend(tx.data);
  return { remaining: budgetTotal(budget.data?.budgets) - spent, transactions: tx.data };
}

/**
 * The accounts as the month began: every live account's end-of-day balance on
 * the last day of last month, plus Marcus as last month saved it (Marcus is
 * typed in, so its history is the balance card's). undefined while loading;
 * null when the history doesn't cover that day — the check then estimates.
 */
export function useOpeningBalances(month: string | null) {
  const day = month ? lastDayBefore(month) : null;
  const history = useBalanceHistory(day);
  const prevBalance = useBalance(month ? addMonths(month, -1) : "");
  if (!month) return undefined;
  if (history.isLoading || prevBalance.isLoading) return undefined;
  // Without last month's Marcus the figure would be short by all of it.
  if (!prevBalance.data) return null;
  const balances = history.data?.balances ?? {};
  const days = history.data?.days ?? {};
  // Every live account must be there, for that very day — the server falls
  // back up to five days, and an older figure would skew the opening quietly.
  const missing = AUTO_SOURCES.filter((k) => typeof balances[k] !== "number" || days[k] !== day);
  if (!history.data || missing.length) return null;
  const live = AUTO_SOURCES.reduce((s, k) => s + (balances[k] ?? 0), 0);
  return { accounts: live + (prevBalance.data.savings ?? 0), day: day! };
}

/** The Repayments-tab Flex schedule for `month`. undefined while loading. */
export function useFlexSchedule(month: string | null) {
  const repayments = useRepayments();
  if (!month || repayments.isLoading) return undefined;
  return flexSchedule(repayments.data ?? [], month, MAIN_CATEGORIES);
}
