/**
 * The years a year-based tab offers: every year it has data for, plus this
 * year and next. Next year is always there — not only once data lands in it —
 * so it can be planned in December (or any month) before anything is recorded.
 */
export function selectableYears(dataYears: Iterable<string>, now = new Date()): string[] {
  const current = now.getFullYear();
  const years = new Set<string>([String(current), String(current + 1)]);
  for (const y of dataYears) if (/^\d{4}$/.test(y)) years.add(y);
  return [...years].sort();
}

/** "2027" → ["2027-01", …, "2027-12"]. */
export const monthsOfYear = (year: string) =>
  Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);

/** A year that hasn't started yet: nothing in it has happened, so it reads as a plan. */
export const isFutureYear = (year: string, now = new Date()) => Number(year) > now.getFullYear();
