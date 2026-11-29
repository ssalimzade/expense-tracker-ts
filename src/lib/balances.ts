import type { AccountBalances, BalanceValues } from "../api/balance";

/** Cards whose default value is the live account balance (updated by the ingest job). */
export const AUTO_SOURCES = ["monzo", "chase", "santander", "nationwide", "amex"] as const;
export type AutoSource = (typeof AUTO_SOURCES)[number];
export const isAutoSource = (k: string): k is AutoSource => (AUTO_SOURCES as readonly string[]).includes(k);

/** Every account card that counts towards Total Balance. `savings` is Marcus. */
export const ACCOUNT_KEYS = ["savings", ...AUTO_SOURCES] as const;
export type AccountKey = (typeof ACCOUNT_KEYS)[number];

export const ACCOUNT_LABEL: Record<AccountKey, string> = {
  savings: "Marcus",
  monzo: "Monzo",
  chase: "Chase",
  santander: "Santander",
  nationwide: "Nationwide",
  amex: "AMEX",
};

/**
 * The figure a balance card shows: a manual override → the saved amount;
 * otherwise, for the current month, the live balance, falling back to the
 * saved amount. Past months only ever show what was saved.
 */
export function effectiveBalance(
  key: AccountKey,
  values: BalanceValues,
  live: AccountBalances,
  isCurrentMonth: boolean,
): number {
  if (isAutoSource(key) && isCurrentMonth && !values[`${key}_manual`]) {
    const v = live[key];
    if (typeof v === "number") return v;
  }
  return values[key] ?? 0;
}

export const accountsTotal = (values: BalanceValues, live: AccountBalances, isCurrentMonth: boolean) =>
  ACCOUNT_KEYS.reduce((s, k) => s + effectiveBalance(k, values, live, isCurrentMonth), 0);
