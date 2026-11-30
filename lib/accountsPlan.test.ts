import { describe, expect, it } from "vitest";
import { DEFAULT_DIRECT_DEBITS, sanitizeDirectDebits, sanitizeParitySettings } from "./accountsPlan";

describe("sanitizeParitySettings", () => {
  it("keeps known labels and true ticks on real months", () => {
    expect(
      sanitizeParitySettings({
        labels: { abc123: "saved", def: "own", bad: "maybe", "no spaces": "extra" },
        payday: { "2026-12": { rent: true, amex: false, "BAD ID": true }, "2026-13": { rent: true }, "2026-11": {} },
        carry_in_moved: { "2026-11": true },
      }),
    ).toEqual({ labels: { abc123: "saved", def: "own" }, payday: { "2026-12": { rent: true } }, paydayMonths: [], paydayEdits: {} });
  });

  it("keeps real payday months, sorted and unique, and numeric edits on known-looking accounts", () => {
    expect(
      sanitizeParitySettings({
        paydayMonths: ["2026-12", "2026-11", "2026-12", "2026-13", 5],
        paydayEdits: {
          "2026-12": { balances: { monzo: 1200.456, "Bad!": 3, chase: "9" }, targets: { santander: 150 }, notes: { monzo: "  for Xmas  ", chase: "  ", lloyds: 5 }, formulas: { monzo: "600-15.5+99", chase: "alert(1)" } },
          "2026-13": { balances: { monzo: 1 } },
          "2027-01": { balances: {}, targets: { lloyds: Infinity } },
        },
      }),
    ).toMatchObject({
      paydayMonths: ["2026-11", "2026-12"],
      paydayEdits: { "2026-12": { balances: { monzo: 1200.46 }, targets: { santander: 150 }, notes: { monzo: "for Xmas" }, formulas: { monzo: "600-15.5+99" } } },
    });
  });

  it("keeps only the last 24 months of ticks", () => {
    const payday: Record<string, Record<string, boolean>> = {};
    for (let i = 1; i <= 30; i++) payday[`20${24 + Math.floor((i - 1) / 12)}-${String(((i - 1) % 12) + 1).padStart(2, "0")}`] = { x: true };
    const kept = Object.keys(sanitizeParitySettings({ payday }).payday);
    expect(kept).toHaveLength(24);
    expect(kept[0]).toBe("2024-07");
  });

  it("keeps a page capture with a real timestamp, balances and finite check figures", () => {
    const check = { budget: 1693, flex: 816.33, bills: 259, billsWhy: "EE £13", total: 1135.67 };
    const capture = { at: "2026-11-30T21:00:00.000Z", balances: { monzo: 99, chase: 61.37 }, check };
    const s = sanitizeParitySettings({
      paydayEdits: {
        "2026-12": { capture },
        "2027-01": { capture: { ...capture, at: "<script>" } },
        "2027-02": { capture: { ...capture, check: { ...check, total: "1e99" } } },
      },
    });
    expect(s.paydayEdits["2026-12"].capture).toEqual(capture);
    expect(s.paydayEdits["2027-01"]).toBeUndefined();
    expect(s.paydayEdits["2027-02"]).toBeUndefined();
  });

  it("survives garbage", () => {
    const empty = { labels: {}, payday: {}, paydayMonths: [], paydayEdits: {} };
    expect(sanitizeParitySettings(null)).toEqual(empty);
    expect(sanitizeParitySettings("nope")).toEqual(empty);
  });
});

describe("sanitizeDirectDebits", () => {
  it("passes the defaults through unchanged", () => {
    expect(sanitizeDirectDebits(DEFAULT_DIRECT_DEBITS)).toEqual(DEFAULT_DIRECT_DEBITS);
  });

  it("drops malformed rows and duplicate ids", () => {
    const out = sanitizeDirectDebits([
      { id: "a", label: "Spotify", account: "monzo", source: { kind: "fixed", amount: "11.99" }, day: 5 },
      { id: "a", label: "Dup", account: "monzo", source: { kind: "fixed", amount: 1 } },
      { id: "b", label: "Bad account", account: "Monzo!", source: { kind: "fixed", amount: 1 } },
      { id: "c", label: "Bad source", account: "monzo", source: { kind: "weird" } },
      { id: "d", label: "Negative", account: "monzo", source: { kind: "fixed", amount: -3 } },
      { id: "e", label: "Bad day", account: "chase", source: { kind: "rent", key: "wifi" }, day: 40, match: "  " },
      null,
    ]);
    expect(out).toEqual([
      { id: "a", label: "Spotify", account: "monzo", source: { kind: "fixed", amount: 11.99 }, day: 5 },
      { id: "e", label: "Bad day", account: "chase", source: { kind: "rent", key: "wifi" } },
    ]);
  });

  it("reads a non-array as empty", () => {
    expect(sanitizeDirectDebits({})).toEqual([]);
  });
});
