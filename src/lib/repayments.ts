import type { Repayment } from "../types/repayment";

// Fixed colour per category, shared by the repayments chart and the schedule so
// an expense's name/amount always matches its category's bar colour.
const CATEGORY_COLORS: Record<string, string> = {
  Groceries: "#a9c47f", // spring green
  Lunch: "#d9c7a3", // sand
  "Social Life": "#d1b36b", // gold
  Shopping: "#5f9467", // deep green
  Sports: "#7fb0e0", // light blue
  Transport: "#5a6fa8", // slate indigo
  Mobile: "#5fa8a8", // teal
  Barber: "#9c8266", // brown
  Other: "#9ca3af", // grey
  Travel: "#9d88cf", // purple
  Savings: "#a7c7d9", // pale sky
};
// Fallback palette for any custom category not in the fixed map above — muted
// to match, with no reds, oranges or pinks.
const CAT_PALETTE = ["#8ea3c7", "#a9bf86", "#b3a089", "#9c8fb8", "#7fb0a8", "#c2b07f", "#8fa0b0", "#a8b88f", "#9fb0a0", "#7f9cc0"];
export function catColor(cat: string): string {
  if (!cat) return "#9ca3af";
  if (CATEGORY_COLORS[cat]) return CATEGORY_COLORS[cat];
  let h = 0;
  for (let i = 0; i < cat.length; i++) h = (h * 31 + cat.charCodeAt(i)) >>> 0;
  return CAT_PALETTE[h % CAT_PALETTE.length];
}

interface Split {
  date: string | null;
  amount: number | null;
}

export function splitsOf(r: Repayment): Split[] {
  return [
    { date: r.repayment_1_date, amount: r.repayment_1_amount },
    { date: r.repayment_2_date, amount: r.repayment_2_amount },
    { date: r.repayment_3_date, amount: r.repayment_3_amount },
  ];
}

const monthOf = (iso: string) => iso.slice(0, 7);

/**
 * Sum of split amounts still to be paid — i.e. splits that are not yet past.
 * A split counts as "left to pay" when it has an amount and its date is today
 * or later (or has no date scheduled). Mirrors the greyed-out "past" styling
 * in the repayment table. Returned as a positive number.
 */
export function leftToPay(r: Repayment): number {
  const today = new Date().toISOString().slice(0, 10);
  return splitsOf(r).reduce((sum, s) => {
    if (s.amount == null) return sum;
    const isPast = s.date && s.date.slice(0, 10) < today;
    return isPast ? sum : sum + Math.abs(s.amount);
  }, 0);
}

/**
 * Months to display in the repayments view.
 *
 * If today is within the first 7 days of the month: current month + next 3.
 * Otherwise: next month + 3 months after that (4 months total from next month).
 */
export function visibleRepaymentMonths(): string[] {
  const today = new Date();
  const day = today.getDate();
  const y = today.getFullYear();
  const m = today.getMonth();

  const startOffset = day <= 7 ? 0 : 1;
  const months: string[] = [];
  for (let i = startOffset; i < startOffset + 4; i++) {
    const d = new Date(y, m + i, 1);
    months.push(
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
    );
  }
  return months;
}

// Category × month matrix — amounts shown as positive numbers.
export function pivot(repayments: Repayment[], months: string[]) {
  const monthSet = new Set(months);
  const byCategory = new Map<string, Record<string, number>>();

  for (const r of repayments) {
    const cat = r.category || "Uncategorized";
    const row = byCategory.get(cat) ?? {};
    for (const s of splitsOf(r)) {
      if (!s.date || !s.amount) continue;
      const mo = monthOf(s.date);
      if (!monthSet.has(mo)) continue;
      row[mo] = (row[mo] ?? 0) + Math.abs(s.amount);
    }
    byCategory.set(cat, row);
  }

  const rows = [...byCategory.entries()]
    .map(([category, values]) => ({ category, values }))
    .filter((r) => Object.keys(r.values).length > 0)
    .sort((a, b) => a.category.localeCompare(b.category));

  return { months, rows };
}

export interface DailyPoint {
  date: string;
  total: number;
  byCategory: Record<string, number>;
}

