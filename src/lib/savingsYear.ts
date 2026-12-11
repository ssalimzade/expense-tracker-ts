import type { SavingsRow } from "../types/savings";
import { monthsOfYear } from "./years";

/** A month with nothing recorded yet, dated the way a saved row is. */
const blankRow = (month: string, starting: number): SavingsRow => ({
  start_date: `${month}-01T00:00:00.000`,
  end_date: "",
  starting_balance: starting,
  home_contributions: 0,
  savings: 0,
  adjustments: 0,
  investments: 0,
  // Nothing goes in or out, so it ends where it starts (the server's `rechain`
  // reads ending = starting + savings + adjustments).
  ending_balance: starting,
  adjustment_notes: "",
});

/**
 * The months a Savings year shows. A past year shows the rows it has. This
 * year and later show all twelve, the missing ones as blank rows that carry
 * the balance on from the month before — so next year can be planned before
 * anything is saved for it. Editing a blank row saves it; the server then
 * chains it like any other.
 */
export function savingsYearRows(all: SavingsRow[], year: string, currentYear: string): SavingsRow[] {
  const sorted = [...all].sort((a, b) => a.start_date.localeCompare(b.start_date));
  const inYear = sorted.filter((r) => r.start_date.startsWith(year));
  if (year < currentYear) return inYear;

  const byMonth = new Map(inYear.map((r) => [r.start_date.slice(0, 7), r]));
  const before = sorted.filter((r) => r.start_date < `${year}-01`).pop();
  let balance = before?.ending_balance ?? 0;
  return monthsOfYear(year).map((month) => {
    const row = byMonth.get(month) ?? blankRow(month, balance);
    balance = row.ending_balance;
    return row;
  });
}

/**
 * Investments only started being tracked part-way through; years before the
 * first one hide the column, every year from it on shows it (so a new year can
 * take them before any is recorded).
 */
export function tracksInvestments(all: SavingsRow[], year: string): boolean {
  const first = all
    .filter((r) => (r.investments ?? 0) !== 0)
    .map((r) => r.start_date.slice(0, 4))
    .sort()[0];
  return first !== undefined && year >= first;
}
