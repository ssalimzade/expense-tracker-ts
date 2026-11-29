import { describe, expect, it } from "vitest";
import type { DirectDebit } from "../api/plan";
import type { RentData } from "../types/rent";
import type { Transaction } from "../types/transaction";
import { accountNeeds, descriptionMatches, newDebitId, resolveDebit, type NeedsInput } from "./directDebits";

const rent: RentData = {
  items: [{ key: "council_tax", label: "Council Tax", saved: false }],
  months: {
    "2026-11": { council_tax: { amount: 132, paid: false } },
    "2026-12": { council_tax: { amount: 132, paid: false } },
  },
  reconciled: {},
};

const tx = (description: string, amount: number): Transaction => ({
  id: description,
  flag_id: description,
  created: "2026-11-10T10:00:00",
  description,
  amount,
  currency: "GBP",
  merchant_name: null,
  status: "booked",
  source: "nationwide",
  subcategory: "",
  category: "Mobile",
  notes: "",
  one_time: false,
  overridden: false,
});

const DEBITS: DirectDebit[] = [
  { id: "ct", label: "Council Tax", account: "nationwide", source: { kind: "rent", key: "council_tax" } },
  { id: "ee", label: "EE", account: "nationwide", source: { kind: "category", name: "Mobile" }, match: "EE" },
  { id: "spotify", label: "Spotify", account: "monzo", source: { kind: "fixed", amount: 11.99 }, day: 5 },
];

const input = (over: Partial<NeedsInput> = {}): NeedsInput => ({
  debits: DEBITS,
  rent,
  budgets: { current: { Mobile: 13 }, next: {} },
  transactions: [],
  month: "2026-11",
  today: 3,
  salaryLanded: false,
  balances: { nationwide: 100, monzo: 50 },
  ...over,
});

const byKey = (inp: NeedsInput) => Object.fromEntries(accountNeeds(inp).map((a) => [a.key, a]));

describe("accountNeeds", () => {
  it("sums each account's unpaid debits for this month", () => {
    const a = byKey(input());
    expect(a.nationwide.needed).toBe(145);
    expect(a.nationwide.spare).toBe(-45);
    expect(a.monzo.needed).toBeCloseTo(11.99);
    expect(a.chase.debits).toEqual([]);
  });

  it("adds next month's debits once salary has landed", () => {
    const a = byKey(input({ salaryLanded: true }));
    expect(a.nationwide.needed).toBe(290); // 132 + 13, twice
  });

  it("drops a debit the bank shows as gone", () => {
    const a = byKey(input({ transactions: [tx("DD EE LIMITED", -13)] }));
    expect(a.nationwide.needed).toBe(132);
    expect(a.nationwide.debits.find((d) => d.debit.id === "ee")?.paid).toBe(true);
  });

  it("drops a rent bill once the Rent tab has it paid", () => {
    const paid: RentData = { ...rent, months: { ...rent.months, "2026-11": { council_tax: { amount: 132, paid: true } } } };
    expect(byKey(input({ rent: paid })).nationwide.needed).toBe(13);
  });

  it("treats a fixed debit with no match text as gone once its day passes", () => {
    expect(byKey(input({ today: 6 })).monzo.needed).toBe(0);
  });

  it("keeps an account it doesn't know yet", () => {
    const debits: DirectDebit[] = [{ ...DEBITS[0], account: "lloyds" }];
    expect(byKey(input({ debits })).lloyds.label).toBe("lloyds");
  });
});

describe("resolveDebit", () => {
  it("uses this month's allocation when next month's Rent row is blank", () => {
    const blank: RentData = { ...rent, months: { "2026-11": rent.months["2026-11"] } };
    expect(resolveDebit(DEBITS[0], "2026-12", input({ rent: blank })).amount).toBe(132);
  });

  it("falls back to this month's budget for next month's category debit", () => {
    expect(resolveDebit(DEBITS[1], "2026-12", input()).amount).toBe(13);
  });
});

it("descriptionMatches needs whole words", () => {
  expect(descriptionMatches("DD EE LIMITED", "ee")).toBe(true);
  expect(descriptionMatches("EE*MOBILE", "EE")).toBe(true);
  expect(descriptionMatches("COFFEE NERO", "EE")).toBe(false);
  expect(descriptionMatches("BANK FEES", "EE")).toBe(false);
  expect(descriptionMatches("SPOTIFY P1234", "Spotify")).toBe(true);
});

it("newDebitId stays unique", () => {
  expect(newDebitId("Apple TV+", new Set(["apple_tv"]))).toBe("apple_tv_2");
  expect(newDebitId("!!!", new Set())).toBe("debit");
});
