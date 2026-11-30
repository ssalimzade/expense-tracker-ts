import type { DirectDebit } from "../api/plan";
import type { BudgetMap } from "../types/budget";
import type { RentData } from "../types/rent";
import type { Transaction } from "../types/transaction";
import { MAIN_CATEGORIES } from "../types/categories";
import { accountNeeds, type DueDebit } from "./directDebits";
import { leftToPay, monthName, salaryCredits, dayMonth } from "./parity";
import { rentCell, rentIsPaid, rentItemStarted, rentShare } from "./rent";
import { addMonths } from "./savingsGoal";

/**
 * The payday plan for one month page (BUSINESS_RULES.md → Payday): at the end
 * of a month the next one is planned. Salary lands in Monzo before the month
 * ends, then rent goes, the bill accounts are topped up for
 * their direct debits, AMEX is cleared, home contribution and any savings or
 * investments go out, next month's budget stays — and whatever is left over
 * is spare, to move to savings or investments.
 */

export type StepKind = "in" | "out" | "move";

export interface PaydayStep {
  id: string;
  kind: StepKind;
  title: string;
  detail?: string;
  amount: number;
  done: boolean;
  /** Done by itself (salary seen, Rent tab ticked, account already covered) — no tick. */
  auto: boolean;
}

export interface PaydayLine {
  label: string;
  amount: number;
}

export type PaydayMode = "landed" | "upcoming";

/** One account the top-ups fill, before the next payday's debits go out. */
export interface PaydayTopup {
  key: string;
  label: string;
  balance: number;
  /** What its debits due before the next payday add up to — the least it can hold. */
  minimum: number;
  /** The debits behind the minimum. */
  due: DueDebit[];
  /** The balance to leave it on: the one chosen, or the minimum. */
  target: number;
  chosen: boolean;
  /** target − balance, rounded up; 0 when it already holds enough. */
  move: number;
  /** Already holds the target: nothing to move or tick. */
  covered: boolean;
  done: boolean;
}

export interface PaydayPlan {
  /** The month the salary is for — the one after the page's month. */
  target: string;
  mode: PaydayMode;
  /** The checklist, top-ups aside. */
  steps: PaydayStep[];
  topups: PaydayTopup[];
  /** How the spare figure is worked out, top to bottom. */
  lines: PaydayLine[];
  spare: number;
}

