import { describe, expect, it } from "vitest";
import type { RentData } from "../types/rent";
import type { Transaction } from "../types/transaction";
import {
  billFlows,
  carryIn,
  diffInBills,
  leftToPay,
  parity,
  reviewRows,
  salaryCredits,
  dayMonth,
  signed,
  type ParityInputs,
} from "./parity";

const ITEMS: RentData["items"] = [
  { key: "flat", label: "Rent", saved: false },
  { key: "wifi", label: "Wifi", saved: false },
  { key: "energy", label: "Energy", saved: false },
];

const rent = (months: RentData["months"], reconciled: RentData["reconciled"] = {}): RentData => ({
  items: ITEMS,
  months,
  reconciled,
});

let seq = 0;
const tx = (p: Partial<Transaction> & Pick<Transaction, "amount" | "created">): Transaction => ({
  id: `t${++seq}`,
  flag_id: `f${seq}`,
  description: "X",
  currency: "GBP",
  merchant_name: null,
  status: "booked",
  source: "monzo",
  subcategory: "",
  category: "Groceries",
  notes: "",
  one_time: false,
  overridden: false,
  ...p,
});

const NOV = {
  flat: { amount: 1900, paid: false },
  wifi: { amount: 32, paid: false },
  energy: { amount: 55, paid: false },
};

const base = (over: Partial<ParityInputs> = {}): ParityInputs => ({
  month: "2026-11",
  rent: rent({ "2026-11": NOV }),
  accountsTotal: 0,
  budget: 1000,
  spent: 0,
  transactions: [],
  flexSpend: 0,
  carryInMoved: false,
  ...over,
});

describe("leftToPay", () => {
  it("adds this month's and last month's unpaid shares", () => {
    const d = rent({
      "2026-11": NOV,
      "2026-10": { energy: { amount: 50, paid: false }, wifi: { amount: 32, paid: true } },
    });
    expect(leftToPay(d, "2026-11")).toEqual({ current: 1987, previous: 50, total: 2037 });
  });

  it("counts a matched row as paid", () => {
    const d = rent({ "2026-11": NOV }, { "2026-11": { flat: { amount: 1900, date: "2026-10-29", description: "Rent" } } });
    expect(leftToPay(d, "2026-11").current).toBe(87);
  });

  it("is zero with no rent data", () => {
    expect(leftToPay(undefined, "2026-11").total).toBe(0);
  });
});

describe("diffInBills (the card)", () => {
  it("keeps the raw total beside the rounded one", () => {
    const d = rent({ "2026-11": NOV }, { "2026-11": { energy: { amount: 48.49, date: "2026-11-05", description: "E" } } });
    const r = diffInBills(d, "2026-11");
    expect(r.raw).toBeCloseTo(6.51);
    expect(r.total).toBe(7);
  });
});

describe("billFlows", () => {
  it("sorts payments by where their row sits", () => {
    const d = rent(
      { "2026-11": NOV, "2026-10": { energy: { amount: 50, paid: false } }, "2026-12": NOV, "2026-08": NOV },
      {
        "2026-11": { energy: { amount: 48.49, date: "2026-11-05", description: "E" } },
        "2026-10": { energy: { amount: 60, date: "2026-11-02", description: "E" } },
        "2026-12": { flat: { amount: 1900, date: "2026-11-29", description: "Rent" } },
        "2026-08": { wifi: { amount: 32, date: "2026-11-10", description: "W" } },
      },
    );
    const f = billFlows(d, "2026-11");
    expect(f.inside.map((l) => [l.label, +l.amount.toFixed(2)])).toEqual([
      ["Energy", 6.51],
      ["Energy (2026-10)", -10],
    ]);
    expect(f.ahead).toEqual([{ label: "Rent (2026-12)", amount: -1900 }]);
    expect(f.older).toEqual([{ label: "Wifi (2026-08)", amount: -32 }]);
  });

  it("ignores a payment dated in another month", () => {
    const d = rent({ "2026-11": NOV }, { "2026-11": { flat: { amount: 1900, date: "2026-10-29", description: "Rent" } } });
    expect(billFlows(d, "2026-11")).toEqual({ inside: [], ahead: [], older: [] });
  });

  it("reads a hand-ticked bill's paid figure", () => {
    const d = rent({ "2026-11": { ...NOV, energy: { amount: 55, paid: true, paid_amount: 0 } } });
    expect(billFlows(d, "2026-11").inside).toEqual([{ label: "Energy", amount: 55 }]);
  });
});

