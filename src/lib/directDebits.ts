import type { DirectDebit } from "../api/plan";
import type { BudgetMap } from "../types/budget";
import type { RentData } from "../types/rent";
import type { Transaction } from "../types/transaction";
import { rentCell, rentIsPaid, rentShare } from "./rent";
import { addMonths } from "./savingsGoal";

/**
 * How much each account needs to hold so its direct debits clear
 * (BUSINESS_RULES.md → Direct debits).
 *
 * The horizon is the next payday. Salary lands at the end of the month for the
 * month after, so before it lands only this month's unpaid debits are still to
 * come; once it has landed, next month's are too — they all go out before the
 * following payday.
 */

/** Accounts a direct debit can come from. Lloyds joins this list when it's live. */
export const DEBIT_ACCOUNTS = [
  { key: "monzo", label: "Monzo" },
  { key: "chase", label: "Chase" },
  { key: "santander", label: "Santander" },
  { key: "nationwide", label: "Nationwide" },
] as const;

export const debitAccountLabel = (key: string) =>
  DEBIT_ACCOUNTS.find((a) => a.key === key)?.label ?? key;

export interface DueDebit {
  debit: DirectDebit;
  month: string;
  amount: number;
  paid: boolean;
}

export interface AccountNeed {
  key: string;
  label: string;
  balance: number;
  /** Every debit on the account within the horizon, paid ones included (shown ticked). */
  debits: DueDebit[];
  /** Sum of the unpaid ones — what the account must still hold. */
  needed: number;
  /** balance − needed; negative means short. */
  spare: number;
}

export interface NeedsInput {
  debits: DirectDebit[];
  rent: RentData;
  /** Budgets for this month and next (next may be empty — this month's stand in). */
  budgets: { current: BudgetMap; next: BudgetMap };
  /** This month's transactions, for "has it gone out yet" matching. */
  transactions: Transaction[];
  month: string;
  /** Day of the month today, for fixed debits with no match text. */
  today: number;
  salaryLanded: boolean;
  /** Live balance per account key. */
  balances: Record<string, number>;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Whole words only: "EE" must not match "COFFEE" or "FEES". Bank text runs
 * words into punctuation ("EE*LIMITED"), so anything that isn't a letter or a
 * digit counts as a boundary.
 */
export const descriptionMatches = (description: string, text: string) =>
  new RegExp(`(^|[^A-Z0-9])${escape(text.trim().toUpperCase())}($|[^A-Z0-9])`).test(description.toUpperCase());

const matches = (t: Transaction, text: string) => t.amount < 0 && descriptionMatches(t.description, text);

/** One debit for one month: what it comes to and whether it has gone. */
export function resolveDebit(d: DirectDebit, month: string, inp: NeedsInput): DueDebit {
  const isCurrent = month === inp.month;
  // Only this month's transactions are loaded; next month's can't have gone yet.
  const seen = isCurrent && !!d.match && inp.transactions.some((t) => matches(t, d.match!));
  switch (d.source.kind) {
    case "rent": {
      const key = d.source.key;
      const paid = rentIsPaid(inp.rent, month, key) || seen;
      // Unpaid, your share of the allocation; paid, what actually went. Next
      // month's row is often not filled in yet; a blank one would read £0 and
      // call the account spare, so this month's allocation stands in.
      const blank = !paid && month !== inp.month && !rentCell(inp.rent, month, key).amount;
      const amount = blank ? rentCell(inp.rent, inp.month, key).amount ?? 0 : rentShare(inp.rent, month, key);
      return { debit: d, month, amount, paid };
    }
    case "category": {
      const b = isCurrent ? inp.budgets.current : inp.budgets.next;
      const amount = b[d.source.name] ?? inp.budgets.current[d.source.name] ?? 0;
      return { debit: d, month, amount, paid: seen };
    }
    case "fixed": {
      // With no text to look for, a debit counts as gone once its day passes.
      const byDay = isCurrent && !d.match && d.day != null && inp.today >= d.day;
      return { debit: d, month, amount: d.source.amount, paid: seen || byDay };
    }
  }
}

export function accountNeeds(inp: NeedsInput): AccountNeed[] {
  const months = inp.salaryLanded ? [inp.month, addMonths(inp.month, 1)] : [inp.month];
  const known = new Set<string>(DEBIT_ACCOUNTS.map((a) => a.key));
  // Accounts in use that aren't in the list yet (e.g. a debit saved on Lloyds
  // before the code knows it) still get a card rather than vanishing.
  const keys = [...DEBIT_ACCOUNTS.map((a) => a.key as string), ...inp.debits.map((d) => d.account).filter((k) => !known.has(k))];
  return [...new Set(keys)].map((key) => {
    const debits = inp.debits
      .filter((d) => d.account === key)
      .flatMap((d) => months.map((m) => resolveDebit(d, m, inp)))
      .filter((x) => x.amount > 0 || !x.paid);
    const needed = debits.filter((x) => !x.paid).reduce((s, x) => s + x.amount, 0);
    const balance = inp.balances[key] ?? 0;
    return { key, label: debitAccountLabel(key), balance, debits, needed, spare: balance - needed };
  });
}

/** A fresh, unique id for a new debit. */
export const newDebitId = (label: string, taken: Set<string>) => {
  const base = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 30) || "debit";
  let id = base;
  for (let i = 2; taken.has(id); i++) id = `${base}_${i}`;
  return id;
};
