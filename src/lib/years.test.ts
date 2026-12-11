import { describe, expect, it } from "vitest";
import { isFutureYear, monthsOfYear, selectableYears } from "./years";

const dec = new Date(2026, 11, 15);
const jan = new Date(2027, 0, 2);

describe("selectableYears", () => {
  it("offers next year in December, before anything is recorded in it", () => {
    expect(selectableYears([], dec)).toEqual(["2026", "2027"]);
  });

  it("keeps every year with data, sorted, without duplicates", () => {
    expect(selectableYears(["2025", "2026", "2026", "2025"], dec)).toEqual(["2025", "2026", "2027"]);
  });

  it("rolls forward on 1 January and keeps last year", () => {
    expect(selectableYears(["2026"], jan)).toEqual(["2026", "2027", "2028"]);
  });

  it("ignores anything that isn't a year", () => {
    expect(selectableYears(["", "20x6"], dec)).toEqual(["2026", "2027"]);
  });
});

describe("monthsOfYear / isFutureYear", () => {
  it("lists twelve months", () => {
    expect(monthsOfYear("2027")).toHaveLength(12);
    expect(monthsOfYear("2027")[0]).toBe("2027-01");
    expect(monthsOfYear("2027")[11]).toBe("2027-12");
  });

  it("only a year that hasn't started is future", () => {
    expect(isFutureYear("2027", dec)).toBe(true);
    expect(isFutureYear("2026", dec)).toBe(false);
    expect(isFutureYear("2027", jan)).toBe(false);
  });
});
