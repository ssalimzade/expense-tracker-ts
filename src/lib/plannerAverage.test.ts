import { describe, expect, it } from "vitest";
import { recentAverage } from "./plannerAverage";
import { MAIN_CATEGORIES } from "../types/categories";

const cat = MAIN_CATEGORIES[0];

describe("recentAverage", () => {
  it("averages the twelve months before the plan month, across the new year", () => {
    const all = {
      "2025-12": { [cat]: 999 }, // 13 months before Jan 2027 — outside
      "2026-01": { [cat]: 100 },
      "2026-12": { [cat]: 300 },
      "2027-01": { [cat]: 5000 }, // the plan month itself — not its own reference
    };
    expect(recentAverage(all, "2027-01", new Date(2026, 11, 11))[cat]).toBe(200);
  });

  it("leaves out months still to come", () => {
    const all = { "2026-12": { [cat]: 300 }, "2027-01": { [cat]: 900 } };
    expect(recentAverage(all, "2027-02", new Date(2026, 11, 11))[cat]).toBe(300);
  });

  it("is empty with nothing saved before the plan month", () => {
    expect(recentAverage({ "2027-02": { [cat]: 1 } }, "2027-01")).toEqual({});
  });
});
