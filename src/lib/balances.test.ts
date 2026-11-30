import { describe, expect, it } from "vitest";
import type { BalanceValues } from "../api/balance";
import { balanceWarnings, effectiveBalance } from "./balances";

const values = (over: Partial<BalanceValues> = {}) => ({ ...over }) as BalanceValues;
const NOW = new Date("2026-11-30T12:00:00Z");

describe("balanceWarnings", () => {
  it("calls out a typed-in figure the bank disagrees with", () => {
    const w = balanceWarnings(values({ monzo: 99, monzo_manual: true }), { monzo: 2089.95, as_of: { monzo: "2026-11-30" } }, NOW);
    expect(w).toEqual(["Monzo typed in as £99, bank says £2,090"]);
  });

  it("calls out a live feed more than two days old", () => {
    const w = balanceWarnings(values(), { lloyds: 138, as_of: { lloyds: "2026-11-26", monzo: "2026-11-29" } }, NOW);
    expect(w).toEqual(["Lloyds from 26 Nov"]);
  });

  it("is quiet when a typed-in figure matches", () => {
    expect(balanceWarnings(values({ chase: 61.37, chase_manual: true }), { chase: 61.37 }, NOW)).toEqual([]);
  });
});

describe("captured balances", () => {
  it("show what was saved, never the live feed", () => {
    const values = { monzo: 1200, monzo_manual: false, captured_at: "2026-11-30T22:40:00.000Z" } as unknown as BalanceValues;
    expect(effectiveBalance("monzo", values, { monzo: 2090 }, true)).toBe(1200);
    expect(effectiveBalance("monzo", { ...values, captured_at: null }, { monzo: 2090 }, true)).toBe(2090);
  });
});
