import type { RentData } from "../types/rent";
import type { Transaction } from "../types/transaction";
import { RENT_UTILITY_CATEGORY } from "../types/categories";
import { rentCell, rentContribution, rentIsPaid, rentMatch, rentShare } from "./rent";
import { settlementsIn } from "./pots";
import { addMonths } from "./savingsGoal";
import { gbp, gbp0 } from "./format";

/**
 * Budget ↔ Total Balance parity (BUSINESS_RULES.md).
 *
 *   Total Balance = every account − Left to Pay
 *   Remaining     = Budget − Spent
 *   difference    = Total Balance − Remaining   (positive: more cash than expected)
 *
 * The two should match. When they don't, each known cause below is worked out
 * from the data and subtracted; whatever is left is "unexplained". The causes
 * are *flows* this month plus one opening figure (`carryIn`), because a
 * difference is only ever the sum of what moved cash without moving the budget.
 */

/** Below this, a difference is rounding, not money. */
export const PARITY_TOLERANCE = 1;

/** How the salary credit reads in the Monzo feed. */
export const SALARY_PAYER = "BLOOM LP WAGES";

/**
 * Salary lands between the 27th and the 30th for the *coming* month. A credit
 * dated on or after this day is next month's pay; anything earlier is left for
 * the unexplained remainder rather than guessed at.
 */
const SALARY_FROM_DAY = 15;

const prevMonth = (m: string) => addMonths(m, -1);
const monthOf = (iso: string) => iso.slice(0, 7);
const dayOf = (iso: string) => Number(iso.slice(8, 10));

// ── Left to Pay ──────────────────────────────────────────────────────────────

export interface LeftToPay {
  current: number;
  previous: number;
  total: number;
}

/**
 * Rent & bills still outstanding for `month` plus anything still owed from the
 * month before — your share only, mirroring the rent table's "… left". Shown as
 * a negative on the card because it reduces the money you actually have.
 */
export function leftToPay(data: RentData | undefined, month: string): LeftToPay {
  if (!data) return { current: 0, previous: 0, total: 0 };
  const items = data.items ?? [];
  const outstandingFor = (m: string) => {
    let sum = 0;
    for (const it of items) {
      if (rentIsPaid(data, m, it.key)) continue; // ticked OR matched
      sum += rentShare(data, m, it.key);
    }
    return sum;
  };
  const current = outstandingFor(month);
  const previous = outstandingFor(prevMonth(month));
  return { current, previous, total: current + previous };
}

// ── Diff in bills (the reported card) ────────────────────────────────────────

export interface DiffPart {
  label: string;
  allocated: number;
  paid: number;
  diff: number;
}

/**
 * The Diff-in-bills card: for every bill actually PAID in `month`, allocated −
 * paid. Bills reconcile to rows that can sit in another month (energy is billed
 * in arrears), so this groups by payment date, not by row. Pot settlements are
 * the same shape: what the pot put towards a bill is what was allocated.
 *
 * `total` is rounded for the card; `raw` is what arithmetic should use.
 */
export function diffInBills(data: RentData | undefined, month: string) {
  const parts: DiffPart[] = [];
  if (!data) return { total: 0, raw: 0, parts };
  const labelOf = labels(data);
  let raw = 0;
  const add = (key: string, allocated: number, paid: number, label?: string) => {
    const diff = allocated - paid;
    raw += diff;
    // Only surface bills that actually differ; exact matches add nothing.
    if (Math.abs(diff) >= 0.005) parts.push({ label: label ?? labelOf[key] ?? key, allocated, paid, diff });
  };

  for (const [rowMonth, matches] of Object.entries(data.reconciled ?? {})) {
    for (const [key, m] of Object.entries(matches)) {
      if (!m?.date || monthOf(m.date) !== month) continue; // paid this month
      add(key, data.months?.[rowMonth]?.[key]?.amount ?? 0, m.amount);
    }
  }

  // Bills ticked by hand never reach `reconciled`, so read them off the rows.
  // There's no payment date, so they count against the row's own month. A null
  // paid_amount means "paid what was allocated", which nets to zero.
  for (const [key, item] of Object.entries(data.months?.[month] ?? {})) {
    if (!item?.paid || data.reconciled?.[month]?.[key]) continue;
    const allocated = item.amount ?? 0;
    add(key, allocated, item.paid_amount ?? allocated);
  }

  for (const s of settlementsIn(data, month)) {
    add(s.key, s.bill + s.diff, s.bill, `${s.label} (pot)`);
  }

  parts.sort((a, b) => a.label.localeCompare(b.label));
  return { total: Math.round(raw), raw, parts };
}

