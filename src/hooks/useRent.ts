import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchRent, saveRentItem, saveRentMonth, saveRentPot } from "../api/rent";
import { addMonths } from "../lib/savingsGoal";
import { toMonthKey } from "../lib/format";
import type { RentData, RentMonthEntry, RentPotSettlement, RentReconciled } from "../types/rent";

/**
 * Drop the matches the user has unlinked. `reconciled` is recomputed from the
 * bank tables on every fetch and never stores the override, so it has to be
 * applied here — once, on the way in, rather than in each of the half-dozen
 * places that read a match. Everything downstream then agrees by construction.
 */
function applyUnlinked(data: RentData): RentData {
  const reconciled = data.reconciled;
  if (!reconciled) return data;
  let next: RentReconciled | undefined;
  const removed: RentReconciled = {};
  for (const [month, matches] of Object.entries(reconciled)) {
    for (const [key, match] of Object.entries(matches)) {
      if (!data.months?.[month]?.[key]?.unlinked) continue;
      // Copy lazily: months with nothing unlinked keep their original object.
      next ??= { ...reconciled };
      const { [key]: _dropped, ...rest } = next[month];
      next[month] = rest;
      (removed[month] ??= {})[key] = match;
    }
  }
  return next ? { ...data, reconciled: next, unlinked_matches: removed } : data;
}

/**
 * Whether the server's default window (the last twelve months through the end
 * of next year) matches every row of `year` — if not, ask for the year itself.
 */
export const yearInDefaultWindow = (year: string, now = new Date()) =>
  `${year}-01` >= addMonths(toMonthKey(now), -12) && Number(year) <= now.getFullYear() + 1;

/**
 * Rent items, every month's entries, and bank matches. Every view shares the
 * default window's cache; only an older year on the Rent tab, passed as
 * `year`, fetches a calendar year of matches of its own.
 */
export function useRent(year?: string) {
  const own = year !== undefined && !yearInDefaultWindow(year) ? year : undefined;
  return useQuery({
    queryKey: own ? ["rent", own] : ["rent"],
    queryFn: () => fetchRent(own),
    select: applyUnlinked,
    // Switching to an older year keeps the last view on screen until it lands.
    placeholderData: keepPreviousData,
  });
}

export function useSaveRentMonth() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ month, entry }: { month: string; entry: RentMonthEntry }) =>
      saveRentMonth(month, entry),
    meta: { success: "Rent saved", error: "Couldn't save rent" },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["rent"] }),
  });
}

export function useSaveRentItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: saveRentItem,
    meta: { success: "Pot saved", error: "Couldn't save pot" },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["rent"] }),
  });
}

export function useSaveRentPot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ key, settlements }: { key: string; settlements: RentPotSettlement[] }) =>
      saveRentPot(key, settlements),
    meta: { success: "Pot updated", error: "Couldn't update pot" },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["rent"] }),
  });
}
