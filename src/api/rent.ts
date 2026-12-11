import { api } from "./client";
import type { RentData, RentMonthEntry, RentPotSettlement } from "../types/rent";

/**
 * Rent items, every month's entries, and bank matches. The matches cover the
 * last twelve months through the end of next year, unless `year` asks for one
 * calendar year (an older year on the Rent tab).
 */
export const fetchRent = (year?: string) =>
  api.get<RentData>(year ? `/rent?year=${encodeURIComponent(year)}` : "/rent");

export const saveRentMonth = (month: string, entry: RentMonthEntry) =>
  api.post<RentData>("/rent", { month, entry });

export const saveRentPot = (key: string, settlements: RentPotSettlement[]) =>
  api.post<RentData>("/rent/pot", { key, settlements });

/** Add a line item, or change one — chiefly to give it a pot or take one away. */
export const saveRentItem = (item: {
  key?: string;
  label: string;
  saved: boolean;
  pot_default?: boolean;
  /** First month a brand-new item applies to; ignored for an existing one. */
  since?: string;
  delete?: boolean;
}) => api.post<RentData>("/rent/item", item);
