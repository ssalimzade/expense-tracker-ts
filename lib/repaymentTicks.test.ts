import { describe, expect, it } from "vitest";
import { sanitizeRepaymentTicks } from "./repaymentTicks";

describe("sanitizeRepaymentTicks", () => {
  it("keeps valid split keys on real dates, deduped", () => {
    expect(
      sanitizeRepaymentTicks({
        "2026-12-01": ["abc:1", "abc:1", "def_2:3", "abc:4", "no spaces:1", 7],
        "2026-12-32": ["abc:1"],
        "2026-12-02": [],
        "2026-12-03": "abc:1",
      }),
    ).toEqual({ "2026-12-01": ["abc:1", "def_2:3"] });
  });

  it("survives garbage", () => {
    expect(sanitizeRepaymentTicks(null)).toEqual({});
    expect(sanitizeRepaymentTicks(["2026-12-01"])).toEqual({});
    expect(sanitizeRepaymentTicks("nope")).toEqual({});
  });
});
