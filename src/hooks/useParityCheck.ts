import { useTransactions } from "./useTransactions";
import { useBudget } from "./useBudget";
import { useArchive } from "./useArchive";
import { useRent } from "./useRent";
import { useBalance, useAccountBalances } from "./useBalance";
import { useSyntheticRepayments } from "./useRepayments";
import { useParitySettings } from "./usePlan";
import { parity } from "../lib/parity";
import { accountsTotal } from "../lib/balances";
import { totalSpend } from "../lib/spend";
import { toMonthKey } from "../lib/format";
import { addMonths } from "../lib/savingsGoal";
import { MAIN_CATEGORIES } from "../types/categories";
import type { BudgetMap } from "../types/budget";

const budgetTotal = (b: BudgetMap | undefined) => MAIN_CATEGORIES.reduce((a, c) => a + (b?.[c] ?? 0), 0);

/**
 * Last month's closing Remaining and its transactions — the opening figure of
 * the parity check needs both. A past month reads its frozen archive when one
 * exists, exactly as the Budget tab does. Pass null to skip fetching.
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
 * The current month's parity check, from saved figures — for views outside the
 * Budget tab. The Budget tab runs the same `parity()` on its live draft.
 */
export function useCurrentParity() {
  const month = toMonthKey(new Date());
  const tx = useTransactions(month);
  const budget = useBudget(month);
  const rent = useRent();
  const balance = useBalance(month);
  const live = useAccountBalances();
  const synthetic = useSyntheticRepayments();
  const settings = useParitySettings();
  const prev = usePreviousMonth(month);

  const error = tx.error || budget.error || rent.error || balance.error || live.error;
  const ready = tx.data && budget.data && rent.data && balance.data && live.data && prev !== undefined;
  if (!ready) return { month, loading: true as const, error };

  const { month: _m, ...values } = balance.data!;
  void _m;
  const flexSpend = (synthetic.data ?? [])
    .filter((r) => r.month === month)
    .reduce((s, r) => s + Math.abs(r.amount), 0);
  const result = parity({
    month,
    rent: rent.data!,
    accountsTotal: accountsTotal(values, live.data!, true),
    budget: budgetTotal(budget.data!.budgets),
    spent: totalSpend(tx.data!),
    transactions: tx.data!,
    flexSpend,
    prev: prev ?? undefined,
    carryInMoved: !!settings.data?.carry_in_moved[month],
  });
  return {
    month,
    loading: false as const,
    result,
    transactions: tx.data!,
    budgets: budget.data!.budgets,
    values,
    live: live.data!,
    rent: rent.data!,
  };
}
