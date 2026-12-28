import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  categoryTotals,
  deleteMonth,
  lastLockedMonth,
  lockReason,
  syncMonth,
  SyntheticLocked,
} from "./synthetic";
import { livePaydayMonth } from "../src/lib/payday";
import type { Sql } from "./db";
import { makeTransactionId } from "./hash";
import { fakeSql, type TxFixture } from "./testSql";

const flex = (
  description: string,
  repayments: { date: string | null; amount: number | null }[],
  created = "2026-01-15T10:00:00",
): TxFixture => ({
  table: "flex_transactions",
  created,
  description,
  amount: -300,
  repayments,
});

const split = (date: string | null, amount: number | null) => ({ date, amount });

/** The repayment id: sha256("description|created"). */
const ridOf = (t: TxFixture) => makeTransactionId(t.description, t.created);

const flagsFor = async (entries: [TxFixture, string][]) => {
  const out: Record<string, unknown> = {};
  for (const [t, category] of entries) out[await ridOf(t)] = { category };
  return out;
};

const run = (
  transactions: TxFixture[],
  config: Record<string, unknown>,
  month = "2026-03",
) => categoryTotals(fakeSql({ transactions, config }), month);

describe("summing a month's repayments", () => {
  it("adds up the splits that land in the month", async () => {
    const t = flex("SOFA", [
      split("2026-03-01", -50),
      split("2026-03-15", -50),
      split("2026-04-01", -50),
    ]);
    const out = await run([t], {
      scheduled_repayment_flags: await flagsFor([[t, "Shopping"]]),
    });
    expect(out).toEqual({ Shopping: 100 });
  });

  it("groups several repayments under one category", async () => {
    const a = flex("SOFA", [split("2026-03-01", -50)], "2026-01-15T10:00:00");
    const b = flex("LAMP", [split("2026-03-02", -25)], "2026-01-16T10:00:00");
    const out = await run([a, b], {
      scheduled_repayment_flags: await flagsFor([
        [a, "Shopping"],
        [b, "Shopping"],
      ]),
    });
    expect(out).toEqual({ Shopping: 75 });
  });

  it("keeps categories apart", async () => {
    const a = flex("SOFA", [split("2026-03-01", -50)], "2026-01-15T10:00:00");
    const b = flex("DINNER", [split("2026-03-02", -25)], "2026-01-16T10:00:00");
    const out = await run([a, b], {
      scheduled_repayment_flags: await flagsFor([
        [a, "Shopping"],
        [b, "Social Life"],
      ]),
    });
    expect(out).toEqual({ Shopping: 50, "Social Life": 25 });
  });

  it("reports positive amounts and rounds to the penny", async () => {
    const t = flex("SOFA", [split("2026-03-01", -33.333), split("2026-03-02", -33.334)]);
    const out = await run([t], {
      scheduled_repayment_flags: await flagsFor([[t, "Shopping"]]),
    });
    expect(out).toEqual({ Shopping: 66.67 });
  });

  it("reads a date that carries a time as well", async () => {
    const t = flex("SOFA", [split("2026-03-01T00:00:00", -50)]);
    const out = await run([t], {
      scheduled_repayment_flags: await flagsFor([[t, "Shopping"]]),
    });
    expect(out).toEqual({ Shopping: 50 });
  });
});

describe("splits that do not count", () => {
  const only = async (repayments: { date: string | null; amount: number | null }[]) => {
    const t = flex("SOFA", repayments);
    return run([t], { scheduled_repayment_flags: await flagsFor([[t, "Shopping"]]) });
  };

  it("ignores a split in another month", async () => {
    expect(await only([split("2026-02-28", -50)])).toEqual({});
  });

  it("ignores a split with no date scheduled", async () => {
    expect(await only([split(null, -50)])).toEqual({});
  });

  it("ignores a split with no amount", async () => {
    expect(await only([split("2026-03-01", null)])).toEqual({});
  });

  it("ignores a zero split", async () => {
    expect(await only([split("2026-03-01", 0)])).toEqual({});
  });

  it("leaves a category out entirely when nothing of its lands in the month", async () => {
    expect(await only([split("2026-04-01", -50)])).toEqual({});
  });
});