function labels(data: RentData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const it of data.items ?? []) out[it.key] = it.label;
  return out;
}

// ── Causes ───────────────────────────────────────────────────────────────────

export interface ParityLine {
  label: string;
  amount: number;
}

export interface ParityCause {
  id: "bills" | "ahead" | "older" | "salary" | "flex" | "carry_in";
  label: string;
  /** One plain sentence on why this moves cash without moving the budget. */
  why: string;
  amount: number;
  lines: ParityLine[];
}

/** Your share of what a row was allocated at — the figure Left to Pay held. */
const allocatedShare = (data: RentData, month: string, key: string) =>
  (rentCell(data, month, key).amount ?? 0) - rentContribution(data, month, key);

/**
 * Bill payments made in `month`, sorted by where their row sits relative to the
 * Left-to-Pay window (this month + last month):
 *
 *   inside  — Left to Pay drops by the allocation, cash by the payment, so the
 *             gap is allocated − paid (the Diff in bills that matters here);
 *   ahead   — a later month's bill (rent, paid on payday for next month): cash
 *             goes, nothing in the window drops, so it's −paid;
 *   older   — a bill from before the window: likewise −paid.
 *
 * Pot settlements are left out on purpose. Pot money doesn't sit in these
 * accounts, so paying a bill from a pot moves none of their cash.
 */
export function billFlows(data: RentData, month: string) {
  const labelOf = labels(data);
  const prev = prevMonth(month);
  const inside: ParityLine[] = [];
  const ahead: ParityLine[] = [];
  const older: ParityLine[] = [];
  const name = (rowMonth: string, key: string) =>
    rowMonth === month ? labelOf[key] ?? key : `${labelOf[key] ?? key} (${rowMonth})`;

  for (const [rowMonth, matches] of Object.entries(data.reconciled ?? {})) {
    for (const [key, m] of Object.entries(matches)) {
      if (!m?.date || monthOf(m.date) !== month) continue;
      if (!rentMatch(data, rowMonth, key)) continue; // unlinked
      if (rowMonth > month) ahead.push({ label: name(rowMonth, key), amount: -m.amount });
      else if (rowMonth < prev) older.push({ label: name(rowMonth, key), amount: -m.amount });
      else {
        const diff = allocatedShare(data, rowMonth, key) - (m.amount - rentContribution(data, rowMonth, key));
        if (Math.abs(diff) >= 0.005) inside.push({ label: name(rowMonth, key), amount: diff });
      }
    }
  }
  // Ticked by hand this month, with a paid figure that differs from the plan.
  for (const [key, item] of Object.entries(data.months?.[month] ?? {})) {
    if (!item?.paid || data.reconciled?.[month]?.[key]) continue;
    const allocated = item.amount ?? 0;
    const diff = allocated - (item.paid_amount ?? allocated);
    if (Math.abs(diff) >= 0.005) inside.push({ label: name(month, key), amount: diff });
  }
  return { inside, ahead, older };
}

const isSalary = (t: Transaction) =>
  t.amount > 0 && t.description.toUpperCase().includes(SALARY_PAYER);

/** Next month's pay: salary credits dated late in the month they landed. */
export const salaryCredits = (txs: Transaction[]) =>
  txs.filter((t) => isSalary(t) && dayOf(t.created) >= SALARY_FROM_DAY);

/** Monzo's own Flex repayments — cash leaving for spend counted on schedule. */
const isFlexRepayment = (t: Transaction) =>
  t.source === "monzo" && t.amount < 0 && t.description.trim().toLowerCase() === "flex";

