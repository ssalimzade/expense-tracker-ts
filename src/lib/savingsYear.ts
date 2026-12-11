import type { SavingsRow } from "../types/savings";
import { monthsOfYear } from "./years";

/** Rows made up here rather than saved — kept apart so stats can skip them. */
const blanks = new WeakSet<SavingsRow>();

/** Whether a row is a blank month this module filled in (nothing saved yet). */
export const isBlankRow = (row: SavingsRow) => blanks.has(row);

/** "2027-02" → "2027-02-01T00:00:00" / "2027-02-28T00:00:00" — how saved rows are dated. */
export const savingsMonthDates = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  const last = String(new Date(y, m, 0).getDate()).padStart(2, "0");
  return { start_date: `${month}-01T00:00:00`, end_date: `${month}-${last}T00:00:00` };
};

/** A month with nothing recorded yet, dated the way a saved row is. */
const blankRow = (month: string, starting: number): SavingsRow => {
  const row: SavingsRow = {
  ...savingsMonthDates(month),
  starting_balance: starting,
  home_contributions: 0,
  savings: 0,
  adjustments: 0,
  investments: 0,
  // Nothing goes in or out, so it ends where it starts (the server's `rechain`
  // reads ending = starting + savings + adjustments).
  ending_balance: starting,
  adjustment_notes: "",
  };
  blanks.add(row);
  return row;
};

/**
 * The months a Savings year shows. A past year shows the rows it has. This
 * year and later show all twelve, the missing ones as blank rows that carry
 * the balance on from the month before — so next year can be planned before
 * anything is saved for it. Editing a blank row saves it; the server then
 * chains it like any other.
 *
 * Never before the first saved month: the server treats the earliest row as
 * the seed of the whole chain, so a blank January saved ahead of a real June
 * would replace June's opening balance.
 */
export function savingsYearRows(all: SavingsRow[], year: string, currentYear: string): SavingsRow[] {
  const sorted = [...all].sort((a, b) => a.start_date.localeCompare(b.start_date));
  const inYear = sorted.filter((r) => r.start_date.startsWith(year));
  if (year < currentYear) return inYear;

  const byMonth = new Map(inYear.map((r) => [r.start_date.slice(0, 7), r]));
  const before = sorted.filter((r) => r.start_date < `${year}-01`).pop();
  const first = sorted[0]?.start_date.slice(0, 7);
  let balance = before?.ending_balance ?? 0;
  return monthsOfYear(year)
    .filter((month) => !first || month >= first)
    .map((month) => {
      const row = byMonth.get(month) ?? blankRow(month, balance);
      balance = row.ending_balance;
      return row;
    });
}

/**
 * Investments only started being tracked part-way through. Past years show the
 * column only from the first year that has one; this year and later always
 * show it, so one can be entered before any is recorded.
 */
export function tracksInvestments(all: SavingsRow[], year: string, currentYear: string): boolean {
  if (year >= currentYear) return true;
  const first = all
    .filter((r) => (r.investments ?? 0) !== 0)
    .map((r) => r.start_date.slice(0, 4))
    .sort()[0];
  return first !== undefined && year >= first;
}