describe("repayments that do not count", () => {
  it("skips the internal Flex row", async () => {
    const t = flex("Flex", [split("2026-03-01", -50)]);
    const out = await run([t], {
      scheduled_repayment_flags: await flagsFor([[t, "Shopping"]]),
    });
    expect(out).toEqual({});
  });

  it("skips a repayment the user deleted", async () => {
    const t = flex("SOFA", [split("2026-03-01", -50)]);
    const out = await run([t], {
      scheduled_repayment_flags: await flagsFor([[t, "Shopping"]]),
      deleted_repayments: [await ridOf(t)],
    });
    expect(out).toEqual({});
  });

  it("skips a repayment that was never categorised", async () => {
    const t = flex("SOFA", [split("2026-03-01", -50)]);
    expect(await run([t], {})).toEqual({});
  });

  it("deletes by repayment id, leaving its neighbours alone", async () => {
    const gone = flex("SOFA", [split("2026-03-01", -50)], "2026-01-15T10:00:00");
    const kept = flex("LAMP", [split("2026-03-02", -25)], "2026-01-16T10:00:00");
    const out = await run([gone, kept], {
      scheduled_repayment_flags: await flagsFor([
        [gone, "Shopping"],
        [kept, "Shopping"],
      ]),
      deleted_repayments: [await ridOf(gone)],
    });
    expect(out).toEqual({ Shopping: 25 });
  });
});

describe("which categories are eligible", () => {
  const withCategory = async (category: string, budgets?: Record<string, unknown>) => {
    const t = flex("SOFA", [split("2026-03-01", -50)]);
    return run([t], {
      scheduled_repayment_flags: await flagsFor([[t, category]]),
      ...(budgets ? { budgets } : {}),
    });
  };

  it("falls back to the default categories when the month has no budget", async () => {
    expect(await withCategory("Groceries")).toEqual({ Groceries: 50 });
    expect(await withCategory("Travel")).toEqual({ Travel: 50 });
  });

  it("rejects a category outside the defaults when the month has no budget", async () => {
    expect(await withCategory("Holiday")).toEqual({});
  });

  it("uses the month's own budget when it has one", async () => {
    const budgets = { "2026-03": { Holiday: 500 } };
    expect(await withCategory("Holiday", budgets)).toEqual({ Holiday: 50 });
  });

  it("rejects a default category the month's budget leaves out", async () => {
    const budgets = { "2026-03": { Holiday: 500 } };
    expect(await withCategory("Groceries", budgets)).toEqual({});
  });

  it("falls back to the defaults when the month's budget is empty", async () => {
    const budgets = { "2026-03": {} };
    expect(await withCategory("Groceries", budgets)).toEqual({ Groceries: 50 });
  });

  it("ignores another month's budget", async () => {
    const budgets = { "2026-04": { Holiday: 500 } };
    expect(await withCategory("Holiday", budgets)).toEqual({});
    expect(await withCategory("Groceries", budgets)).toEqual({ Groceries: 50 });
  });

  // Savings is money moved, not money spent — it must never reach the dashboard
  // as spend, even when the month's budget lists it.
  it("never counts Savings, budgeted or not", async () => {
    expect(await withCategory("Savings")).toEqual({});
    expect(await withCategory("Savings", { "2026-03": { Savings: 500 } })).toEqual({});
  });
});

describe("when a pushed month locks", () => {
  it("stays changeable until its 10th, then locks from the 11th", () => {
    expect(lastLockedMonth("2026-12-10")).toBe("2026-11");
    expect(lastLockedMonth("2026-12-11")).toBe("2026-12");
    expect(lastLockedMonth("2027-01-05")).toBe("2026-12");
  });

  it("follows the Payday page's live-month rule exactly", () => {
    for (const day of ["2026-01-01", "2026-01-10", "2026-01-11", "2026-12-31", "2027-03-10", "2027-03-11"]) {
      expect(lastLockedMonth(day)).toBe(livePaydayMonth(day));
    }
  });

  it("never locks a month that was never pushed", () => {
    expect(lockReason(false, "2026-11", "2026-12-28")).toBeNull();
  });

  it("locks a pushed month on 28 Dec up to December, not January", () => {
    expect(lockReason(true, "2026-11", "2026-12-28")).toMatch(/locked/);
    expect(lockReason(true, "2026-12", "2026-12-28")).toMatch(/locked/);
    expect(lockReason(true, "2027-01", "2026-12-28")).toBeNull();
  });
});

