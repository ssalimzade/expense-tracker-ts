import type { AccountBalances, BalanceValues } from "../api/balance";
import { londonToday, shiftDay } from "./format";

/** Cards whose default value is the live account balance (updated by the ingest job). */
export const AUTO_SOURCES = ["monzo", "chase", "santander", "lloyds", "amex"] as const;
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
  lloyds: "Lloyds",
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
  // Captured balances are fixed: whatever was saved, whatever the bank says now.
  if (values.captured_at) return values[key] ?? 0;
  if (isAutoSource(key) && isCurrentMonth && !values[`${key}_manual`]) {
    const v = live[key];
    if (typeof v === "number") return v;
  }
  return values[key] ?? 0;
}

export const accountsTotal = (values: BalanceValues, live: AccountBalances, isCurrentMonth: boolean) =>
  ACCOUNT_KEYS.reduce((s, k) => s + effectiveBalance(k, values, live, isCurrentMonth), 0);

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dm = (iso: string) => `${Number(iso.slice(8, 10))} ${SHORT_MONTHS[Number(iso.slice(5, 7)) - 1]}`;
const pounds = (n: number) => `${n < 0 ? "−" : ""}£${Math.round(Math.abs(n)).toLocaleString("en-GB")}`;

/**
 * Balances that can't be trusted right now, in words: a live feed more than two
 * days old ("Lloyds from 26 Nov"), or a card typed in by hand that no
 * longer matches the bank ("Monzo typed in as £99, bank says £2,090"). Either
 * one quietly skews Total Balance and everything built on it.
 */
export function balanceWarnings(values: BalanceValues, live: AccountBalances, now = new Date()): string[] {
  // `as_of` days are London days, so the cutoff is too.
  const cutoff = shiftDay(londonToday(now), -2);
  const out: string[] = [];
  for (const k of AUTO_SOURCES) {
    const label = ACCOUNT_LABEL[k];
    const bank = live[k];
    if (values[`${k}_manual`]) {
      const typed = values[k] ?? 0;
      if (typeof bank === "number" && Math.abs(typed - bank) >= 1)
        out.push(`${label} typed in as ${pounds(typed)}, bank says ${pounds(bank)}`);
      continue;
    }
    const asOf = live.as_of?.[k];
    if (asOf && asOf < cutoff) out.push(`${label} from ${dm(asOf)}`);
  }
  return out;
}
