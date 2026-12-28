import type { SavingsGoal, SavingsRow } from "../types/savings";
import { toMonthKey } from "./format";

/** "YYYY-MM" `n` months after `key`. */
export const addMonths = (key: string, n: number) => {
  const [y, m] = key.split("-").map(Number);
  return toMonthKey(new Date(y, m - 1 + n, 1));
};

/** Whole months from `from` to `to` ("YYYY-MM"); negative when `to` is earlier. */
export const monthsBetween = (from: string, to: string) => {
  const [fy, fm] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  return (ty - fy) * 12 + (tm - fm);
};

/**
 * Months of putting by `monthly` it takes to cover `remaining`: 0 when nothing
 * is left, Infinity when the amount never gets there.
 */
export const monthsToGoal = (remaining: number, monthly: number) => {
  if (remaining <= 0) return 0;
  if (!(monthly > 0)) return Infinity;
  // The epsilon keeps 1,000 / (1,000 / 3) at 3 rather than 4.
  return Math.ceil(remaining / monthly - 1e-9);
};

/** Monthly amount, rounded up to the pound, that covers `remaining` in `months`. */
export const monthlyFor = (remaining: number, months: number) => {
  if (remaining <= 0) return 0;
  return Math.ceil(remaining / Math.max(1, months));
};

/**
 * The savings balance as it stands: this month's ending balance — the figure
 * on the hero — else the latest month before it. New money starts next month.
 */
export const balanceNow = (rows: SavingsRow[], current: string) => {
  const past = rows.filter((r) => r.start_date.slice(0, 7) <= current);
  return past.length ? past[past.length - 1].ending_balance ?? 0 : 0;
};

/** Average monthly savings over the last `window` months up to this one, or null with none. */
export const averageSaved = (rows: SavingsRow[], current: string, window = 12) => {
  const from = addMonths(current, -(window - 1));
  const recent = rows.filter((r) => {
    const k = r.start_date.slice(0, 7);
    return k >= from && k <= current;
  });
  if (!recent.length) return null;
  return recent.reduce((s, r) => s + (r.savings ?? 0), 0) / recent.length;
};

/** Past this a reach month isn't worth naming — it'd be over 100 years away. */
export const MAX_MONTHS = 1_200;

/**
 * First month new saving goes in: the goal's start, or next month if that's
 * later — this month is already in the balance, and a start that has come
 * round just means saving is under way.
 */
export const firstSavingMonth = (goal: Pick<SavingsGoal, "start">, current: string) => {
  const next = addMonths(current, 1);
  return goal.start && goal.start > next ? goal.start : next;
};

/** The month a goal is reached after `months` of saving, the first in `first`. */
export const reachMonth = (first: string, months: number) => addMonths(first, Math.max(0, months - 1));

export type DeadlineState = "ok" | "passed" | "now" | "beforeStart";

/**
 * Where a goal stands with `saved` put by: what's left, in whole pounds as shown,
 * how far along, and its saved monthly amount.
 */
export function goalOutlook(goal: SavingsGoal, saved: number, current: string) {
  const remaining = Math.max(0, Math.round(goal.target) - Math.round(saved));
  const pct = remaining === 0 ? 100 : Math.min(100, Math.max(0, (saved / goal.target) * 100));
  const first = firstSavingMonth(goal, current);
  const deadlineState: DeadlineState | null = !goal.deadline
    ? null
    : goal.deadline < current
      ? "passed"
      : goal.deadline === current
        ? "now"
        : goal.deadline < first
          ? "beforeStart"
          : "ok";
  const plan = goal.monthly && goal.monthly > 0 ? goal.monthly : null;
  return { remaining, pct, first, deadlineState, plan };
}

/** "8 months", "1 year", "2 years 3 months". */
export const spanLabel = (months: number) => {
  const y = Math.floor(months / 12);
  const m = months % 12;
  const part = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  if (!y) return part(m, "month");
  return m ? `${part(y, "year")} ${part(m, "month")}` : part(y, "year");
};

/** What a goal is timed on: the fixed amount alone, or around the savings planned in Months. */
export type GoalBasis = "fixed" | "planned";

/**
 * The savings planned for months still to come, by month, or null when nothing
 * is. Only months with an amount count: Months shows £0 whether or not it was
 * typed, so a £0 month is one left for the fixed amount to fill.
 *
 * A goal that counts the whole balance takes everything that moves it, so it
 * follows the ending balances in Months: adjustments, savings planned before the
 * goal's start, and the opening balance when the very first month is still to
 * come. A goal with its own amount takes savings from its start.
 */