// Repayments grouped by day and category — amounts as positive numbers.
export function dailyUpcoming(repayments: Repayment[], visibleMonths: string[]): DailyPoint[] {
  const monthSet = new Set(visibleMonths);
  const byDay = new Map<string, Record<string, number>>();
  for (const r of repayments) {
    const cat = r.category || "Other";
    for (const s of splitsOf(r)) {
      if (!s.date || !s.amount) continue;
      const day = s.date.slice(0, 10);
      if (!monthSet.has(day.slice(0, 7))) continue;
      const dayMap = byDay.get(day) ?? {};
      dayMap[cat] = (dayMap[cat] ?? 0) + Math.abs(s.amount);
      byDay.set(day, dayMap);
    }
  }
  return [...byDay.entries()]
    .map(([date, byCategory]) => ({
      date,
      total: Math.round(Object.values(byCategory).reduce((s, v) => s + v, 0) * 100) / 100,
      byCategory,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export interface DueItem {
  id: string;
  /** Which of the repayment's three splits this is (1–3). */
  split: 1 | 2 | 3;
  description: string;
  category: string;
  amount: number; // positive
}

// Individual repayment splits due on a specific day, largest amount first.
export function repaymentsOnDate(repayments: Repayment[], date: string): DueItem[] {
  const items: DueItem[] = [];
  for (const r of repayments) {
    for (const [i, s] of splitsOf(r).entries()) {
      if (!s.date || !s.amount) continue;
      if (s.date.slice(0, 10) !== date) continue;
      items.push({
        id: r.id,
        split: (i + 1) as 1 | 2 | 3,
        description: r.description,
        category: r.category || "Other",
        amount: Math.abs(s.amount),
      });
    }
  }
  return items.sort((a, b) => b.amount - a.amount);
}

// All unique categories present in the visible window, sorted.
export function dailyUpcomingCats(repayments: Repayment[], visibleMonths: string[]): string[] {
  const cats = new Set<string>();
  const monthSet = new Set(visibleMonths);
  for (const r of repayments) {
    for (const s of splitsOf(r)) {
      if (!s.date || !s.amount) continue;
      if (!monthSet.has(s.date.slice(0, 7))) continue;
      cats.add(r.category || "Other");
    }
  }
  return [...cats].sort();
}

// Filter out internal Flex entries and rows with no splits in the visible window.
export function filterActiveRepayments(
  repayments: Repayment[],
  visibleMonths: string[],
) {
  const monthSet = new Set(visibleMonths);
  return repayments.filter((r) => {
    if (r.description === "Flex") return false;
    return splitsOf(r).some((s) => s.date && monthSet.has(s.date.slice(0, 7)));
  });
}

export interface FlexDue {
  date: string;
  description: string;
  category: string;
  amount: number; // positive
}

/** Every Flex split dated in `month`, earliest first — the Repayments tab's month column, itemised. */
export function flexDueIn(repayments: Repayment[], month: string): FlexDue[] {
  const out: FlexDue[] = [];
  for (const r of repayments) {
    if (r.description === "Flex") continue; // a repayment received, not a purchase
    for (const s of splitsOf(r)) {
      if (!s.date || !s.amount || monthOf(s.date) !== month) continue;
      out.push({ date: s.date.slice(0, 10), description: r.description, category: r.category || "Other", amount: Math.abs(s.amount) });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);
}

/**
 * A month's Flex schedule (Σ split amounts dated in it, positive): `all` is
 * every purchase, as the Repayments tab totals it; `budget` is only the budget
 * categories, which is what the synthetic rows push to Monzo as spend.
 */
export function flexSchedule(repayments: Repayment[], month: string, budgetCategories: readonly string[]) {
  const inBudget = new Set(budgetCategories);
  let all = 0;
  let budget = 0;
  for (const r of repayments) {
    if (r.description === "Flex") continue; // a repayment received, not a purchase
    for (const s of splitsOf(r)) {
      if (!s.date || !s.amount || monthOf(s.date) !== month) continue;
      all += Math.abs(s.amount);
      if (inBudget.has(r.category)) budget += Math.abs(s.amount);
    }
  }
  return { all: Math.round(all * 100) / 100, budget: Math.round(budget * 100) / 100 };
}

/**
 * Flex repayments due in `month`, per category — exactly the Repayments tab's
 * month column: filtered to the month, pivoted by category, "Uncategorized"
 * left out (it's excluded from totals there), and only amounts above £0.
 * Shared by the Planner's Flex section and its plan rows, so they agree.
 */
export function flexByCategory(repayments: Repayment[], month: string): { category: string; amount: number }[] {
  const active = filterActiveRepayments(repayments, [month]);
  const { rows } = pivot(active, [month]);
  return rows
    .filter((r) => r.category !== "Uncategorized")
    .map((r) => ({ category: r.category, amount: r.values[month] ?? 0 }))
    .filter((r) => r.amount > 0)
    .sort((a, b) => b.amount - a.amount);
}