export interface PaydayInputs {
  /** The page's month: its end is when the next month gets planned. */
  month: string;
  /**
   * How far into `month` the balances are: today in the current month, 31
   * for a month that's over, 0 for one that hasn't started yet.
   */
  day: number;
  /** `month`'s transactions. */
  transactions: Transaction[];
  rent: RentData;
  debits: DirectDebit[];
  /** Budgets for `month` and the one after. */
  budgets: { current: BudgetMap; next: BudgetMap };
  /** `month`'s budget − spent, still to come out. */
  remainingThisMonth: number;
  /** Balance per account key: Marcus as `savings`, AMEX negative. */
  balances: Record<string, number>;
  /** Balance chosen per top-up account; missing means its minimum. */
  targets?: Record<string, number>;
  /** Savings-tab plan for a month. */
  planFor: (month: string) => { home: number; savings: number; investments: number };
  /** What the salary should come to, for before it lands. */
  expectedSalary: number;
  flex: {
    /** Paid from Monzo to Flex in `month`. */
    paidThisMonth: number;
    /** `month`'s schedule, every category. */
    scheduledThisMonth: number;
    /** The next month's schedule: every category, and the budget categories only. */
    next: { all: number; budget: number };
  };
  /** Ticks saved for a month the salary is for. */
  ticksFor: (month: string) => Record<string, boolean>;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const budgetTotal = (b: BudgetMap) => MAIN_CATEGORIES.reduce((a, c) => a + (b[c] ?? 0), 0);

/** Where an item's money goes this month: into its pot, or out to the biller. */
const goesToPot = (rent: RentData, month: string, key: string) => {
  const item = rent.items.find((i) => i.key === key);
  const cell = rentCell(rent, month, key);
  return !!item?.saved && (cell.to_pot ?? item.pot_default ?? item.saved);
};

/** A blank row for a month nobody has filled in yet borrows this month's allocation. */
const shareOrFallback = (rent: RentData, month: string, key: string, fallbackMonth: string) =>
  !rentIsPaid(rent, month, key) && !rentCell(rent, month, key).amount
    ? rentCell(rent, fallbackMonth, key).amount ?? 0
    : rentShare(rent, month, key);

/** Next month's Flex: what this month already paid of it, and the part no budget category covers. */
export function flexAhead(f: PaydayInputs["flex"]) {
  const paidAhead = Math.max(0, f.paidThisMonth - f.scheduledThisMonth);
  return { paidEarly: Math.min(paidAhead, f.next.all), outside: Math.max(0, f.next.all - f.next.budget) };
}

export function paydayPlan(inp: PaydayInputs): PaydayPlan {
  const { month, rent } = inp;
  const salary = salaryCredits(inp.transactions);
  const landed = salary.length > 0;
  const mode: PaydayMode = landed ? "landed" : "upcoming";
  const target = addMonths(month, 1);
  const ticks = inp.ticksFor(target);
  const tick = (id: string) => !!ticks[id];
  const steps: PaydayStep[] = [];

  // 1. Salary
  const salaryIn = landed ? sum(salary.map((t) => t.amount)) : inp.expectedSalary;
  steps.push({
    id: "salary",
    kind: "in",
    title: "Salary in",
    detail: landed ? `Landed ${dayMonth(salary[0].created)} in Monzo` : `Expected at the end of ${monthName(month)}, in Monzo`,
    amount: salaryIn,
    done: landed,
    auto: true,
  });

  // 2. Rent, and the pots, read straight off the Rent tab.
  const debitRentKeys = new Set(inp.debits.flatMap((d) => (d.source.kind === "rent" ? [d.source.key] : [])));
  for (const it of rent.items) {
    if (!rentItemStarted(it, target)) continue;
    const amount = shareOrFallback(rent, target, it.key, month);
    if (amount <= 0) continue;
    const paid = rentIsPaid(rent, target, it.key);
    if (it.key === "flat") {
      steps.push({ id: "rent", kind: "out", title: "Pay rent", detail: "Ticks itself once the Rent tab links it", amount, done: paid, auto: true });
    } else if (goesToPot(rent, target, it.key)) {
      steps.push({ id: `pot:${it.key}`, kind: "out", title: `${it.label} pot`, detail: "Tick it in the Rent tab once it's in the pot", amount, done: paid, auto: true });
    } else if (!debitRentKeys.has(it.key)) {
      steps.push({ id: `bill:${it.key}`, kind: "out", title: it.label, detail: "A bill with no direct debit set up", amount, done: paid, auto: true });
    }
  }

  // 3. Top up each account that pays direct debits before the next payday:
  //    to its minimum, or to the balance chosen for it.
  const needs = accountNeeds({
    debits: inp.debits,
    rent,
    budgets: inp.budgets,
    transactions: inp.transactions,
    month,
    today: inp.day,
    salaryLanded: true, // the page plans the next month, so its debits count too
    balances: inp.balances,
  });
  const topups: PaydayTopup[] = [];
  for (const a of needs) {
    if (a.key === "monzo") continue; // Monzo is where the money starts
    const due = a.debits.filter((d) => !d.paid);
    const chosen = inp.targets?.[a.key];
    if (!due.length && chosen == null) continue;
    const target = chosen ?? a.needed;
    const move = Math.max(0, Math.ceil(target - a.balance - 0.005));
    const covered = move === 0;
    topups.push({
      key: a.key,
      label: a.label,
      balance: a.balance,
      minimum: a.needed,
      due,
      target,
      chosen: chosen != null,
      move,
      covered,
      done: covered || tick(`topup:${a.key}`),
    });
  }

  // 4. Clear AMEX from Monzo.
  const amex = inp.balances.amex ?? 0;
  if (amex < -0.5 || tick("amex")) {
    steps.push({
      id: "amex",
      kind: "move",
      title: "Pay off AMEX",
      detail: "From Monzo — it's budget spend already, so it doesn't change what's spare",
      amount: Math.max(0, -amex),
      done: amex >= -0.5 || tick("amex"),
      auto: amex >= -0.5,
    });
  }

  // 5. What the Savings tab plans for the month.
  const plan = inp.planFor(target);
  const planned: [string, string, number][] = [
    ["home", "Home contribution", plan.home],
    ["savings", "Savings", plan.savings],
    ["investments", "Investments", plan.investments],
  ];
  for (const [id, title, amount] of planned) {
    if (amount > 0) steps.push({ id, kind: "out", title, detail: "From the Savings tab", amount, done: tick(id), auto: false });
  }

  // ── What's spare ───────────────────────────────────────────────────────────
  const cash = sum(Object.values(inp.balances));
  const lines: PaydayLine[] = [{ label: "In your accounts (Marcus in, AMEX owed out)", amount: cash }];
  if (mode === "upcoming") lines.push({ label: "Salary to come", amount: salaryIn });

  const owed = leftToPay(rent, month).total;
  if (owed > 0.005) lines.push({ label: `${monthName(month)} bills still to go out`, amount: -owed });
  // Next month's rent, pots and bills not paid yet — the steps above, in money.
  const nextBills = rent.items
    .filter((it) => rentItemStarted(it, target) && !rentIsPaid(rent, target, it.key))
    .reduce((s, it) => s + shareOrFallback(rent, target, it.key, month), 0);
  if (nextBills > 0.005) lines.push({ label: `${monthName(target)} rent, pots & bills to pay`, amount: -nextBills });
  for (const [id, title, amount] of planned)
    if (amount > 0 && !tick(id)) lines.push({ label: `${title} to move`, amount: -amount });

  const left = Math.max(0, inp.remainingThisMonth);
  if (left > 0.005) lines.push({ label: `Rest of ${monthName(month)}'s budget`, amount: -left });
  lines.push({ label: `${monthName(target)} budget`, amount: -budgetTotal(inp.budgets.next) });
  // Flex: the budget counts its categories' share of next month's schedule;
  // anything outside them needs cash on top, and whatever was paid ahead this
  // month needs none.
  const flex = flexAhead(inp.flex);
  if (flex.paidEarly > 0.5) lines.push({ label: `${monthName(target)} Flex already paid early`, amount: flex.paidEarly });
  if (flex.outside > 0.5) lines.push({ label: `${monthName(target)} Flex outside your budget`, amount: -flex.outside });

  return { target, mode, steps, topups, lines, spare: sum(lines.map((l) => l.amount)) };
}
