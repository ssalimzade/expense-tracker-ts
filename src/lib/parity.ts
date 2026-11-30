import type { ParityLabel } from "../api/plan";
import type { RentData } from "../types/rent";
import type { Transaction } from "../types/transaction";
import { RENT_UTILITY_CATEGORY } from "../types/categories";
import { rentCell, rentContribution, rentIsPaid, rentMatch, rentShare } from "./rent";
import { settlementsIn } from "./pots";
import { addMonths } from "./savingsGoal";
import { gbp, gbp0, formatMonthLabel } from "./format";

/**
 * Budget ↔ Total Balance parity (BUSINESS_RULES.md).
 *
 *   Total Balance = every account − Left to Pay
 *   Remaining     = Budget − Spent
 *   difference    = Total Balance − Remaining   (positive: more cash than expected)
 *
 * The two should match. When they don't, the gap is broken into groups, each
 * something you can check elsewhere — a balance on a day, a payment in the bank
 * app, a line in the Repayments tab — and transactions still to sort. Whatever
 * the groups don't cover is "unexplained".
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
 * in arrears; history before Dec 2026 keeps that), so this groups by payment
 * date, not by row. Pot settlements are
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

// ── Groups ───────────────────────────────────────────────────────────────────

/** How a transaction was sorted on the check — one definition, in `api/plan`. */
export type { ParityLabel };

export interface ParityRow {
  label: string;
  /** "29 Nov · Monzo" and the like. */
  sub?: string;
  amount: number;
  /** Set on a transaction row, so the panel can act on it. */
  flagId?: string;
}

export type ParityGroupId = "opening" | "payday" | "flex" | "bills" | "older" | "extra" | "saved";

export interface ParityGroup {
  id: ParityGroupId;
  title: string;
  /** One plain sentence: what this is and where to check it. */
  note: string;
  amount: number;
  rows: ParityRow[];
}

/** Your share of what a row was allocated at — the figure Left to Pay held. */
const allocatedShare = (data: RentData, month: string, key: string) =>
  (rentCell(data, month, key).amount ?? 0) - rentContribution(data, month, key);

/**
 * Bill payments made in `month`, sorted by where their row sits relative to the
 * Left-to-Pay window (this month + last month):
 *
 *   inside  — Left to Pay drops by the allocation, cash by the payment, so the
 *             gap is allocated − paid;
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
  const inside: ParityRow[] = [];
  const ahead: ParityRow[] = [];
  const older: ParityRow[] = [];
  const name = (rowMonth: string, key: string) =>
    rowMonth === month ? labelOf[key] ?? key : `${labelOf[key] ?? key} (${shortMonth(rowMonth)})`;

  for (const [rowMonth, matches] of Object.entries(data.reconciled ?? {})) {
    for (const [key, m] of Object.entries(matches)) {
      if (!m?.date || monthOf(m.date) !== month) continue;
      if (!rentMatch(data, rowMonth, key)) continue; // unlinked
      const sub = dayMonth(m.date);
      if (rowMonth > month) ahead.push({ label: name(rowMonth, key), sub, amount: -m.amount });
      else if (rowMonth < prev) older.push({ label: name(rowMonth, key), sub, amount: -m.amount });
      else {
        const allocated = allocatedShare(data, rowMonth, key);
        const diff = allocated - (m.amount - rentContribution(data, rowMonth, key));
        if (Math.abs(diff) >= 0.005)
          inside.push({ label: name(rowMonth, key), sub: `${gbp(allocated)} set aside · ${gbp(m.amount)} paid`, amount: diff });
      }
    }
  }
  // Ticked by hand this month, with a paid figure that differs from the plan.
  for (const [key, item] of Object.entries(data.months?.[month] ?? {})) {
    if (!item?.paid || data.reconciled?.[month]?.[key]) continue;
    const allocated = item.amount ?? 0;
    const paid = item.paid_amount ?? allocated;
    if (Math.abs(allocated - paid) >= 0.005)
      inside.push({ label: name(month, key), sub: `${gbp(allocated)} set aside · ${gbp(paid)} paid`, amount: allocated - paid });
  }
  return { inside, ahead, older };
}

const isSalary = (t: Transaction) =>
  t.amount > 0 && t.description.toUpperCase().includes(SALARY_PAYER);

/** Next month's pay: salary credits dated late in the month they landed. */
export const salaryCredits = (txs: Transaction[]) =>
  txs.filter((t) => isSalary(t) && dayOf(t.created) >= SALARY_FROM_DAY);

