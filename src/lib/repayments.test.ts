import { describe, expect, it } from "vitest";
import { flexByCategory } from "./repayments";
import type { Repayment } from "../types/repayment";

const rep = (category: string, splits: [string, number][], description = "AMAZON"): Repayment => ({
  id: category + description,
  flex_id: category + description,
  created: "2026-11-20T10:00:00",
  description,
  amount: -splits.reduce((s, [, a]) => s + a, 0),
  category,
  notes: "",
  refunded: false,
  repayment_1_date: splits[0]?.[0] ?? null,
  repayment_1_amount: splits[0]?.[1] ?? null,
  repayment_2_date: splits[1]?.[0] ?? null,
  repayment_2_amount: splits[1]?.[1] ?? null,
  repayment_3_date: splits[2]?.[0] ?? null,
  repayment_3_amount: splits[2]?.[1] ?? null,
});

describe("flexByCategory", () => {
  it("sums the month's splits per category, biggest first, leaving out Uncategorized and other months", () => {
    const out = flexByCategory(
      [
        rep("Shopping", [["2026-12-20", 30], ["2027-01-20", 30]]),
        rep("Shopping", [["2027-01-05", 15]], "ARGOS"),
        rep("Travel", [["2027-01-10", 120]]),
        rep("", [["2027-01-10", 99]]), // Uncategorized
        rep("Travel", [["2027-01-10", 500]], "Flex"), // the internal Flex entry
      ],
      "2027-01",
    );
    expect(out).toEqual([
      { category: "Travel", amount: 120 },
      { category: "Shopping", amount: 45 },
    ]);
  });
});
