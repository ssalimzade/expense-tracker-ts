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
  flex: { next: { all: 0, budget: 0 } },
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
      ["home", "Home contribution", 200, false],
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

  it("spreads what's left after payday across the accounts for the 1st", () => {
    const a = paydayPlan(base()).allocation;
    // 2410 now − Hot Water pot 45 − home 200 (rent's already paid)
    expect(a.available).toBeCloseTo(2165);
    expect(a.on).toBe("2026-12-01");
    const by = Object.fromEntries(a.accounts.map((x) => [x.key, [x.minimum, x.plan]]));
    expect(by).toEqual({
      savings: [0, 500],
      monzo: [1000, 2165 - 500 - 32 - 200 - 0],
      chase: [0, 0],
      santander: [32, 32],
      lloyds: [132, 200],
      amex: [0, 0],
    });
    expect(a.unallocated).toBeCloseTo(0);
    expect(a.moves.map((m) => [m.id, m.title, m.amount])).toEqual([
      ["move:santander", "Monzo → Santander", 22],
      ["amex", "Pay off AMEX from Monzo", 300],
    ]);
  });

  it("takes a typed balance, and Monzo still takes the rest", () => {
    const a = paydayPlan(base({ targets: { santander: 150, savings: 300 } })).allocation;
    const santander = a.accounts.find((x) => x.key === "santander")!;
    expect([santander.plan, santander.chosen, santander.change]).toEqual([150, true, 140]);
    expect(a.moves.find((m) => m.key === "savings")).toMatchObject({ title: "Marcus → Monzo", amount: 200 });
    expect(a.unallocated).toBeCloseTo(0);
  });

  it("shows what's not allocated once Monzo is typed in too", () => {
    const a = paydayPlan(base({ targets: { monzo: 1000 } })).allocation;
    expect(a.unallocated).toBeCloseTo(2165 - (500 + 1000 + 0 + 32 + 200 + 0));
  });

  it("keeps a budget category paid by direct debit elsewhere out of Monzo's minimum", () => {
    const debits: DirectDebit[] = [...DEBITS, { id: "ee", label: "EE", account: "lloyds", source: { kind: "category", name: "Groceries" } }];
    const a = paydayPlan(base({ debits })).allocation;
    expect(a.accounts.find((x) => x.key === "monzo")!.minimum).toBe(0); // Groceries 1000 sits in Lloyds
  });

  it("doesn't hold a budget-category debit twice", () => {
    // Monzo pays Groceries by debit: it's in December's budget already.
    const onMonzo: DirectDebit[] = [...DEBITS, { id: "g", label: "Shop", account: "monzo", source: { kind: "category", name: "Groceries" } }];
    const monzo = paydayPlan(base({ debits: onMonzo, remainingThisMonth: 300 })).allocation.accounts.find((x) => x.key === "monzo")!;
    expect(monzo.minimum).toBe(1000);
    // On Lloyds, November's slice is in the rest of November's budget: only December's is held.
    const onLloyds: DirectDebit[] = [...DEBITS, { id: "g", label: "Shop", account: "lloyds", source: { kind: "category", name: "Groceries" } }];
    const lloyds = paydayPlan(base({ debits: onLloyds, remainingThisMonth: 300 })).allocation.accounts.find((x) => x.key === "lloyds")!;
    expect(lloyds.minimum).toBe(132 + 1000);
  });

  it("rounds a row's change and its move the same way", () => {
    const a = paydayPlan(base({ balances: { savings: 1000.5, monzo: 2000, santander: 10, lloyds: 200, amex: -300 }, targets: { savings: 174 } })).allocation;
    const marcus = a.accounts.find((x) => x.key === "savings")!;
    expect(marcus.change).toBe(-827);
    expect(a.moves.find((m) => m.key === "savings")!.amount).toBe(827);
  });

  it("takes this month's unpaid bills and pots with no debit off what there is to spread", () => {
    const rent: RentData = { ...RENT, months: { ...RENT.months, "2026-11": { ...RENT.months["2026-11"], hot_water: { amount: 45, paid: false } } } };
    const a = paydayPlan(base({ rent })).allocation;
    expect(a.lines.find((l) => l.label === "November bills & pots still to pay")?.amount).toBe(-45);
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

  it("reserves next month's Flex outside the budget, and never credits early paydowns against it", () => {
    const p = paydayPlan(base({ flex: { next: { all: 500, budget: 400 } } }));
    expect(p.lines.find((l) => l.label === "December Flex outside your budget")?.amount).toBe(-100);
    expect(p.lines.some((l) => /paid early/.test(l.label))).toBe(false);
  });
});
