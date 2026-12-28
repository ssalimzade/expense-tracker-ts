import { describe, expect, it } from "vitest";
import type { SavingsRow } from "../types/savings";
import { addMonths, averageSaved, balanceNow, firstSavingMonth, goalOutlook, goalTiming, monthlyFor, monthsBetween, monthsToGoal, reachMonth, spanLabel } from "./savingsGoal";

const row = (month: string, savings: number, ending: number): SavingsRow => ({
  start_date: `${month}-01`,
  end_date: `${month}-28`,
  starting_balance: 0,
  home_contributions: 0,
  savings,
  adjustments: 0,
  investments: 0,
  ending_balance: ending,
  adjustment_notes: "",
});

describe("month arithmetic", () => {
  it("adds across a year end", () => {
    expect(addMonths("2026-11", 2)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
  });

  it("counts months between", () => {
    expect(monthsBetween("2026-11", "2027-12")).toBe(13);
    expect(monthsBetween("2026-11", "2026-11")).toBe(0);
    expect(monthsBetween("2026-11", "2026-09")).toBe(-2);
  });
});

describe("monthsToGoal", () => {
  it("rounds a part month up", () => {
    expect(monthsToGoal(17_600, 1_500)).toBe(12);
    expect(monthsToGoal(18_000, 1_500)).toBe(12);
  });

  it("is 0 once the goal is reached", () => {
    expect(monthsToGoal(0, 500)).toBe(0);
    expect(monthsToGoal(-200, 500)).toBe(0);
  });

  it("never gets there on nothing a month", () => {
    expect(monthsToGoal(1_000, 0)).toBe(Infinity);
  });

  it("doesn't tip into an extra month on float error", () => {
    expect(monthsToGoal(1_000, 1_000 / 3)).toBe(3);
  });
});

describe("monthlyFor", () => {
  it("rounds up to the pound so the goal is met in time", () => {
    expect(monthlyFor(17_600, 13)).toBe(1_354);
    expect(monthsToGoal(17_600, monthlyFor(17_600, 13))).toBe(13);
  });

  it("asks for everything at once when there's no time left", () => {
    expect(monthlyFor(5_000, 0)).toBe(5_000);
  });
});

describe("balanceNow", () => {
  const rows = [row("2026-09", 1_000, 30_000), row("2026-10", 1_000, 31_000), row("2026-11", 1_000, 32_000), row("2026-12", 1_000, 33_000)];

  it("is this month's ending balance", () => {
    expect(balanceNow(rows, "2026-11")).toBe(32_000);
  });

  it("falls back to the latest month before it", () => {
    expect(balanceNow(rows.slice(0, 2), "2026-11")).toBe(31_000);
  });

  it("is 0 with no months yet", () => {
    expect(balanceNow([], "2026-11")).toBe(0);
  });
});

describe("averageSaved", () => {
  it("averages up to this month, ignoring planned months", () => {
    const rows = [row("2026-10", 1_000, 0), row("2026-11", 2_000, 0), row("2026-12", 9_000, 0)];
    expect(averageSaved(rows, "2026-11")).toBe(1_500);
  });

  it("only looks back over the window", () => {
    const rows = [row("2025-10", 9_000, 0), row("2026-11", 1_000, 0)];
    expect(averageSaved(rows, "2026-11", 12)).toBe(1_000);
  });

  it("is null with nothing to average", () => {
    expect(averageSaved([], "2026-11")).toBeNull();
  });
});

describe("firstSavingMonth", () => {
  it("is next month unless the start is later", () => {
    expect(firstSavingMonth({ start: null }, "2026-11")).toBe("2026-12");
    expect(firstSavingMonth({ start: "2027-03" }, "2026-11")).toBe("2027-03");
    expect(firstSavingMonth({ start: "2026-05" }, "2026-11")).toBe("2026-12");
  });

  it("reaches the goal in the last month of saving", () => {
    expect(reachMonth("2026-12", 1)).toBe("2026-12");
    expect(reachMonth("2026-12", 14)).toBe("2028-01");
  });
});

describe("spanLabel", () => {
  it("reads naturally", () => {
    expect(spanLabel(1)).toBe("1 month");
    expect(spanLabel(8)).toBe("8 months");
    expect(spanLabel(12)).toBe("1 year");
    expect(spanLabel(27)).toBe("2 years 3 months");
  });
});

describe("goalOutlook", () => {
  const goal = { id: "g", name: "Deposit", target: 21_600, start: null, deadline: null, saved: null, monthly: 800 };

  it("says what is left and the plan for it", () => {
    expect(goalOutlook(goal, 10_681, "2026-11")).toMatchObject({ remaining: 10_919, plan: 800, first: "2026-12" });
  });

  it("flags a deadline before the start, this month, or gone", () => {
    expect(goalOutlook({ ...goal, start: "2027-06", deadline: "2027-03" }, 0, "2026-11").deadlineState).toBe("beforeStart");
    expect(goalOutlook({ ...goal, deadline: "2026-11" }, 0, "2026-11").deadlineState).toBe("now");
    expect(goalOutlook({ ...goal, deadline: "2026-10" }, 0, "2026-11").deadlineState).toBe("passed");
    expect(goalOutlook({ ...goal, deadline: "2026-12" }, 0, "2026-11").deadlineState).toBe("ok");
  });

  it("counts as reached once it shows as reached", () => {
    expect(goalOutlook(goal, 21_599.6, "2026-11")).toMatchObject({ remaining: 0, pct: 100 });
  });

  it("treats a £0 plan as none and caps progress at 100%", () => {
    expect(goalOutlook({ ...goal, monthly: 0 }, 30_000, "2026-11")).toMatchObject({ remaining: 0, pct: 100, plan: null });
  });
});

describe("goalTiming, fixed", () => {
  const goal = { id: "g", name: "Deposit", target: 21_600, start: null, deadline: null, saved: null, monthly: 800 };
  const at = (g: Partial<typeof goal> | { start: string }) => goalTiming({ ...goal, ...g }, [row("2026-12", 5_000, 15_681)], 10_681, "2026-11", "fixed");

  it("times the goal on the amount alone, whatever is planned", () => {
    expect(at({})).toMatchObject({ planned: null, coveredIn: null, gaps: false, since: "2026-12", from: "2026-12" });
    expect(at({}).reachOn(800)).toEqual({ month: "2028-01", months: 14 });
  });

  it("works out what a deadline needs", () => {
    expect(at({}).neededBy("2027-12")).toBe(840);
    expect(at({}).neededBy("2026-11")).toBeNull();
  });

  it("counts from a later start", () => {
    expect(at({ start: "2027-01" }).neededBy("2027-12")).toBe(910);
    expect(at({ start: "2027-01" }).reachOn(800)).toEqual({ month: "2028-02", months: 14 });
  });

  it("names no month over 100 years away, but still counts them", () => {
    expect(at({}).reachOn(1)).toEqual({ month: null, months: 10_919 });
    expect(at({}).reachOn(0).month).toBeNull();
  });

  it("turns a number of months into an amount", () => {
    expect(at({}).monthlyOver(13)).toEqual({ monthly: 840, months: 13 });
    expect(at({}).reachOn(840).months).toBe(13);
  });
});

describe("goalTiming, planned", () => {
  const goal = { id: "g", name: "Costs", target: 5_000, start: null, deadline: null, saved: null, monthly: 800 };
  const rows = [row("2026-12", 30, 1_000), row("2027-01", 200, 1_200), row("2027-02", 3_000, 4_200), row("2027-03", 800, 5_000), row("2027-04", 800, 5_800)];
  const plan = (g: object, saved = 1_000, r = rows) => goalTiming({ ...goal, ...g }, r, saved, "2026-12", "planned");

  it("is covered by the plan in the first month that gets there, in any order", () => {
    expect(plan({})).toMatchObject({ coveredIn: "2027-03", since: "2027-01", gaps: false });
    expect(plan({}, 1_000, [...rows].reverse()).coveredIn).toBe("2027-03");
    expect(plan({}).reachOn(800)).toEqual({ month: "2027-03", months: 3 });
  });

  it("follows the whole balance, even before the goal's start", () => {
    expect(plan({ start: "2027-03" })).toMatchObject({ coveredIn: "2027-03", since: "2027-01" });
  });

  it("hands over to the fixed amount after the last planned month", () => {
    const t = plan({ target: 9_000 });
    expect(t).toMatchObject({ coveredIn: null, alone: null, from: "2027-05", gaps: false });
    expect(t.leftAt("2027-04")).toBe(3_200);
    expect(t.reachOn(800)).toEqual({ month: "2027-08", months: 8 });
    expect(t.neededBy("2027-06")).toBe(1_600);
    // Every month up to March is planned, so no fixed amount can help by then.
    expect(t.neededBy("2027-03")).toBeNull();
  });

  it("waits for the goal's start if that's later", () => {
    expect(plan({ target: 9_000, start: "2027-09" }).reachOn(800)).toEqual({ month: "2027-12", months: 12 });
  });

  it("fills months with nothing entered, so a far-off plan can't hold it back", () => {
    const bonus = [row("2027-12", 2_000, 3_000)];
    const t = plan({ target: 10_000 }, 1_000, bonus);
    expect(t).toMatchObject({ since: "2027-01", gaps: true, coveredIn: null });
    expect(t.reachOn(800)).toEqual({ month: "2027-12", months: 12 });
    expect(t.neededBy("2027-06")).toBe(1_500);
    // Reached before the bonus: the plan is never slower than the fixed amount alone.
    expect(plan({ target: 3_000 }, 1_000, bonus).reachOn(200)).toEqual({ month: "2027-10", months: 10 });
    expect(plan({ target: 3_000 }, 1_000, bonus)).toMatchObject({ alone: "2027-12", coveredIn: null });
  });

  it("fills £0 months too, as Months can't say whether £0 was meant", () => {
    const homeOnly = [row("2027-01", 0, 1_000), row("2027-02", 0, 1_000), row("2027-12", 100, 1_100)];
    const t = plan({ target: 3_000 }, 1_000, homeOnly);
    expect(t).toMatchObject({ gaps: true, since: "2027-01" });
    expect(t.reachOn(500)).toEqual({ month: "2027-04", months: 4 });
  });

  it("still counts a month whose savings and withdrawal cancel out", () => {
    const even = [row("2027-01", 500, 1_500), { ...row("2027-02", 500, 1_500), adjustments: -500 }];
    const t = plan({ target: 3_000 }, 1_000, even);
    expect(t.from).toBe("2027-03");
    expect(t.reachOn(500)).toEqual({ month: "2027-05", months: 5 });
  });

  it("starts from the opening balance when the first month is still to come", () => {
    const seed = [{ ...row("2027-01", 1_000, 6_000), starting_balance: 5_000 }];
    expect(plan({ target: 6_000 }, 0, seed).coveredIn).toBe("2027-01");
  });

  it("counts as there once it gets there, even if money is planned to come out later", () => {
    const dip = [row("2027-01", 2_000, 3_000), row("2027-02", 500, 3_500), { ...row("2027-05", 0, 2_000), adjustments: -1_500 }];
    const t = plan({ target: 3_000 }, 1_000, dip);
    expect(t.coveredIn).toBe("2027-01");
    expect(t.shortBy("2027-06")).toBe(0);
    expect(t.neededBy("2027-06")).toBeNull();
  });

  it("asks the least that gets there at any point before the deadline", () => {
    const dip = [row("2027-02", 1_500, 2_500), { ...row("2027-04", 0, 500), adjustments: -2_000 }];
    const t = plan({ target: 3_000 }, 1_000, dip);
    expect(t.neededBy("2027-04")).toBe(250);
    expect(t.reachOn(250)).toEqual({ month: "2027-03", months: 3 });
  });

  it("counts planned adjustments and money taken out, for the whole balance only", () => {
    const out = [{ ...row("2027-01", 0, -1_000), adjustments: -2_000 }, { ...row("2027-02", 0, 9_000), adjustments: 10_000 }];
    expect(plan({}, 1_000, out)).toMatchObject({ coveredIn: "2027-02" });
    expect(plan({}, 1_000, out).leftAt("2027-01")).toBe(6_000);
    expect(plan({ saved: 1_000 }, 1_000, out).planned).toBeNull();
  });

  it("adds savings to a goal's own amount, from its start", () => {
    expect(plan({ saved: 500, target: 4_000 }, 500).coveredIn).toBe("2027-03");
    expect(plan({ saved: 500, target: 4_000, start: "2027-03" }, 500).leftAt("2027-04")).toBe(1_900);
  });

  it("compares in whole pounds, so it never shows the target and falls short of it", () => {
    expect(plan({}, 999.6, [row("2027-01", 4_000, 4_999.6)]).coveredIn).toBe("2027-01");
  });

  it("only changes the fixed months when a time is typed", () => {
    const t = plan({ target: 9_000 });
    expect(t.monthlyOver(6)).toEqual({ monthly: 1_600, months: 6 });
    // The first four are planned, so the fifth is the soonest.
    expect(t.monthlyOver(2)).toEqual({ monthly: 3_200, months: 5 });
  });

  it("never takes longer than the planned savings alone", () => {
    const t = plan({ target: 3_000 }, 1_000, [row("2027-12", 2_000, 3_000)]);
    expect(t.monthlyOver(20)).toEqual({ monthly: 1, months: 12 });
    expect(t.reachOn(1)).toEqual({ month: "2027-12", months: 12 });
  });

  it("is the same as fixed with nothing planned", () => {
    const none = [...rows.slice(0, 1), row("2027-01", 0, 1_000)];
    expect(plan({}, 1_000, none)).toMatchObject({ planned: null, coveredIn: null, since: "2027-01" });
    expect(plan({}, 1_000, none).reachOn(800)).toEqual(goalTiming(goal, none, 1_000, "2026-12", "fixed").reachOn(800));
  });
});
