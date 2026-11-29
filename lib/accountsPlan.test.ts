import { describe, expect, it } from "vitest";
import { DEFAULT_DIRECT_DEBITS, sanitizeDirectDebits, sanitizeParitySettings } from "./accountsPlan";

describe("sanitizeParitySettings", () => {
  it("keeps only real months set to true", () => {
    expect(
      sanitizeParitySettings({ carry_in_moved: { "2026-12": true, "2026-13": true, "2026-11": false, x: true } }),
    ).toEqual({ carry_in_moved: { "2026-12": true } });
  });

  it("survives garbage", () => {
    expect(sanitizeParitySettings(null)).toEqual({ carry_in_moved: {} });
    expect(sanitizeParitySettings("nope")).toEqual({ carry_in_moved: {} });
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
