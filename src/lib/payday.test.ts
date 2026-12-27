import { describe, expect, it } from "vitest";
import type { DirectDebit } from "../api/plan";
import type { RentData } from "../types/rent";
import type { Transaction } from "../types/transaction";
import { livePaydayMonth, paydayPlan, planningMonth, type PaydayInputs } from "./payday";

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
  });

  it("starts every account at £0 on the 1st, with what each must hold and why", () => {
    const a = paydayPlan(base()).allocation;
    // 2410 now − Hot Water pot 45 − home 200 (rent's already paid)
    expect(a.available).toBeCloseTo(2165);
    expect(a.on).toBe("2026-12-01");
    expect(Object.fromEntries(a.accounts.map((x) => [x.key, [x.minimum, x.plan]]))).toEqual({
      savings: [0, 0],
      monzo: [0, 0],
      chase: [0, 0],
      santander: [32, 0],
      lloyds: [132, 0],
      amex: [0, 0],
    });
    expect(a.accounts.find((x) => x.key === "santander")!.why).toBe("Wifi £32 (Dec)");
    expect(a.unallocated).toBeCloseTo(2165);
  });

  it("takes typed balances, and says what's still to allocate", () => {
    const a = paydayPlan(base({ targets: { santander: 150, monzo: 1200 } })).allocation;
    expect(a.accounts.find((x) => x.key === "santander")!.plan).toBe(150);
    expect(a.unallocated).toBeCloseTo(2165 - 150 - 1200);
  });

  it("stops taking a planned transfer off once it's ticked", () => {
    const a = paydayPlan(base({ ticksFor: (m): Record<string, boolean> => (m === "2026-12" ? { home: true } : {}) })).allocation;
    expect(a.available).toBeCloseTo(2165 + 200);
  });

  it("counts the coming salary in before it lands", () => {
    const p = paydayPlan(base({ day: 20, transactions: [], balances: { savings: 0, monzo: 1000 } }));
    expect(p.mode).toBe("upcoming");
    expect(p.steps[0]).toMatchObject({ id: "salary", amount: 4100, done: false });
    expect(p.allocation.lines.find((l) => l.label === "December salary to come")?.amount).toBe(4100);
  });

  it("keeps a budget category paid by direct debit elsewhere out of Monzo's minimum", () => {
    const debits: DirectDebit[] = [...DEBITS, { id: "ee", label: "EE", account: "lloyds", source: { kind: "category", name: "Groceries" } }];
    const a = paydayPlan(base({ debits })).allocation;
    expect(a.accounts.find((x) => x.key === "monzo")!.minimum).toBe(0); // Groceries 1000 sits in Lloyds
  });

  it("doesn't hold a budget-category debit twice", () => {
    const onMonzo: DirectDebit[] = [...DEBITS, { id: "g", label: "Shop", account: "monzo", source: { kind: "category", name: "Groceries" } }];
    const monzo = paydayPlan(base({ debits: onMonzo, remainingThisMonth: 300 })).allocation.accounts.find((x) => x.key === "monzo")!;
    expect(monzo.minimum).toBe(0); // its spending money, not a minimum
    const onLloyds: DirectDebit[] = [...DEBITS, { id: "g", label: "Shop", account: "lloyds", source: { kind: "category", name: "Groceries" } }];
    const lloyds = paydayPlan(base({ debits: onLloyds, remainingThisMonth: 300 })).allocation.accounts.find((x) => x.key === "lloyds")!;
    expect(lloyds.minimum).toBe(132 + 1000);
  });

  it("takes this month's unpaid bills and pots with no debit off what there is to spread", () => {
    const rent: RentData = { ...RENT, months: { ...RENT.months, "2026-11": { ...RENT.months["2026-11"], hot_water: { amount: 45, paid: false } } } };
    const a = paydayPlan(base({ rent })).allocation;
    expect(a.lines.find((l) => l.label === "November bills & pots still to pay")?.amount).toBe(-45);
  });

  it("keeps the rest of this month's budget aside", () => {
    const a = paydayPlan(base({ remainingThisMonth: 150 })).allocation;
    expect(a.lines.find((l) => l.label === "Rest of November's budget")?.amount).toBe(-150);
  });

  it("pays next month's Flex from Monzo on payday, and says what the 1st should hold", () => {
    const p = paydayPlan(base({ flex: { next: { all: 500, budget: 400 } } }));
    expect(p.steps[p.steps.length - 1]).toMatchObject({ id: "flex", title: "Flex from Monzo", amount: 500, done: false });
    expect(p.allocation.lines.find((l) => l.label === "Flex from Monzo")?.amount).toBe(-500);
    // Dec budget 1000 − Flex in it 400 + Wifi 32 + Council Tax 132 by debit
    // Not the live page: the ticks don't count.
    expect(p.allocation.needed).toMatchObject({ budget: 1000, flex: 400, bills: 164, toGo: 0, total: 764 });
  });

  it("counts only the planned month's debits on a page still to come", () => {
    // The Dec page plans January: December's Wifi will have gone by 31 Dec.
    const a = paydayPlan(base({ month: "2026-12", day: 0, transactions: [] })).allocation;
    const santander = a.accounts.find((x) => x.key === "santander")!;
    expect(santander.why).not.toContain("(Dec)");
    expect(santander.why).toContain("(Jan)");
    expect(santander.minimum).toBe(32);
  });

  it("always plans the month after the page's month", () => {
    const p = paydayPlan(base({ month: "2026-12", day: 0, transactions: [] }));
    expect(p.target).toBe("2027-01");
    expect(p.mode).toBe("upcoming");
  });
});

describe("planningMonth", () => {
  it("plans next month once the 10th has passed", () => {
    expect(livePaydayMonth("2026-12-27")).toBe("2026-12");
    expect(planningMonth("2026-12-27")).toBe("2027-01");
    expect(planningMonth("2026-12-11")).toBe("2027-01");
  });
  it("still plans this month up to the 10th", () => {
    expect(livePaydayMonth("2027-01-10")).toBe("2026-12");
    expect(planningMonth("2027-01-10")).toBe("2027-01");
    expect(planningMonth("2026-12-01")).toBe("2026-12");
  });
});

describe("the 1st's check and the payday ticks", () => {
  it("drops a step from what the accounts should hold once it's ticked", () => {
    const flex = { next: { all: 500, budget: 400 } };
    const before = paydayPlan(base({ flex, countUnticked: true })).allocation.needed;
    const after = paydayPlan(base({ flex, countUnticked: true, ticksFor: () => ({ flex: true }) })).allocation.needed;
    expect(before).toMatchObject({ toGo: 45 + 200 + 500, total: 764 + 745 });
    expect(before.toGoWhy).toBe("Hot Water pot £45 · Home contribution £200 · Flex from Monzo £500");
    expect(before.total - after.total).toBe(500);
    expect(before.toGoWhy).toContain("Flex from Monzo £500");
    expect(after.toGoWhy).not.toContain("Flex");
  });

  it("doesn't count a pot paid by direct debit twice", () => {
    const debits: DirectDebit[] = [...DEBITS, { id: "hw", label: "Hot Water", account: "santander", source: { kind: "rent", key: "hot_water" } }];
    const n = paydayPlan(base({ debits, countUnticked: true })).allocation.needed;
    expect(n.billsWhy).toContain("Hot Water");
    expect(n.toGoWhy).not.toContain("Hot Water");
  });
});
