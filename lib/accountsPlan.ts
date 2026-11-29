import type { Sql } from "./db";
import { kvGet, kvSet } from "./kv";

/**
 * Two small `app_config` blobs behind the parity check and the Projections
 * "Accounts" view. Both are sanitised on the way in: they are edited from the
 * UI, and a malformed entry would otherwise break every page that reads them.
 */

type Dict = Record<string, unknown>;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const ACCOUNT_RE = /^[a-z][a-z_]{1,23}$/;

// ── Parity settings ─────────────────────────────────────────────────────────

export interface ParitySettings {
  /** Months whose opening figure has been moved out to savings/investments. */
  carry_in_moved: Record<string, boolean>;
}

export function sanitizeParitySettings(raw: unknown): ParitySettings {
  const moved: Record<string, boolean> = {};
  const src = (raw as Dict | null)?.carry_in_moved;
  if (src && typeof src === "object") {
    for (const [m, v] of Object.entries(src as Dict)) if (MONTH_RE.test(m) && v === true) moved[m] = true;
  }
  return { carry_in_moved: moved };
}

export const loadParitySettings = async (sql: Sql) =>
  sanitizeParitySettings(await kvGet<unknown>(sql, "parity_settings", {}));

export async function saveParitySettings(sql: Sql, raw: unknown) {
  const clean = sanitizeParitySettings(raw);
  await kvSet(sql, "parity_settings", clean);
  return clean;
}

// ── Direct debits ───────────────────────────────────────────────────────────

/**
 * Where a direct debit's amount comes from:
 *   rent     — follows a Rent-tab item for the month (and its paid tick);
 *   category — follows a budget category (Mobile → EE);
 *   fixed    — typed in, for subscriptions that live nowhere else.
 */
export type DebitSource =
  | { kind: "rent"; key: string }
  | { kind: "category"; name: string }
  | { kind: "fixed"; amount: number };

export interface DirectDebit {
  id: string;
  label: string;
  account: string;
  source: DebitSource;
  /** Text in the bank description that marks this month's payment as gone. */
  match?: string;
  /** Day of the month it's taken, 1–31. */
  day?: number;
}

/** BUSINESS_RULES.md — the three Lloyds ones sit on Nationwide until Lloyds is live. */
export const DEFAULT_DIRECT_DEBITS: DirectDebit[] = [
  { id: "council_tax", label: "Council Tax", account: "nationwide", source: { kind: "rent", key: "council_tax" } },
  { id: "ee", label: "EE", account: "nationwide", source: { kind: "category", name: "Mobile" }, match: "EE" },
  { id: "water", label: "Thames Water", account: "nationwide", source: { kind: "rent", key: "water" } },
  { id: "wifi", label: "Wifi", account: "santander", source: { kind: "rent", key: "wifi" } },
  { id: "energy", label: "Energy", account: "santander", source: { kind: "rent", key: "energy" } },
];

const str = (v: unknown, max: number) =>
  typeof v === "string" ? v.trim().slice(0, max) : "";

function sanitizeSource(raw: unknown): DebitSource | null {
  const s = raw as Dict | null;
  if (!s || typeof s !== "object") return null;
  if (s.kind === "rent" && str(s.key, 40)) return { kind: "rent", key: str(s.key, 40) };
  if (s.kind === "category" && str(s.name, 40)) return { kind: "category", name: str(s.name, 40) };
  if (s.kind === "fixed") {
    const amount = Number(s.amount);
    if (Number.isFinite(amount) && amount >= 0 && amount < 1e6)
      return { kind: "fixed", amount: Math.round(amount * 100) / 100 };
  }
  return null;
}

export function sanitizeDirectDebits(raw: unknown): DirectDebit[] {
  if (!Array.isArray(raw)) return [];
  const out: DirectDebit[] = [];
  const seen = new Set<string>();
  for (const r of raw.slice(0, 100)) {
    const d = r as Dict | null;
    if (!d || typeof d !== "object") continue;
    const id = str(d.id, 40);
    const label = str(d.label, 60);
    const account = str(d.account, 24);
    const source = sanitizeSource(d.source);
    if (!id || seen.has(id) || !label || !ACCOUNT_RE.test(account) || !source) continue;
    seen.add(id);
    const dd: DirectDebit = { id, label, account, source };
    const match = str(d.match, 60);
    if (match) dd.match = match;
    const day = Number(d.day);
    if (Number.isInteger(day) && day >= 1 && day <= 31) dd.day = day;
    out.push(dd);
  }
  return out;
}

/** The saved list, or the defaults until one has ever been saved. */
export async function loadDirectDebits(sql: Sql): Promise<DirectDebit[]> {
  const raw = await kvGet<unknown>(sql, "direct_debits", null);
  return raw == null ? DEFAULT_DIRECT_DEBITS : sanitizeDirectDebits(raw);
}

export async function saveDirectDebits(sql: Sql, raw: unknown) {
  const clean = sanitizeDirectDebits(raw);
  await kvSet(sql, "direct_debits", clean);
  return clean;
}
