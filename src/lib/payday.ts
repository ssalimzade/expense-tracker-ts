import type { DirectDebit } from "../api/plan";
import type { BudgetMap } from "../types/budget";
import type { RentData } from "../types/rent";
import type { Transaction } from "../types/transaction";
import { MAIN_CATEGORIES } from "../types/categories";
import { accountNeeds, type DueDebit } from "./directDebits";
import { leftToPay, monthName, salaryCredits, dayMonth } from "./parity";
import { rentCell, rentIsPaid, rentItemStarted, rentShare } from "./rent";
import { addMonths } from "./savingsGoal";
import { ACCOUNT_KEYS, ACCOUNT_LABEL } from "./balances";
import { gbp0 } from "./format";

/**
 * The payday plan for one month page (BUSINESS_RULES.md → Payday): at the end
 * of a month the next one is planned. Salary lands in Monzo before the month
 * ends, then rent goes, home contribution and any savings or investments go
 * out, and the rest is spread across the accounts for the 1st: the bill
 * accounts hold their direct debits, AMEX is cleared, Monzo keeps the month's
 * spending. Whatever is left over is spare, for savings or investments.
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

/** One account on the first day of the planned month. */
export interface PaydayAllocation {
  key: string;
  label: string;
  /** Its balance now. */
  now: number;
  /** The least it should hold on the 1st, and what for ("" when nothing). */
  minimum: number;
  why: string;
  /** Its balance on the 1st: chosen, or the default (see `paydayPlan`). */
  plan: number;
  /** What it would be without a typed figure. */
  auto: number;
  chosen: boolean;
  /** Monzo by default: takes whatever the other accounts don't. */
  remainder: boolean;
  /** plan − now, in whole pounds. */
  change: number;
}

/** A move between your own accounts that gets them from now to the plan. */
export interface PaydayMove {
  id: string;
  key: string;
  title: string;
  amount: number;
  done: boolean;
}

export interface PaydayAllocationPlan {
  /** Last day of the page's month, and first of the planned one ("YYYY-MM-DD"). */
  from: string;
  on: string;
  /** What there is to spread on the 1st, worked out top to bottom. */
  lines: PaydayLine[];
  available: number;
  accounts: PaydayAllocation[];
  /** available − Σ plans: 0 unless Monzo was typed in too. */
  unallocated: number;
  moves: PaydayMove[];
}