describe("salaryCredits", () => {
  it("takes late-month salary credits only", () => {
    const t = [
      tx({ amount: 4127.64, created: "2026-11-29T10:00:00", description: "BLOOM LP WAGES" }),
      tx({ amount: 4127.64, created: "2026-11-02T10:00:00", description: "BLOOM LP WAGES" }),
      tx({ amount: 300, created: "2026-11-29T10:00:00", description: "SOMEONE" }),
    ];
    expect(salaryCredits(t)).toHaveLength(1);
  });
});

describe("parity", () => {
  it("is ok when the accounts hold exactly what's left", () => {
    // 1000 budget, 400 spent → 600 left; accounts 600 + bills still owed 1987.
    const r = parity(base({ accountsTotal: 2587, spent: 400 }));
    expect(r.difference).toBeCloseTo(0);
    expect(r.level).toBe("ok");
  });

  it("explains an underpaid bill (green)", () => {
    const d = rent({ "2026-11": NOV }, { "2026-11": { energy: { amount: 48.49, date: "2026-11-05", description: "E" } } });
    // Energy paid: Left to Pay 1932, accounts 600 + 1932 + 6.51 saved.
    const r = parity(base({ rent: d, accountsTotal: 2538.51, spent: 400 }));
    expect(r.difference).toBeCloseTo(6.51);
    expect(r.causes.map((c) => c.id)).toEqual(["bills"]);
    expect(r.level).toBe("green");
  });

  it("flags an overpaid bill the same way, with the sign flipped", () => {
    const d = rent({ "2026-11": NOV }, { "2026-11": { energy: { amount: 65, date: "2026-11-05", description: "E" } } });
    const r = parity(base({ rent: d, accountsTotal: 2522, spent: 400 }));
    expect(r.difference).toBeCloseTo(-10);
    expect(r.unexplained).toBeCloseTo(0);
    expect(r.level).toBe("green");
  });

  it("explains payday: salary in, next month's rent out", () => {
    const d = rent(
      { "2026-11": NOV, "2026-12": NOV },
      { "2026-12": { flat: { amount: 1900, date: "2026-11-29", description: "Rent" } } },
    );
    const salary = tx({ amount: 4127.64, created: "2026-11-29T10:00:00", description: "BLOOM LP WAGES", category: "Uncategorized" });
    const r = parity(base({ rent: d, accountsTotal: 2587 + 4127.64 - 1900, spent: 400, transactions: [salary] }));
    expect(r.causes.map((c) => c.id)).toEqual(["ahead", "salary"]);
    expect(r.unexplained).toBeCloseTo(0);
    expect(r.level).toBe("green");
    // The salary is a cause, so it's not also listed for review.
    expect(r.review.rows).toEqual([]);
  });

  it("goes orange on money nothing accounts for, and lists the row", () => {
    const gift = tx({ amount: 300, created: "2026-11-17T10:00:00", description: "FRIEND", category: "Uncategorized" });
    const r = parity(base({ accountsTotal: 2887, spent: 400, transactions: [gift] }));
    expect(r.unexplained).toBeCloseTo(300);
    expect(r.level).toBe("orange");
    expect(r.review.rows.map((x) => x.description)).toEqual(["FRIEND"]);
  });

  it("stays orange when explained and unexplained parts are both present", () => {
    const d = rent({ "2026-11": NOV }, { "2026-11": { energy: { amount: 48.49, date: "2026-11-05", description: "E" } } });
    const r = parity(base({ rent: d, accountsTotal: 2538.51 + 50, spent: 400 }));
    expect(r.causes).toHaveLength(1);
    expect(r.unexplained).toBeCloseTo(50);
    expect(r.level).toBe("orange");
  });

  it("treats a gap under £1 as rounding", () => {
    const r = parity(base({ accountsTotal: 2587.6, spent: 400 }));
    expect(r.level).toBe("ok");
  });

  it("explains Flex repaid beyond the schedule", () => {
    const flex = tx({ amount: -100, created: "2026-11-01T00:00:00", description: "Flex", category: "Uncategorized" });
    const r = parity(base({ accountsTotal: 2587 - 100 + 60, spent: 400, transactions: [flex], flexSpend: 60 }));
    expect(r.causes.map((c) => [c.id, c.amount])).toEqual([["flex", -40]]);
    expect(r.level).toBe("green");
  });
});