/**
 * fakeSql plus the synthetic rows in monzo_transactions: the reads, inserts
 * and deletes synthetic.ts sends, served from a map so a test can see what
 * a refused sync left behind.
 */
function withMonzo(base: Sql, monzo: Map<string, { description: string; amount: number }>): Sql {
  const query = async (text: string, params: any[] = []) => {
    if (/^SELECT .* FROM monzo_transactions WHERE id = ANY/.test(text)) {
      return (params[0] as string[])
        .filter((id) => monzo.has(id))
        .map((id) => ({ id, created_iso: "2026-12-01T00:00:00", ...monzo.get(id)! }));
    }
    if (/SELECT id FROM monzo_transactions WHERE id LIKE/.test(text)) return [...monzo.keys()].map((id) => ({ id }));
    if (/DELETE FROM monzo_transactions/.test(text)) {
      for (const id of params[0] as string[]) monzo.delete(id);
      return [];
    }
    if (/INSERT INTO monzo_transactions/.test(text)) {
      monzo.set(params[0], { description: params[2], amount: params[3] });
      return [];
    }
    return (base as any).query(text, params);
  };
  return Object.assign((...a: any[]) => (base as any)(...a), { query }) as unknown as Sql;
}

describe("syncing and removing a pushed month", () => {
  const sofa = flex("SOFA", [split("2027-01-01", -40)], "2026-12-10T10:00:00");
  let monzo: Map<string, { description: string; amount: number }>;
  let sql: Sql;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-28T12:00:00Z"));
    monzo = new Map([
      ["tx_created_000072", { description: "Other", amount: -198.96 }],
      ["tx_created_000080", { description: "Shopping", amount: -100 }],
    ]);
    sql = withMonzo(
      fakeSql({
        transactions: [sofa],
        config: {
          scheduled_repayment_flags: await flagsFor([[sofa, "Shopping"]]),
          synthetic_repayments: { "2026-12": ["tx_created_000072"], "2027-01": ["tx_created_000080"] },
        },
      }),
      monzo,
    );
  });
  afterEach(() => vi.useRealTimers());

  it("refuses to re-sync a locked month and leaves its rows alone", async () => {
    await expect(syncMonth(sql, "2026-12", { replace: true, expect: {} })).rejects.toBeInstanceOf(SyntheticLocked);
    expect(monzo.get("tx_created_000072")?.amount).toBe(-198.96);
  });

  it("refuses to remove a locked month", async () => {
    await expect(deleteMonth(sql, "2026-12")).rejects.toBeInstanceOf(SyntheticLocked);
    expect(monzo.has("tx_created_000072")).toBe(true);
  });

  it("won't replace an unlocked pushed month without a confirm", async () => {
    await expect(syncMonth(sql, "2027-01")).rejects.toThrow(/confirm/);
    expect(monzo.has("tx_created_000080")).toBe(true);
  });

  it("won't replace it when the confirmed figures are out of date", async () => {
    await expect(
      syncMonth(sql, "2027-01", { replace: true, expect: { Shopping: 100 } }),
    ).rejects.toThrow(/changed since/);
    expect(monzo.get("tx_created_000080")?.amount).toBe(-100);
  });

  it("replaces it with the figures the user confirmed", async () => {
    const out = await syncMonth(sql, "2027-01", { replace: true, expect: { Shopping: 40 } });
    expect(monzo.has("tx_created_000080")).toBe(false);
    expect(out.filter((r) => r.month === "2027-01").map((r) => [r.category, r.amount])).toEqual([["Shopping", -40]]);
  });

  it("treats a month whose rows were deleted by hand as not pushed", async () => {
    monzo.delete("tx_created_000080");
    const out = await syncMonth(sql, "2027-01");
    expect(out.filter((r) => r.month === "2027-01").map((r) => r.amount)).toEqual([-40]);
  });
});
