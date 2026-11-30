import { api } from "./client";

/** Mirrors `lib/accountsPlan.ts`. */
export type ParityLabel = "extra" | "saved" | "own";

export interface ParitySettings {
  /** flag_id → how that transaction was sorted on the Budget tab's check. */
  labels: Record<string, ParityLabel>;
  /** Payday checklist ticks: month the salary is for → step id → done. */
  payday: Record<string, Record<string, boolean>>;
  /** Month pages on the Payday view ("2026-11" = end of November, planning December). */
  paydayMonths: string[];
  /** Per month the salary is for: balances typed over the bank's, and chosen top-up balances. */
  paydayEdits: Record<string, PaydayEdits>;
}

export interface PaydayEdits {
  balances?: Record<string, number>;
  targets?: Record<string, number>;
  notes?: Record<string, string>;
  formulas?: Record<string, string>;
  /** The page's own capture (separate from the Budget tab's): balances and check, frozen. */
  capture?: PaydayCapture;
}

/** The "On the 1st" check as it stood when the page was captured. */
export interface PaydayCheck {
  budget: number;
  flex: number;
  bills: number;
  billsWhy: string;
  total: number;
}

/** Capture balances on the Payday page: when, every account's balance, and the check. */
export interface PaydayCapture {
  at: string;
  balances: Record<string, number>;
  check: PaydayCheck;
}

export type DebitSource =
  | { kind: "rent"; key: string }
  | { kind: "category"; name: string }
  | { kind: "fixed"; amount: number };

export interface DirectDebit {
  id: string;
  label: string;
  account: string;
  source: DebitSource;
  match?: string;
  day?: number;
}

export const fetchParitySettings = () => api.get<ParitySettings>("/parity-settings");
export const saveParitySettings = (s: ParitySettings) => api.put<ParitySettings>("/parity-settings", s);

export const fetchDirectDebits = () => api.get<DirectDebit[]>("/direct-debits");
export const saveDirectDebits = (list: DirectDebit[]) => api.put<DirectDebit[]>("/direct-debits", list);
