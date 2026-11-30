import { api } from "./client";

export interface BalanceData {
  month: string;
  savings: number;
  monzo: number;
  chase: number;
  amex: number;
  santander: number;
  lloyds: number;
  diff_in_bills: number;
  diff_in_bills_manual: boolean;
  monzo_manual: boolean;
  chase_manual: boolean;
  santander_manual: boolean;
  lloyds_manual: boolean;
  amex_manual: boolean;
  /** ISO time the month's balances were captured; null while they follow the bank. */
  captured_at?: string | null;
}

/**
 * Live account balances keyed by source (monzo/chase/santander/lloyds/amex).
 *
 * `amex` already has the pending charges folded in; `amex_pending` is that
 * adjustment on its own, so the card can explain why it differs from the
 * figure the AMEX app shows.
 */
export type AccountBalances = Partial<
  Record<"monzo" | "chase" | "santander" | "lloyds" | "amex" | "amex_pending", number>
> & {
  /** "YYYY-MM-DD" each balance is valid for, by source. */
  as_of?: Partial<Record<string, string>>;
};

export const fetchAccountBalances = () => api.get<AccountBalances>("/account-balances");

/** End-of-day balances from the daily history; `days` says which day each came from. */
export interface BalanceSnapshot {
  day: string;
  balances: Partial<Record<string, number>>;
  days: Partial<Record<string, string>>;
}

export const fetchBalanceHistory = (day: string) =>
  api.get<BalanceSnapshot>(`/account-balances/history/${encodeURIComponent(day)}`);

export type BalanceValues = Omit<BalanceData, "month">;

export const fetchBalance = (month: string) =>
  api.get<BalanceData>(`/balance/${encodeURIComponent(month)}`);

export const saveBalance = (month: string, values: BalanceValues) =>
  api.put<BalanceData>(`/balance/${encodeURIComponent(month)}`, values);
