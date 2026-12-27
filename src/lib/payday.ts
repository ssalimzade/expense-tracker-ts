import type { DirectDebit } from "../api/plan";
import type { BudgetMap } from "../types/budget";
import type { RentData } from "../types/rent";
import type { Transaction } from "../types/transaction";
import { MAIN_CATEGORIES } from "../types/categories";
import { accountNeeds, type DueDebit } from "./directDebits";
import { monthName, salaryCredits, dayMonth } from "./parity";
import { rentCell, rentIsPaid, rentItemStarted, rentMatch, rentShare } from "./rent";
import { addMonths } from "./savingsGoal";
import { ACCOUNT_KEYS, ACCOUNT_LABEL } from "./balances";
import { gbp0 } from "./format";

/**
 * The month whose Payday page is live on `today` ("YYYY-MM-DD"). Until the
 * 10th it is still last month's: its salary landed late last month and its
 * plan is still playing out.
 */
export const livePaydayMonth = (today: string): string =>
  Number(today.slice(8, 10)) <= 10 ? addMonths(today.slice(0, 7), -1) : today.slice(0, 7);

/** The month being planned on `today`: the one the live payday funds. */
export const planningMonth = (today: string): string => addMonths(livePaydayMonth(today), 1);

/**
 * The payday plan for one month page (BUSINESS_RULES.md → Payday): at the end
 * of a month the next one is planned. Salary lands in Monzo before the month
 * ends, then rent goes, home contribution and any savings or investments go
 * out, and the rest is spread across the accounts for the 1st: the bill
 * accounts hold their direct debits, Monzo keeps the month's spending.
 */

export type StepKind = "in" | "out" | "move";

export interface PaydayStep {
  id: string;
  kind: StepKind;
  title: string;
  detail?: string;
  amount: number;
  done: boolean;
  /** Done by itself (salary seen, matched to a bank payment) — no tick. */
  auto: boolean;
  /** A Rent-tab item: ticking it here ticks it there, for the salary's month. */
  rentKey?: string;
}

export interface PaydayLine {
  label: string;
  amount: number;
}

export type PaydayMode = "landed" | "upcoming";

/** One account on the first day of the planned month. */
export interface PaydayAllocation {
  key: string;
  label: string;
  /** Its balance now. */
  now: number;
  /** The least it should hold on the 1st, and what for ("" when nothing). */
  minimum: number;
  why: string;
  /** Its balance on the 1st, as typed in; 0 until then. */
  plan: number;
}

export interface PaydayAllocationPlan {
  /** Last day of the page's month, and first of the planned one ("YYYY-MM-DD"). */
  from: string;
  on: string;
  /** What there is to spread on the 1st, worked out top to bottom. */
  lines: PaydayLine[];
  available: number;
  accounts: PaydayAllocation[];
  /** available − Σ plans: what's not given to any account yet. */
  unallocated: number;
  /**
   * What the accounts should hold on the 1st: budget − its Flex + bills by
   * direct debit, + on the live page the payday steps not ticked yet (their
   * money is still in the accounts until each is ticked).
   */
  needed: { budget: number; flex: number; bills: number; billsWhy: string; toGo: number; toGoWhy: string; total: number };
}

