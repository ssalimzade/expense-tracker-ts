import type { RentData, RentItemDef, RentLineItem, RentMatch } from "../types/rent";

/**
 * How a rent line item resolves to money.
 *
 * Two different numbers hide behind one cell, and keeping them straight is the
 * whole point of this module:
 *
 *   bill  — what the bank actually moved. Must stay equal to the matched
 *           transaction, because Diff in bills compares it against exactly that.
 *   share — what the month really cost you: the bill minus whatever someone
 *           else covers. This is what the tab reports.
 *
 * With no contribution set the two are identical, which is every month before
 * a bill was ever split.
 */

export const blankRentItem: RentLineItem = { amount: 0, paid: false };

export const rentCell = (data: RentData, month: string, key: string): RentLineItem =>
  data.months?.[month]?.[key] ?? blankRentItem;

/**
 * The matched bank transaction, unless this month was explicitly unlinked.
 *
 * `useRent` already strips unlinked matches from `reconciled` as the data
 * arrives, so this is belt-and-braces for any caller holding raw server data.
 */
export const rentMatch = (data: RentData, month: string, key: string): RentMatch | undefined =>
  rentCell(data, month, key).unlinked ? undefined : data.reconciled?.[month]?.[key];

/** What the bill came to: matched transaction wins, then hand-entered paid, else allocation. */
export function rentBill(data: RentData, month: string, key: string): number {
  const matched = rentMatch(data, month, key)?.amount;
  if (matched != null) return matched;
  const cell = rentCell(data, month, key);
  return cell.paid ? cell.paid_amount ?? cell.amount : cell.amount;
}

/** The slice someone else covers. Never exceeds the bill, so `rentShare` can't go negative. */
export function rentContribution(data: RentData, month: string, key: string): number {
  const raw = rentCell(data, month, key).contribution ?? 0;
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return Math.min(raw, rentBill(data, month, key));
}

/** What the bill actually cost you — the number the rent tab reports throughout. */
export const rentShare = (data: RentData, month: string, key: string): number =>
  rentBill(data, month, key) - rentContribution(data, month, key);

/** Whether the item existed yet in `month` — a pot added in November has no October. */
export const rentItemStarted = (item: Pick<RentItemDef, "since">, month: string): boolean =>
  !item.since || month >= item.since;

/** Effective paid = ticked by hand, or a matching transaction exists. */
export const rentIsPaid = (data: RentData, month: string, key: string): boolean =>
  rentCell(data, month, key).paid || !!rentMatch(data, month, key);

/** A month's allocations added up — what Projections reads as its Rent row. */
export const rentAllocated = (data: RentData, month: string): number => {
  const entry = data.months?.[month];
  if (!entry) return 0;
  return data.items.reduce((sum, it) => sum + (entry[it.key]?.amount ?? 0), 0);
};

/**
 * The last month with the rent itself set, and what all its bills came to.
 * Months after it (next year, before it's filled in) are taken to cost the
 * same — Projections plans on that, and the Rent tab says so rather than
 * showing a bare £0. Keyed on the rent rather than any bill, so a month with
 * only water entered doesn't set the figure for the rest of the year.
 */
export function lastAllocatedMonth(data: RentData): { month: string; total: number } | undefined {
  const month = Object.keys(data.months ?? {})
    .filter((m) => (data.months[m]?.flat?.amount ?? 0) > 0)
    .sort()
    .pop();
  return month ? { month, total: rentAllocated(data, month) } : undefined;
}

/**
 * What Projections plans a month's rent & bills at. Up to the last month with
 * the rent set, that's the month's own allocations. After it, each bill is
 * the month's own figure where one is entered, else the last such month's —
 * so a council-tax rise typed in for April counts, and nothing reads £0 just
 * because next year isn't filled in yet.
 */
export function projectedAllocation(data: RentData, month: string): number {
  const last = lastAllocatedMonth(data);
  if (!last || month <= last.month) return rentAllocated(data, month);
  const own = data.months?.[month] ?? {};
  const prev = data.months[last.month] ?? {};
  return data.items.reduce((sum, it) => {
    const mine = own[it.key]?.amount ?? 0;
    return sum + (mine > 0 ? mine : prev[it.key]?.amount ?? 0);
  }, 0);
}