function plannedMonths(goal: SavingsGoal, rows: SavingsRow[], current: string) {
  const own = goal.saved != null;
  const from = own ? firstSavingMonth(goal, current) : addMonths(current, 1);
  const sorted = rows.map((r) => ({ ...r, month: r.start_date.slice(0, 7) })).sort((a, b) => a.month.localeCompare(b.month));
  const entered = sorted
    .map((r, i) => {
      const opening = i === 0 && r.month > current ? r.starting_balance ?? 0 : 0;
      const parts = own ? [r.savings ?? 0] : [r.savings ?? 0, r.adjustments ?? 0, opening];
      // Kept when they cancel out: something was still planned for that month.
      return { month: r.month, amount: parts.reduce((a, b) => a + b, 0), any: parts.some((n) => n !== 0) };
    })
    .filter((r) => r.month >= from && r.any);
  if (!entered.some((r) => r.amount > 0)) return null;
  return {
    since: entered[0].month,
    until: entered[entered.length - 1].month,
    amounts: new Map(entered.map((r) => [r.month, r.amount])),
  };
}

/**
 * The months ahead of a goal, each taking either what's planned for it or — from
 * the goal's first saving month — a fixed amount. On the "fixed" basis no month
 * is planned, so they all take the fixed amount. Whole pounds, as shown.
 */
export function goalTiming(goal: SavingsGoal, rows: SavingsRow[], saved: number, current: string, basis: GoalBasis) {
  const target = Math.round(goal.target);
  const next = addMonths(current, 1);
  const first = firstSavingMonth(goal, current);
  const planned = basis === "planned" ? plannedMonths(goal, rows, current) : null;
  const amounts = planned?.amounts ?? new Map<string, number>();
  const later = (a: string, b: string) => (a > b ? a : b);

  /** When saving starts: the first month anything goes in. */
  const since = planned && planned.since < first ? planned.since : first;
  /** The month from which every month takes the fixed amount. */
  const from = planned ? later(first, addMonths(planned.until, 1)) : first;

  const plannedBy = (month: string) => [...amounts].reduce((sum, [m, n]) => (m <= month ? sum + n : sum), saved);
  const leftAt = (month: string) => Math.max(0, target - Math.round(plannedBy(month)));
  // Money planned to come out can drop the balance again after a planned month,
  // so getting there "by" a month looks at every point it could peak up to then:
  // each planned month, the month before each, and the month itself.
  const peaks = [...amounts.keys()].flatMap((m) => [addMonths(m, -1), m]).filter((m) => m >= next);
  const upTo = (month: string) => [...peaks.filter((m) => m < month), month];
  /** The least the planned savings are short by at any point up to `month`; 0 once they get there. */
  const shortBy = (month: string) => Math.min(...upTo(month).map(leftAt));
  /** How many months up to and including `month` take the fixed amount. */
  const fixedBy = (month: string) =>
    Math.max(0, monthsBetween(first, month) + 1) - [...amounts.keys()].filter((m) => m >= first && m <= month).length;
  /** The least fixed amount that gets there by `month`; null when no month takes one, or none is needed. */
  const neededBy = (month: string) => {
    if (shortBy(month) === 0) return null;
    const options = upTo(month).filter((m) => fixedBy(m) > 0).map((m) => monthlyFor(leftAt(m), fixedBy(m)));
    return options.length ? Math.min(...options) : null;
  };

  /** When it's reached on `monthly`, and after how many months of saving. `month` is null past MAX_MONTHS. */
  const reachOn = (monthly: number): { month: string | null; months: number } => {
    let balance = saved;
    for (let m = next; m < from; m = addMonths(m, 1)) {
      balance += amounts.get(m) ?? (m >= first ? monthly : 0);
      if (Math.round(balance) >= target) return { month: m, months: monthsBetween(since, m) + 1 };
    }
    const more = Math.max(1, monthsToGoal(target - Math.round(balance), monthly));
    return { month: more <= MAX_MONTHS ? reachMonth(from, more) : null, months: monthsBetween(since, from) + more };
  };

  /** The month the planned savings get there with nothing else going in, or null. */
  const alone = planned ? reachOn(0).month : null;
  /** The same, when no month before it takes the fixed amount either. */
  const coveredIn = alone && fixedBy(alone) === 0 ? alone : null;
  /** Whether some months before the plan's end have nothing planned, so take the fixed amount. */
  const gaps = planned !== null && fixedBy(planned.until) > 0;

  /**
   * The fixed amount that takes about `months` of saving. Never sooner than the
   * first month it can change, nor later than the planned savings get there alone.
   */
  const monthlyOver = (months: number) => {
    let n = alone ? Math.min(months, monthsBetween(since, alone) + 1) : months;
    while (fixedBy(addMonths(since, n - 1)) < 1) n++;
    return { monthly: neededBy(addMonths(since, n - 1)) ?? 1, months: n };
  };

  return { planned, since, from, alone, coveredIn, gaps, plannedBy, leftAt, shortBy, fixedBy, neededBy, reachOn, monthlyOver };
}

export type GoalTiming = ReturnType<typeof goalTiming>;