export interface PaydayPlan {
  /** The month the salary is for — the one after the page's month. */
  target: string;
  mode: PaydayMode;
  /** Money in and out on payday (moves between your own accounts aside). */
  steps: PaydayStep[];
  /** The 1st of the planned month: every account's balance, and the moves. */
  allocation: PaydayAllocationPlan;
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
  /** Balance chosen per account for the 1st; missing means the default. */
  targets?: Record<string, number>;
  /** Savings-tab plan for a month. */
  planFor: (month: string) => { home: number; savings: number; investments: number };
  /** What the salary should come to, for before it lands. */
  expectedSalary: number;
  flex: {
    /** The next month's schedule (Repayments tab): every category, and the budget categories only. */
    next: { all: number; budget: number };
  };
  /** Ticks saved for a month the salary is for. */
  ticksFor: (month: string) => Record<string, boolean>;
  /**
   * The page being worked through now (`livePaydayMonth`): only there do the
   * ticks say what has left the accounts. A page that's over was rarely ticked
   * step by step, and on one still to come nothing has happened yet.
   */
  countUnticked?: boolean;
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
    // Ticked here or in the Rent tab, it's the same tick; one matched to a
    // bank payment ticks itself.
    const matched = !!rentMatch(rent, target, it.key);
    const shared = { kind: "out" as const, amount, done: paid, auto: matched, rentKey: it.key };
    if (it.key === "flat") {
      steps.push({ id: "rent", title: "Pay rent", detail: matched ? "Linked to the bank payment" : "Same tick as the Rent tab", ...shared });
    } else if (goesToPot(rent, target, it.key)) {
      steps.push({ id: `pot:${it.key}`, title: `${it.label} pot`, detail: "Same tick as the Rent tab", ...shared });
    } else if (!debitRentKeys.has(it.key)) {
      steps.push({ id: `bill:${it.key}`, title: it.label, detail: "No direct debit · same tick as the Rent tab", ...shared });
    }
  }

  // 3. What the Savings tab plans for the month.
  const plan = inp.planFor(target);
  const planned: [string, string, number][] = [
    ["home", "Home contribution", plan.home],
    ["savings", "Savings", plan.savings],
    ["investments", "Investments", plan.investments],
  ];
  for (const [id, title, amount] of planned) {
    if (amount > 0) steps.push({ id, kind: "out", title, detail: "From the Savings tab", amount, done: tick(id), auto: false });
  }

  // 4. Next month's Flex, out of Monzo on the 1st — tick it once it's gone.
  if (inp.flex.next.all > 0.5)
    steps.push({
      id: "flex",
      kind: "out",
      title: "Flex from Monzo",
      detail: "From the Repayments tab",
      amount: inp.flex.next.all,
      done: tick("flex"),
      auto: false,
    });

  return {
    target,
    mode,
    steps,
    allocation: allocate(inp, { target, salaryToCome: landed ? 0 : salaryIn, steps }),
  };
}

const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (m: string) => SHORT[Number(m.slice(5, 7)) - 1];
const lastDayOf = (m: string) => {
  const [y, mm] = m.split("-").map(Number);
  return `${m}-${String(new Date(y, mm, 0).getDate()).padStart(2, "0")}`;
};

/** "Dec: Wifi £32 · Energy £55; Jan: Wifi £32" — or "Wifi £32 · Energy £55 (Dec)" for one month. */
function debitsWhy(due: DueDebit[]) {
  const months = [...new Set(due.map((d) => d.month))];
  const list = (m: string) =>
    due
      .filter((d) => d.month === m)
      .map((d) => `${d.debit.label} ${gbp0(d.amount)}`)
      .join(" · ");
  if (months.length === 1) return `${list(months[0])} (${short(months[0])})`;
  return months.map((m) => `${short(m)}: ${list(m)}`).join("; ");
}

/**
 * The 1st of the planned month. What there is to spread = every account now,
 * plus the salary if it isn't in, less what leaves your accounts on payday
 * (rent, pots, bills with no direct debit, the Savings-tab transfers) and the
 * rest of this month's budget. Each account's balance for the 1st is typed in
 * (£0 until then); its minimum says what it must hold and why: the bill
 * accounts their direct debits (they don't leave by the 1st), Monzo the month's
 * spending.
 */
