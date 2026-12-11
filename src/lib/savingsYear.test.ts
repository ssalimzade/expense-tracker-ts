import { describe, expect, it } from "vitest";
import { isBlankRow, savingsYearRows, tracksInvestments } from "./savingsYear";
import type { SavingsRow } from "../types/savings";

const row = (month: string, starting: number, savings: number, investments = 0): SavingsRow => ({
  start_date: `${month}-01T00:00:00.000`,
  end_date: "",
  starting_balance: starting,
  home_contributions: 0,
  savings,
  adjustments: 0,
  investments,
  ending_balance: starting + savings,
  adjustment_notes: "",
});

const data = [row("2025-11", 0, 100), row("2025-12", 100, 100), row("2026-11", 200, 50, 30), row("2026-12", 250, 50)];

describe("savingsYearRows", () => {
  it("fills next year with twelve blank months carrying December's balance", () => {
    const rows = savingsYearRows(data, "2027", "2026");
    expect(rows).toHaveLength(12);
    expect(rows[0].start_date).toBe("2027-01-01T00:00:00");
    expect(rows[1].end_date).toBe("2027-02-28T00:00:00");
    expect(rows.every((r) => r.starting_balance === 300 && r.ending_balance === 300)).toBe(true);
  });

  it("keeps real rows and fills the gaps around them in this year", () => {
    const rows = savingsYearRows(data, "2026", "2026");
    expect(rows).toHaveLength(12);
    expect(rows[0].starting_balance).toBe(200); // carried from Dec 2025
    expect(rows[10]).toBe(data[2]);
    expect(rows[11]).toBe(data[3]);
  });

  it("leaves a past year as it is", () => {
    expect(savingsYearRows(data, "2025", "2026")).toEqual([data[0], data[1]]);
  });

  it("never fills months before the first saved one", () => {
    const later = [row("2026-06", 10000, 100)];
    const rows = savingsYearRows(later, "2026", "2026");
    expect(rows[0]).toBe(later[0]);
    expect(rows).toHaveLength(7); // June–December
    expect(isBlankRow(rows[0])).toBe(false);
    expect(isBlankRow(rows[1])).toBe(true);
  });

  it("a new tracker starts from nothing", () => {
    expect(savingsYearRows([], "2027", "2026")[0].starting_balance).toBe(0);
  });
});

describe("tracksInvestments", () => {
  it("past years from the first year with an investment; this year and later always", () => {
    expect(tracksInvestments(data, "2025", "2026")).toBe(false);
    expect(tracksInvestments(data, "2026", "2027")).toBe(true);
    expect(tracksInvestments([], "2026", "2026")).toBe(true);
    expect(tracksInvestments([], "2027", "2026")).toBe(true);
    expect(tracksInvestments([], "2025", "2026")).toBe(false);
  });
});