const sum = (xs: { amount: number }[]) => xs.reduce((s, x) => s + x.amount, 0);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-11-29T…" → "29 Nov". */
export const dayMonth = (iso: string) => `${dayOf(iso)} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;

// ── Transactions worth a look ────────────────────────────────────────────────

export interface ReviewRow {
  created: string;
  source: string;
  description: string;
  amount: number;
  why: "uncategorised" | "unlinked_bill";
}

/**
 * Rows that moved cash this month without touching the budget or the Rent tab:
 * uncategorised rows and bill payments the Rent tab hasn't linked. They are the
 * likeliest home for an unexplained difference. Not counted as causes — a
 * transfer to savings and a forgotten purchase look the same here — just
 * listed so the gap can be traced.
 *
 * A transfer between two of your own accounts shows up twice, once each way, and
 * leaves the total untouched, so pairs (same amount, opposite sign, different
 * account, within three days) are dropped.
 */
export function reviewRows(data: RentData | undefined, txs: Transaction[]) {
  // Only the credits the salary cause counts; an early one stays visible here.
  const salary = new Set(salaryCredits(txs));
  const matched = new Set<string>();
  for (const matches of Object.values(data?.reconciled ?? {}))
    for (const m of Object.values(matches)) if (m?.flag_id) matched.add(m.flag_id);

  const rows = txs.filter(
    (t) =>
      Math.abs(t.amount) >= 0.005 &&
      !salary.has(t) &&
      !isFlexRepayment(t) &&
      !matched.has(t.flag_id) &&
      (t.category === "Uncategorized" || t.category === RENT_UTILITY_CATEGORY),
  );

  const DAY = 86_400_000;
  const used = new Set<number>();
  let pairs = 0;
  for (let i = 0; i < rows.length; i++) {
    if (used.has(i) || rows[i].amount <= 0) continue;
    const a = rows[i];
    const j = rows.findIndex(
      (b, k) =>
        !used.has(k) &&
        k !== i &&
        b.source !== a.source &&
        Math.abs(b.amount + a.amount) < 0.005 &&
        Math.abs(Date.parse(b.created) - Date.parse(a.created)) <= 3 * DAY,
    );
    if (j >= 0) {
      used.add(i).add(j);
      pairs++;
    }
  }

  const left: ReviewRow[] = rows
    .filter((_, i) => !used.has(i))
    .map((t): ReviewRow => ({
      created: t.created,
      source: t.source,
      description: t.description,
      amount: t.amount,
      why: t.category === RENT_UTILITY_CATEGORY ? "unlinked_bill" : "uncategorised",
    }))
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  return { rows: left, net: sum(left), transferPairs: pairs };
}

// ── The check ────────────────────────────────────────────────────────────────

export interface ParityInputs {
  month: string;
  rent: RentData;
  /** Every account card added up, Marcus included. */
  accountsTotal: number;
  budget: number;
  spent: number;
  transactions: Transaction[];
  /** Synthetic Flex rows counted as spend this month (Σ |amount|). */
  flexSpend: number;
  /** Last month, for the opening figure. Omitted while it's still loading. */
  prev?: { remaining: number; transactions: Transaction[] };
  /** The opening figure has been moved out to savings/investments. */
  carryInMoved: boolean;
}

export type ParityLevel = "ok" | "green" | "orange";

export interface ParityResult {
  leftToPay: LeftToPay;
  totalBalance: number;
  remaining: number;
  difference: number;
  causes: ParityCause[];
  explained: number;
  unexplained: number;
  level: ParityLevel;
  review: ReturnType<typeof reviewRows>;
  /** The opening figure, even once moved — the panel offers to undo the tick. */
  carryIn?: ParityCause;
}

/**
 * The opening figure: what the month starts with beyond its budget and bills.
 *
 * Last month's leftover stays in the accounts until it's moved, and the salary
 * that landed late last month funds this month's rent, bills and budget with
 * the rest planned for savings or investments. Until that rest is moved out it
 * sits in the accounts too:
 *
 *   leftover(M−1) + salary(landed in M−1) − bills(M) − budget(M)
 *
 * Bills are what Left to Pay held when the month opened: a bill already paid
 * last month (rent, on payday) at what it cost, the rest at their allocation —
 * any later gap is a flow the `bills` cause picks up.
 */
export function carryIn(inp: ParityInputs): ParityCause | undefined {
  if (!inp.prev) return undefined;
  const { rent, month } = inp;
  const start = `${month}-01`;
  let bills = 0;
  for (const it of rent.items ?? []) {
    const m = rentMatch(rent, month, it.key);
    bills += m?.date && m.date < start
      ? m.amount - rentContribution(rent, month, it.key)
      : allocatedShare(rent, month, it.key);
  }
  const salary = sum(salaryCredits(inp.prev.transactions));
  const lines: ParityLine[] = [
    { label: "Last month's leftover", amount: inp.prev.remaining },
    { label: "Salary landed last month", amount: salary },
    { label: "This month's bills", amount: -bills },
    { label: "This month's budget", amount: -inp.budget },
  ];
  return {
    id: "carry_in",
    label: "Brought into the month",
    why: "Last month's leftover and the salary not budgeted for this month stay in your accounts until they're moved to savings or investments.",
    amount: sum(lines),
    lines,
  };
}

export function parity(inp: ParityInputs): ParityResult {
  const { rent, month } = inp;
  const ltp = leftToPay(rent, month);
  const totalBalance = inp.accountsTotal - ltp.total;
  const remaining = inp.budget - inp.spent;
  const difference = totalBalance - remaining;

  const causes: ParityCause[] = [];
  const push = (c: Omit<ParityCause, "amount"> & { amount?: number }) => {
    const amount = c.amount ?? sum(c.lines);
    if (Math.abs(amount) >= 0.005) causes.push({ ...c, amount });
  };

  const flows = billFlows(rent, month);
  push({
    id: "bills",
    label: "Diff in bills",
    why: "A bill came in above or below what you allocated. Left to Pay drops by the allocation, the account by what was really paid.",
    lines: flows.inside,
  });
  push({
    id: "ahead",
    label: "Bills paid ahead",
    why: "Next month's bills (rent, on payday) have left the accounts but aren't in Left to Pay yet.",
    lines: flows.ahead,
  });
  push({
    id: "older",
    label: "Bills for earlier months",
    why: "A bill from before last month was paid now. It's no longer in Left to Pay, so only the cash moved.",
    lines: flows.older,
  });

  const salary = salaryCredits(inp.transactions);
  push({
    id: "salary",
    label: "Next month's salary",
    why: "Your pay lands before the month ends. It's next month's money, so this month's budget doesn't include it.",
    lines: salary.map((t) => ({ label: `${t.description} · ${dayMonth(t.created)}`, amount: t.amount })),
  });

  const flexPaid = -sum(inp.transactions.filter(isFlexRepayment));
  push({
    id: "flex",
    label: "Flex repayments",
    why: "Flex counts as spend on its repayment schedule. Repaying a different amount than this month's schedule moves cash the budget doesn't see.",
    lines: [
      { label: "Repaid to Monzo Flex", amount: -flexPaid },
      { label: "Counted as spend this month", amount: inp.flexSpend },
    ],
  });

  const opening = carryIn(inp);
  if (opening && !inp.carryInMoved && Math.abs(opening.amount) >= 0.005) causes.push(opening);

  const explained = sum(causes);
  const unexplained = difference - explained;
  const level: ParityLevel =
    Math.abs(unexplained) >= PARITY_TOLERANCE ? "orange" : causes.length ? "green" : "ok";

  return {
    leftToPay: ltp,
    totalBalance,
    remaining,
    difference,
    causes,
    explained,
    unexplained,
    level,
    review: reviewRows(rent, inp.transactions),
    carryIn: opening,
  };
}

/** "+£6.51" / "−£4,128.00" — signed, for cause lines. */
export const signed = (n: number) => `${n < 0 ? "−" : "+"}${gbp(Math.abs(n))}`;

/** "+£7" — signed, whole pounds (rounded, not truncated). */
export const signed0 = (n: number) => `${n < 0 ? "−" : "+"}${gbp0(Math.abs(n))}`;
