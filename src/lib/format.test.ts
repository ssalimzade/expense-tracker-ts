import { describe, expect, it } from "vitest";
import { londonToday, openingMonth, shiftDay } from "./format";

describe("openingMonth", () => {
  it("steps back two months within a year", () => {
    expect(openingMonth("2026-11")).toBe("2026-09");
    expect(openingMonth("2026-03")).toBe("2026-01");
  });

  it("crosses the year boundary, so January and February hide nothing", () => {
    expect(openingMonth("2026-02")).toBe("2025-12");
    expect(openingMonth("2026-01")).toBe("2025-11");
  });
});

describe("London dates", () => {
  it("reads the London day, not UTC's", () => {
    // 00:30 BST on 1 Jun is still 31 May in UTC.
    expect(londonToday(new Date("2026-05-31T23:30:00Z"))).toBe("2026-06-01");
    expect(londonToday(new Date("2026-11-30T23:30:00Z"))).toBe("2026-11-30");
  });

  it("shifts across month ends", () => {
    expect(shiftDay("2026-12-01", -2)).toBe("2026-11-29");
  });
});