function allocate(
  inp: PaydayInputs,
  ctx: { target: string; salaryToCome: number; steps: PaydayStep[] },
): PaydayAllocationPlan {
  const { month } = inp;
  const { target } = ctx;
  const now = (k: string) => inp.balances[k] ?? 0;

  const lines: PaydayLine[] = [{ label: `In your accounts (AMEX owed counted out)`, amount: sum(ACCOUNT_KEYS.map(now)) }];
  if (ctx.salaryToCome > 0.5) lines.push({ label: `${monthName(target)} salary to come`, amount: ctx.salaryToCome });
  for (const s of ctx.steps) if (s.kind === "out" && !s.done) lines.push({ label: s.title, amount: -s.amount });
  // This month's bills and pots with no direct debit, still unpaid: no
  // account's minimum holds them, so they come off here. (Rent itself is paid
  // a month ahead, on payday.)
  const debitKeys = new Set(inp.debits.flatMap((d) => (d.source.kind === "rent" ? [d.source.key] : [])));
  const owedNow = inp.rent.items
    .filter((it) => it.key !== "flat" && !debitKeys.has(it.key) && rentItemStarted(it, month) && !rentIsPaid(inp.rent, month, it.key))
    .reduce((s, it) => s + rentShare(inp.rent, month, it.key), 0);
  if (owedNow > 0.5) lines.push({ label: `${monthName(month)} bills & pots still to pay`, amount: -owedNow });
  const left = Math.max(0, inp.remainingThisMonth);
  if (left > 0.005) lines.push({ label: `Rest of ${monthName(month)}'s budget`, amount: -left });
  const available = sum(lines.map((l) => l.amount));

  const all = accountNeeds({
    debits: inp.debits,
    rent: inp.rent,
    budgets: inp.budgets,
    transactions: inp.transactions,
    month,
    today: inp.day,
    salaryLanded: true, // the page plans the next month, so its debits count too
    balances: inp.balances,
  });
  // A page for a month still to come (day 0) is about that month's end: its
  // own debits will have gone by then, so only the planned month's count.
  const needs = inp.day === 0 ? all.map((a) => ({ ...a, debits: a.debits.filter((d) => d.month !== month) })) : all;
  const need = new Map(needs.map((a) => [a.key, a]));

  // An account's minimum is its direct debits still to go. A budget-category
  // debit this month is part of the rest of this month's budget, already
  // taken off what there is to spread; on Monzo, next month's is part of the
  // spending money. Neither is held twice.
  const minimumOf = (k: string): { minimum: number; why: string } => {
    const due = (need.get(k)?.debits ?? []).filter(
      (d) => !d.paid && !(d.debit.source.kind === "category" && (d.month === month || k === "monzo")),
    );
    return due.length ? { minimum: sum(due.map((d) => d.amount)), why: debitsWhy(due) } : { minimum: 0, why: "" };
  };

  // What the accounts should hold on the 1st, all told: next month's budget,
  // less the Flex in it (gone on the 1st), plus the bills paid by direct
  // debit (not in the budget; they leave later in the month).
  const flexInBudget = ctx.steps.some((s) => s.id === "flex") ? inp.flex.next.budget : 0;
  const billDebits = needs
    .flatMap((a) => a.debits)
    .filter((d) => !d.paid && d.debit.source.kind !== "category");
  const budget = budgetTotal(inp.budgets.next);
  const bills = sum(billDebits.map((d) => d.amount));
  // Payday steps not ticked yet, on the live page: their money hasn't left, so
  // until each is ticked the accounts still hold it on top. Rent or a pot paid
  // by direct debit is already in `bills`, so it isn't counted again.
  const rentByDebit = new Set(billDebits.flatMap((d) => (d.debit.source.kind === "rent" ? [d.debit.source.key] : [])));
  const unticked = inp.countUnticked
    ? ctx.steps.filter((s) => s.kind === "out" && !s.done && !(s.rentKey && rentByDebit.has(s.rentKey)))
    : [];
  const toGo = sum(unticked.map((s) => s.amount));
  const needed = {
    budget,
    flex: flexInBudget,
    bills,
    billsWhy: billDebits.length ? debitsWhy(billDebits) : "",
    toGo,
    toGoWhy: unticked.map((s) => `${s.title} ${gbp0(s.amount)}`).join(" · "),
    total: budget - flexInBudget + bills + toGo,
  };

  // Every account starts at £0 on the 1st: the plan is what you type in.
  const accounts: PaydayAllocation[] = ACCOUNT_KEYS.map((k) => ({
    key: k,
    label: ACCOUNT_LABEL[k],
    now: now(k),
    ...minimumOf(k),
    plan: inp.targets?.[k] ?? 0,
  }));

  return {
    from: lastDayOf(month),
    on: `${target}-01`,
    lines,
    available,
    accounts,
    unallocated: available - sum(accounts.map((a) => a.plan)),
    needed,
  };
}
