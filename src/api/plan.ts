import { api } from "./client";

/** Mirrors `lib/accountsPlan.ts`. */
export interface ParitySettings {
  carry_in_moved: Record<string, boolean>;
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