/** Payments from Monzo to Monzo Flex — scheduled or paid ahead. */
export const isFlexPayment = (t: Transaction) =>
  t.source === "monzo" && t.amount < 0 && t.description.trim().toLowerCase() === "flex";

const sum = (xs: { amount: number }[]) => xs.reduce((s, x) => s + x.amount, 0);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-11-29T…" → "29 Nov". */
export const dayMonth = (iso: string) => `${dayOf(iso)} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
/** "2026-11" → "November". */
export const monthName = (m: string) => formatMonthLabel(m).split(" ")[0];
const shortMonth = (m: string) => MONTHS[Number(m.slice(5, 7)) - 1];

export const SOURCE_LABEL: Record<string, string> = {
  monzo: "Monzo",
  chase: "Chase",
  santander: "Santander",
  lloyds: "Lloyds",
  nationwide: "Nationwide",
  amex: "AMEX",
  flex: "Flex",
};
const txSub = (t: Transaction) => `${dayMonth(t.created)} · ${SOURCE_LABEL[t.source] ?? t.source}`;

// ── Transactions to sort ─────────────────────────────────────────────────────

export interface SortRow {
  flagId: string;
  created: string;
  source: string;
  description: string;
  amount: number;
  why: "uncategorised" | "unlinked_bill";
}

/**
 * Rows that moved cash this month without touching the budget or the Rent tab:
 * uncategorised rows and bill payments the Rent tab hasn't linked. Salary and
 * Flex payments have groups of their own, so they're left out.
 *
 * A move between two of your own accounts — or into a Monzo pot and back —
 * shows up twice, once each way, and changes nothing, so pairs (same amount,
 * opposite sign, within three days) are dropped.
 */
export function sortCandidates(data: RentData | undefined, txs: Transaction[]) {
  // Only the credits the payday group counts; an early one stays here to sort.
  const salary = new Set(salaryCredits(txs));
  const matched = new Set<string>();
  for (const matches of Object.values(data?.reconciled ?? {}))
    for (const m of Object.values(matches)) if (m?.flag_id) matched.add(m.flag_id);

  const rows = txs.filter(
    (t) =>
      Math.abs(t.amount) >= 0.005 &&
      !salary.has(t) &&
      !isFlexPayment(t) &&
      !matched.has(t.flag_id) &&
      (t.category === "Uncategorized" || t.category === RENT_UTILITY_CATEGORY),
  );

  const DAY = 86_400_000;
  const used = new Set<number>();
  let pairs = 0;
  for (let i = 0; i < rows.length; i++) {
    if (used.has(i) || rows[i].amount <= 0) continue;
    const a = rows[i];
    let best = -1;
    for (let k = 0; k < rows.length; k++) {
      const b = rows[k];
      if (used.has(k) || k === i || Math.abs(b.amount + a.amount) >= 0.005) continue;
      const gap = Math.abs(Date.parse(b.created) - Date.parse(a.created));
      if (gap > 3 * DAY) continue;
      // The closest in time wins, so two same-sized moves days apart pair up right.
      if (best < 0 || gap < Math.abs(Date.parse(rows[best].created) - Date.parse(a.created))) best = k;
    }
    if (best >= 0) {
      used.add(i).add(best);
      pairs++;
    }
  }

  const left: SortRow[] = rows
    .filter((_, i) => !used.has(i))
    .map((t): SortRow => ({
      flagId: t.flag_id,
      created: t.created,
      source: t.source,
      description: t.description,
      amount: t.amount,
      why: t.category === RENT_UTILITY_CATEGORY ? "unlinked_bill" : "uncategorised",
    }))
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  return { rows: left, transferPairs: pairs };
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
  flex: {
    /** Synthetic Flex rows counted as spend this month (Σ |amount|). */
    counted: number;
    /** The Repayments-tab schedule for the month, every category (Σ |amount|). */
    scheduled: number;
  };
  /**
   * The accounts at the end of last month, from the daily balance history
   * (Marcus included). Absent before the history began — the opening figure is
   * then estimated from last month's figures instead.
   */
  opening?: { accounts: number; day: string };
  /** Last month, for the estimated opening figure. Omitted while loading. */
  prev?: { remaining: number; transactions: Transaction[] };
  labels: Record<string, ParityLabel>;
}

export type ParityLevel = "ok" | "green" | "orange";

export interface ParityResult {
  leftToPay: LeftToPay;
  totalBalance: number;
  remaining: number;
  /** Total Balance − Remaining: positive means the accounts hold more. */
  difference: number;
  /** Known causes, biggest first. */
  groups: ParityGroup[];
  explained: number;
  unexplained: number;
  level: ParityLevel;
  /** Transactions still to sort, biggest first. */
  toSort: SortRow[];
  /** Rows sorted as moves between your own accounts — out of every sum. */
  own: SortRow[];
  transferPairs: number;
  /** Unexplained money no transaction here accounts for (a stale balance, Marcus). */
  untraced: number;
  /** True when the opening figure is estimated rather than read from history. */
  openingEstimated: boolean;
}

/**
 * Rent & bills Left to Pay held when the month began: everything in the window
 * not yet paid by then, at its allocation. Rent paid on payday before the 1st
 * is already gone; a bill paid in the month was still owed.
 */
function billsOwedAtStart(rent: RentData, month: string) {
  const start = `${month}-01`;
  let owed = 0;
  for (const m of [prevMonth(month), month]) {
    for (const it of rent.items ?? []) {
      const match = rentMatch(rent, m, it.key);
      const cell = rentCell(rent, m, it.key);
      const paidBefore = match?.date ? match.date < start : cell.paid && m < month;
      if (!paidBefore) owed += allocatedShare(rent, m, it.key);
    }
  }
  return owed;
}

/**
 * What the month started with beyond its bills and budget: money that's yours
 * to move to savings or investments. Read from the end-of-month balances when
 * the daily history has them; estimated from last month otherwise:
 *
 *   last month's leftover + salary that landed last month − bills − budget
 */
export function openingGroup(inp: ParityInputs): ParityGroup | undefined {
  const { rent, month } = inp;
  const prev = prevMonth(month);
  const name = monthName(month);
  if (inp.opening) {
    const rows: ParityRow[] = [
      { label: `Your accounts at the end of ${dayMonth(inp.opening.day)}`, sub: "Daily balance history, Marcus included", amount: inp.opening.accounts },
      { label: `${name} rent & bills still to pay then`, amount: -billsOwedAtStart(rent, month) },
      { label: `${name} budget`, amount: -inp.budget },
    ];
    return {
      id: "opening",
      title: `Spare when ${name} began`,
      note: "Money beyond the month's bills and budget. Move it to savings or investments, then mark that transfer Saved below.",
      amount: sum(rows),
      rows,
    };
  }
  if (!inp.prev) return undefined;
  // Bills at the start, estimated: rent paid before the 1st at its cost, the rest at allocation.
  const start = `${month}-01`;
  let bills = 0;
  for (const it of rent.items ?? []) {
    const m = rentMatch(rent, month, it.key);
    bills += m?.date && m.date < start ? m.amount - rentContribution(rent, month, it.key) : allocatedShare(rent, month, it.key);
  }
  const salary = sum(salaryCredits(inp.prev.transactions));
  const rows: ParityRow[] = [
    { label: `${monthName(prev)} budget left over`, amount: inp.prev.remaining },
    { label: `Salary that landed in ${monthName(prev)}`, amount: salary },
    { label: `${name} rent & bills`, amount: -bills },
    { label: `${name} budget`, amount: -inp.budget },
  ];
  return {
    id: "opening",
    title: `Spare when ${name} began (estimated)`,
    note: "Worked out from last month, because the daily balance history doesn't reach back that far yet. Next month this uses your real balances.",
    amount: sum(rows),
    rows,
  };
}

export function parity(inp: ParityInputs): ParityResult {
  const { rent, month } = inp;
  const ltp = leftToPay(rent, month);
  const totalBalance = inp.accountsTotal - ltp.total;
  const remaining = inp.budget - inp.spent;
  const difference = totalBalance - remaining;
  const next = monthName(addMonths(month, 1));

  const groups: ParityGroup[] = [];
  const push = (g: Omit<ParityGroup, "amount">) => {
    const amount = sum(g.rows);
    if (g.rows.length && Math.abs(amount) >= 0.005) groups.push({ ...g, amount });
  };

  const opening = openingGroup(inp);
  if (opening && Math.abs(opening.amount) >= 0.005) groups.push(opening);

  const flows = billFlows(rent, month);
  const salary = salaryCredits(inp.transactions);
  push({
    id: "payday",
    title: `${next}'s pay, already in`,
    note: `Salary lands before the month ends, and ${next}'s rent goes out of it straight away. Both belong to ${next}, not this budget.`,
    rows: [
      ...salary.map((t) => ({ label: "Salary", sub: txSub(t), amount: t.amount })),
      ...flows.ahead,
    ],
  });

  const flexPayments = inp.transactions.filter(isFlexPayment);
  const paid = -sum(flexPayments);
  const ahead = paid - inp.flex.scheduled;
  const outside = inp.flex.scheduled - inp.flex.counted;
  const flexNote = [
    `${monthName(month)}'s Flex schedule is ${gbp(inp.flex.scheduled)} (Repayments tab), and ${gbp(inp.flex.counted)} of it counts as budget spend.`,
    ahead >= 0.5 ? `You paid ${gbp(ahead)} more than the schedule — that's later months paid early.` : "",
    ahead <= -0.5 ? `${gbp(-ahead)} of the schedule hasn't been paid yet.` : "",
    outside >= 0.5 ? `${gbp(outside)} is for things outside your budget categories (like Savings).` : "",
  ]
    .filter(Boolean)
    .join(" ");
  if (paid >= 0.005 || inp.flex.counted >= 0.005)
    push({
      id: "flex",
      title: "Flex",
      note: flexNote,
      rows: [
        ...flexPayments
          .slice()
          .sort((a, b) => a.created.localeCompare(b.created))
          .map((t) => ({ label: "Paid to Flex", sub: txSub(t), amount: t.amount })),
        { label: "Counted as budget spend", sub: "Pushed to Monzo from the Repayments tab", amount: inp.flex.counted },
      ],
    });

  push({
    id: "bills",
    title: "Bills that came in different",
    note: "Left to Pay drops by what you set aside; the account by what was really paid.",
    rows: flows.inside,
  });
  push({
    id: "older",
    title: "Bills from earlier months",
    note: "Paid now, for a month already out of Left to Pay.",
    rows: flows.older,
  });

  const candidates = sortCandidates(rent, inp.transactions);
  const labelled = (l: ParityLabel) => candidates.rows.filter((r) => inp.labels[r.flagId] === l);
  const asRow = (r: SortRow): ParityRow => ({
    label: r.description,
    sub: `${dayMonth(r.created)} · ${SOURCE_LABEL[r.source] ?? r.source}`,
    amount: r.amount,
    flagId: r.flagId,
  });
  push({
    id: "extra",
    title: "Extra money in",
    note: "Paybacks and money back into your accounts that the budget doesn't count.",
    rows: labelled("extra").map(asRow),
  });
  push({
    id: "saved",
    title: "Moved to savings, investments or pots",
    note: "Money that left your accounts on purpose.",
    rows: labelled("saved").map(asRow),
  });
  groups.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));

  const toSort = candidates.rows.filter((r) => !inp.labels[r.flagId]);
  const explained = sum(groups);
  const unexplained = difference - explained;
  const level: ParityLevel =
    Math.abs(unexplained) >= PARITY_TOLERANCE ? "orange" : groups.length ? "green" : "ok";

  return {
    leftToPay: ltp,
    totalBalance,
    remaining,
    difference,
    groups,
    explained,
    unexplained,
    level,
    toSort,
    own: labelled("own"),
    transferPairs: candidates.transferPairs,
    untraced: unexplained - sum(toSort),
    openingEstimated: !inp.opening,
  };
}

/** "+£6.51" / "−£4,128.00" — signed. */
export const signed = (n: number) => `${n < 0 ? "−" : "+"}${gbp(Math.abs(n))}`;

/** "+£7" — signed, whole pounds (rounded, not truncated). */
export const signed0 = (n: number) => `${n < 0 ? "−" : "+"}${gbp0(Math.abs(n))}`;