export interface PaydayPlan {
  /** The month the salary is for — the one after the page's month. */
  target: string;
  mode: PaydayMode;
  /** Money in and out on payday (moves between your own accounts aside). */
  steps: PaydayStep[];
  /** The 1st of the planned month: every account's balance, and the moves. */
  allocation: PaydayAllocationPlan;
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
    if (it.key === "flat") {
      steps.push({ id: "rent", kind: "out", title: "Pay rent", detail: "Ticks itself once the Rent tab links it", amount, done: paid, auto: true });
    } else if (goesToPot(rent, target, it.key)) {
      steps.push({ id: `pot:${it.key}`, kind: "out", title: `${it.label} pot`, detail: "Tick it in the Rent tab once it's in the pot", amount, done: paid, auto: true });
    } else if (!debitRentKeys.has(it.key)) {
      steps.push({ id: `bill:${it.key}`, kind: "out", title: it.label, detail: "A bill with no direct debit set up", amount, done: paid, auto: true });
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
  // anything outside them needs cash on top. The schedule is the Repayments
  // tab's as it stands: an early paydown already shrank it, so nothing paid
  // this month is credited against it again.
  const outside = Math.max(0, inp.flex.next.all - inp.flex.next.budget);
  if (outside > 0.5) lines.push({ label: `${monthName(target)} Flex outside your budget`, amount: -outside });

  return {
    target,
    mode,
    steps,
    allocation: allocate(inp, { target, salaryToCome: landed ? 0 : salaryIn, steps, outside }),
    lines,
    spare: sum(lines.map((l) => l.amount)),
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
 * rest of this month's budget. Each account then gets a balance:
 *   AMEX     — 0, paid off from Monzo;
 *   Monzo    — whatever the others don't take;
 *   the rest — what they hold now, raised to their minimum;
 * unless one was typed in. Direct debits don't leave by the 1st, so the bill
 * accounts must still hold them: that's their minimum.
 */
function allocate(
  inp: PaydayInputs,
  ctx: { target: string; salaryToCome: number; steps: PaydayStep[]; outside: number },
): PaydayAllocationPlan {
  const { month } = inp;
  const { target } = ctx;
  const ticks = inp.ticksFor(target);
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

  const needs = accountNeeds({
    debits: inp.debits,
    rent: inp.rent,
    budgets: inp.budgets,
    transactions: inp.transactions,
    month,
    today: inp.day,
    salaryLanded: true, // the page plans the next month, so its debits count too
    balances: inp.balances,
  });
  const need = new Map(needs.map((a) => [a.key, a]));

  // Monzo pays the month's spending: the budget, and Flex outside it. A
  // budget category paid by direct debit from another account (EE from
  // Lloyds) is held there instead, so it isn't counted twice.
  const elsewhere = needs
    .filter((a) => a.key !== "monzo")
    .flatMap((a) => a.debits)
    .filter((d) => !d.paid && d.month === target && d.debit.source.kind === "category")
    .reduce((s, d) => s + d.amount, 0);
  const spending = Math.max(0, budgetTotal(inp.budgets.next) - elsewhere);

  const minimumOf = (k: string): { minimum: number; why: string } => {
    // A budget-category debit this month is part of the rest of this month's
    // budget, already taken off what there is to spread; on Monzo, next
    // month's is part of the spending below. Neither is held twice.
    const due = (need.get(k)?.debits ?? []).filter(
      (d) => !d.paid && !(d.debit.source.kind === "category" && (d.month === month || k === "monzo")),
    );
    const held = sum(due.map((d) => d.amount));
    if (k === "monzo") {
      const parts = [`${monthName(target)} budget ${gbp0(spending)}`];
      if (ctx.outside > 0.5) parts.push(`Flex outside it ${gbp0(ctx.outside)}`);
      if (due.length) parts.push(debitsWhy(due));
      return { minimum: spending + ctx.outside + held, why: parts.join(" · ") };
    }
    return due.length ? { minimum: held, why: debitsWhy(due) } : { minimum: 0, why: "" };
  };

  const accounts: PaydayAllocation[] = ACCOUNT_KEYS.map((k) => {
    const { minimum, why } = minimumOf(k);
    const chosen = inp.targets?.[k];
    const fallback = k === "amex" ? 0 : Math.max(now(k), minimum);
    const plan = chosen ?? fallback;
    return { key: k, label: ACCOUNT_LABEL[k], now: now(k), minimum, why, plan, auto: fallback, chosen: chosen != null, remainder: false, change: 0 };
  });
  const monzo = accounts.find((a) => a.key === "monzo")!;
  monzo.auto = available - sum(accounts.filter((a) => a !== monzo).map((a) => a.plan));
  if (!monzo.chosen) {
    monzo.remainder = true;
    monzo.plan = monzo.auto;
  }
  // Whole pounds, rounded the same way either side of zero, so a row's change
  // and its move always agree.
  for (const a of accounts) {
    const c = a.plan - a.now;
    a.change = Math.sign(c) * Math.round(Math.abs(c)) || 0;
  }

  const moves: PaydayMove[] = [];
  for (const a of accounts) {
    if (a.key === "monzo") continue;
    const amount = Math.abs(a.change);
    if (amount < 1) continue;
    const id = a.key === "amex" ? "amex" : `move:${a.key}`;
    const title =
      a.key === "amex"
        ? a.plan === 0 && a.change > 0
          ? "Pay off AMEX from Monzo"
          : a.change > 0
            ? "Pay AMEX from Monzo"
            : "Charge AMEX"
        : a.change > 0
          ? `Monzo → ${a.label}`
          : `${a.label} → Monzo`;
    moves.push({ id, key: a.key, title, amount, done: !!ticks[id] });
  }

  return {
    from: lastDayOf(month),
    on: `${target}-01`,
    lines,
    available,
    accounts,
    unallocated: available - sum(accounts.map((a) => a.plan)),
    moves,
  };
}