describe("carryIn", () => {
  const prevSalary = tx({ amount: 4000, created: "2026-10-29T10:00:00", description: "BLOOM LP WAGES" });

  it("is leftover + salary − bills − budget, with rent paid ahead at its cost", () => {
    const d = rent({ "2026-11": NOV }, { "2026-11": { flat: { amount: 1900, date: "2026-10-29", description: "Rent" } } });
    const c = carryIn(base({ rent: d, prev: { remaining: 50, transactions: [prevSalary] } }));
    // 50 + 4000 − (1900 + 32 + 55) − 1000
    expect(c?.amount).toBeCloseTo(1063);
  });

  it("drops out of the causes once moved, but is still reported", () => {
    const r = parity(base({ prev: { remaining: 50, transactions: [prevSalary] }, carryInMoved: true }));
    expect(r.causes.find((c) => c.id === "carry_in")).toBeUndefined();
    expect(r.carryIn).toBeDefined();
  });

  it("is skipped while last month is still loading", () => {
    expect(carryIn(base())).toBeUndefined();
  });
});

describe("reviewRows", () => {
  it("drops transfers between your own accounts", () => {
    const t = [
      tx({ amount: -200, created: "2026-11-03T10:00:00", source: "monzo", category: "Uncategorized" }),
      tx({ amount: 200, created: "2026-11-04T10:00:00", source: "santander", category: "Uncategorized" }),
      tx({ amount: -45, created: "2026-11-03T10:00:00", description: "Pots", category: "Uncategorized" }),
    ];
    const r = reviewRows(undefined, t);
    expect(r.transferPairs).toBe(1);
    expect(r.rows.map((x) => x.amount)).toEqual([-45]);
  });

  it("skips categorised spend and bills the Rent tab matched", () => {
    const matched = tx({ amount: -32, created: "2026-11-12T10:00:00", category: "Rent & Utilities" });
    const loose = tx({ amount: -20, created: "2026-11-12T10:00:00", category: "Rent & Utilities" });
    const d = rent({ "2026-11": NOV }, { "2026-11": { wifi: { amount: 32, date: "2026-11-12", description: "W", flag_id: matched.flag_id } } });
    const r = reviewRows(d, [matched, loose, tx({ amount: -5, created: "2026-11-12T10:00:00" })]);
    expect(r.rows.map((x) => [x.amount, x.why])).toEqual([[-20, "unlinked_bill"]]);
  });
});

it("dayMonth", () => {
  expect(dayMonth("2026-11-29T10:00:00")).toBe("29 Nov");
});

it("signed uses the app's money format", () => {
  expect(signed(4128)).toBe("+£4,128.00");
  expect(signed(-6.5)).toBe("−£6.50");
});

it("keeps an early salary credit in the review list", () => {
  const early = tx({ amount: 250, created: "2026-11-12T10:00:00", description: "BLOOM LP WAGES", category: "Uncategorized" });
  expect(reviewRows(undefined, [early]).rows).toHaveLength(1);
});
