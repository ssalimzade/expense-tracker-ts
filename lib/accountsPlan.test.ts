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
    ).toEqual({ labels: { abc123: "saved", def: "own" }, payday: { "2026-12": { rent: true } } });
  });

  it("keeps only the last 24 months of ticks", () => {
    const payday: Record<string, Record<string, boolean>> = {};
    for (let i = 1; i <= 30; i++) payday[`20${24 + Math.floor((i - 1) / 12)}-${String(((i - 1) % 12) + 1).padStart(2, "0")}`] = { x: true };
    const kept = Object.keys(sanitizeParitySettings({ payday }).payday);
    expect(kept).toHaveLength(24);
    expect(kept[0]).toBe("2024-07");
  });

  it("survives garbage", () => {
    expect(sanitizeParitySettings(null)).toEqual({ labels: {}, payday: {} });
    expect(sanitizeParitySettings("nope")).toEqual({ labels: {}, payday: {} });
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
