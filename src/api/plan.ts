import { api } from "./client";

/** Mirrors `lib/accountsPlan.ts`. */
export type ParityLabel = "extra" | "saved" | "own";

export interface ParitySettings {
  /** flag_id → how that transaction was sorted on the Budget tab's check. */
  labels: Record<string, ParityLabel>;
  /** Payday checklist ticks: month the salary is for → step id → done. */
  payday: Record<string, Record<string, boolean>>;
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
