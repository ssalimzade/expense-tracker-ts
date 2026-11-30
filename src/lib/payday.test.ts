import { describe, expect, it } from "vitest";
import type { DirectDebit } from "../api/plan";
import type { RentData } from "../types/rent";
import type { Transaction } from "../types/transaction";
import { paydayPlan, type PaydayInputs } from "./payday";

const RENT: RentData = {
  items: [
    { key: "flat", label: "Rent", saved: false },
    { key: "wifi", label: "Wifi", saved: false },
    { key: "council_tax", label: "Council Tax", saved: false },
    { key: "hot_water", label: "Hot Water", saved: true },
  ],
  months: {
    "2026-11": {
      flat: { amount: 1900, paid: false },
      wifi: { amount: 32, paid: true },
      council_tax: { amount: 132, paid: true },
      hot_water: { amount: 45, paid: true },
    },
    "2026-12": {
      flat: { amount: 1900, paid: false },
      wifi: { amount: 32, paid: false },
      council_tax: { amount: 132, paid: false },
      hot_water: { amount: 45, paid: false },
    },
  },
  reconciled: {
    "2026-11": { flat: { amount: 1900, date: "2026-10-29", description: "Rent" } },
    "2026-12": { flat: { amount: 1900, date: "2026-11-29", description: "Rent" } },
  },
};

const DEBITS: DirectDebit[] = [
  { id: "wifi", label: "Wifi", account: "santander", source: { kind: "rent", key: "wifi" } },
  { id: "council_tax", label: "Council Tax", account: "lloyds", source: { kind: "rent", key: "council_tax" } },
];

const salary = (created: string): Transaction => ({
  id: "s",
  flag_id: "s",
  created,
  description: "BLOOM LP WAGES",
  amount: 4000,
  currency: "GBP",
  merchant_name: null,
  status: "booked",
  source: "monzo",
  subcategory: "",
  category: "Uncategorized",
  notes: "",
  one_time: false,
  overridden: false,
});

const base = (over: Partial<PaydayInputs> = {}): PaydayInputs => ({
  month: "2026-11",
  day: 30,
  transactions: [salary("2026-11-29T09:00:00")],
  rent: RENT,
  debits: DEBITS,
  budgets: { current: { Groceries: 300 }, next: { Groceries: 1000 } },
  remainingThisMonth: 0,
  balances: { savings: 500, monzo: 2000, santander: 10, lloyds: 200, amex: -300 },
  planFor: (m) => (m === "2026-12" ? { home: 200, savings: 0, investments: 0 } : { home: 0, savings: 0, investments: 0 }),
  expectedSalary: 4100,
  flex: { paidThisMonth: 0, scheduledThisMonth: 0, next: { all: 0, budget: 0 } },
  ticksFor: () => ({}),
  ...over,
});

describe("paydayPlan", () => {
  it("lays out next month's payday once the salary has landed", () => {
    const p = paydayPlan(base());
    expect(p.target).toBe("2026-12");
    expect(p.mode).toBe("landed");
    expect(p.steps.map((s) => [s.id, s.title, s.amount, s.done])).toEqual([
      ["salary", "Salary in", 4000, true],
      ["rent", "Pay rent", 1900, true],
      ["pot:hot_water", "Hot Water pot", 45, false],
      ["amex", "Pay off AMEX", 300, false],
      ["home", "Home contribution", 200, false],
    ]);
    expect(p.topups.map((t) => [t.key, t.minimum, t.target, t.move, t.covered])).toEqual([
      ["santander", 32, 32, 22, false],
      ["lloyds", 132, 132, 0, true],
    ]);
    // 2410 in the accounts − Dec bills & pot (32 + 132 + 45) − home 200 − Dec budget 1000
    expect(p.spare).toBeCloseTo(2410 - 209 - 200 - 1000);
  });

  it("stops reserving a planned transfer once it's ticked", () => {
    const p = paydayPlan(base({ ticksFor: (m): Record<string, boolean> => (m === "2026-12" ? { home: true } : {}) }));
    expect(p.steps.find((s) => s.id === "home")?.done).toBe(true);
    expect(p.spare).toBeCloseTo(2410 - 209 - 1000);
  });

  it("looks ahead to the coming salary late in the month, counting it in", () => {
    const p = paydayPlan(base({ day: 20, transactions: [], balances: { savings: 0, monzo: 1000 } }));
    expect(p.mode).toBe("upcoming");
    expect(p.steps[0]).toMatchObject({ id: "salary", amount: 4100, done: false });
    expect(p.lines.find((l) => l.label === "Salary to come")?.amount).toBe(4100);
  });

  it("tops an account up to the balance chosen for it, and shows one with nothing due once a balance is chosen", () => {
    const p = paydayPlan(base({ targets: { santander: 150, chase: 300 }, balances: { savings: 500, monzo: 2000, santander: 10, chase: 120, lloyds: 200, amex: -300 } }));
    expect(p.topups.map((t) => [t.key, t.minimum, t.target, t.move, t.chosen])).toEqual([
      ["chase", 0, 300, 180, true],
      ["santander", 32, 150, 140, true],
      ["lloyds", 132, 132, 0, false],
    ]);
    // Moves between counted accounts don't change what's spare.
    expect(p.spare).toBeCloseTo(paydayPlan(base({ balances: { savings: 500, monzo: 2000, santander: 10, chase: 120, lloyds: 200, amex: -300 } })).spare);
  });

  it("always plans the month after the page's month", () => {
    const p = paydayPlan(base({ month: "2026-12", day: 0, transactions: [] }));
    expect(p.target).toBe("2027-01");
    expect(p.mode).toBe("upcoming");
  });

  it("keeps the rest of this month's budget aside", () => {
    const p = paydayPlan(base({ remainingThisMonth: 150 }));
    expect(p.lines.find((l) => l.label === "Rest of November's budget")?.amount).toBe(-150);
  });

  it("credits next month's Flex already paid early, and reserves Flex outside the budget", () => {
    const p = paydayPlan(base({ flex: { paidThisMonth: 900, scheduledThisMonth: 600, next: { all: 500, budget: 400 } } }));
    expect(p.lines.find((l) => l.label === "December Flex already paid early")?.amount).toBe(300);
    expect(p.lines.find((l) => l.label === "December Flex outside your budget")?.amount).toBe(-100);
  });
});
