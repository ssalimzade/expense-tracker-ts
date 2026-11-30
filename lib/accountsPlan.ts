import type { Sql } from "./db";
import { kvGet, kvSet } from "./kv";

/**
 * Two small `app_config` blobs behind the parity check and the Projections
 * "Payday" view. Both are sanitised on the way in: they are edited from the
 * UI, and a malformed entry would otherwise break every page that reads them.
 */

type Dict = Record<string, unknown>;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const ACCOUNT_RE = /^[a-z][a-z_]{1,23}$/;

// ── Parity settings ─────────────────────────────────────────────────────────

/**
 * How a transaction outside the budget was sorted on the Budget tab's check:
 *   extra — money in that isn't income the budget knows (a payback, a pot
 *           emptied back into the account): it explains a surplus;
 *   saved — money out to savings, investments or a pot: it explains a shortfall;
 *   own   — one side of a move between your own counted accounts (Marcus): it
 *           cancels out, so it's left out of the sums altogether.
 */
export type ParityLabel = "extra" | "saved" | "own";
const LABELS = new Set<ParityLabel>(["extra", "saved", "own"]);

export interface ParitySettings {
  /** flag_id → how that transaction was sorted. */
  labels: Record<string, ParityLabel>;
  /** Payday checklist ticks: month the salary is for → step id → done. */
  payday: Record<string, Record<string, boolean>>;
  /** Month pages on the Payday view ("2026-11" = end of November, planning December). */
  paydayMonths: string[];
  /**
   * Per month the salary is for: balances typed over the bank's figure, and
   * the balance chosen for an account the top-ups fill (at least its minimum).
   */
  paydayEdits: Record<string, PaydayEdits>;
}

export interface PaydayEdits {
  balances?: Record<string, number>;
  targets?: Record<string, number>;
  /** account key → a note for the month. */
  notes?: Record<string, string>;
  /** account key → the sum its balance for the 1st was typed as ("600-15.5+99"). */
  formulas?: Record<string, string>;
  /** The page's own Capture balances (separate from the Budget tab's): balances and the check, frozen. */
  capture?: {
    at: string;
    balances: Record<string, number>;
    check: { budget: number; flex: number; bills: number; billsWhy: string; total: number };
  };
}

const FLAG_RE = /^[A-Za-z0-9_-]{1,128}$/;
const STEP_RE = /^[a-z0-9_:-]{1,60}$/;

/** account key → amount, finite and to the penny. */
function amounts(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Dict).slice(0, 20)) {
    const n = Number(v);
    if (ACCOUNT_RE.test(k) && typeof v === "number" && Number.isFinite(n) && Math.abs(n) < 1e7)
      out[k] = Math.round(n * 100) / 100;
  }
  return Object.keys(out).length ? out : undefined;
}

export function sanitizeParitySettings(raw: unknown): ParitySettings {
  const src = (raw ?? {}) as Dict;
  const labels: Record<string, ParityLabel> = {};
  if (src.labels && typeof src.labels === "object") {
    for (const [id, v] of Object.entries(src.labels as Dict).slice(0, 5000))
      if (FLAG_RE.test(id) && LABELS.has(v as ParityLabel)) labels[id] = v as ParityLabel;
  }
  const payday: Record<string, Record<string, boolean>> = {};
  if (src.payday && typeof src.payday === "object") {
    // The last two years is plenty; older ticks are history nobody reads.
    const months = Object.keys(src.payday as Dict).filter((m) => MONTH_RE.test(m)).sort().slice(-24);
    for (const m of months) {
      const steps = (src.payday as Dict)[m];
      if (!steps || typeof steps !== "object") continue;
      const out: Record<string, boolean> = {};
      for (const [id, v] of Object.entries(steps as Dict).slice(0, 100)) if (STEP_RE.test(id) && v === true) out[id] = true;
      if (Object.keys(out).length) payday[m] = out;
    }
  }
  const paydayMonths = Array.isArray(src.paydayMonths)
    ? [...new Set(src.paydayMonths.filter((m): m is string => typeof m === "string" && MONTH_RE.test(m)))].sort().slice(-36)
    : [];
  const paydayEdits: Record<string, PaydayEdits> = {};
  if (src.paydayEdits && typeof src.paydayEdits === "object") {
    const months = Object.keys(src.paydayEdits as Dict).filter((m) => MONTH_RE.test(m)).sort().slice(-24);
    for (const m of months) {
      const e = (src.paydayEdits as Dict)[m] as Dict | null;
      if (!e || typeof e !== "object") continue;
      const out: PaydayEdits = {};
      const balances = amounts(e.balances);
      const targets = amounts(e.targets);
      if (balances) out.balances = balances;
      if (targets) out.targets = targets;
      if (e.notes && typeof e.notes === "object") {
        const notes: Record<string, string> = {};
        for (const [k, v] of Object.entries(e.notes as Dict).slice(0, 20)) {
          const t = typeof v === "string" ? v.trim().slice(0, 200) : "";
          if (ACCOUNT_RE.test(k) && t) notes[k] = t;
        }
        if (Object.keys(notes).length) out.notes = notes;
      }
      if (e.formulas && typeof e.formulas === "object") {
        const formulas: Record<string, string> = {};
        for (const [k, v] of Object.entries(e.formulas as Dict).slice(0, 20)) {
          const t = typeof v === "string" ? v.trim() : "";
          if (ACCOUNT_RE.test(k) && /^[0-9.+\-*/()£, −–×÷]{1,120}$/.test(t)) formulas[k] = t;
        }
        if (Object.keys(formulas).length) out.formulas = formulas;
      }
      const cap = e.capture as Dict | null | undefined;
      const c = cap?.check as Dict | null | undefined;
      if (cap && typeof cap === "object" && typeof cap.at === "string" && /^[0-9T:.\-+Z]{10,40}$/.test(cap.at) && c && typeof c === "object") {
        const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e7 ? Math.round(v * 100) / 100 : null);
        const [budget, flex, bills, total] = [c.budget, c.flex, c.bills, c.total].map(num);
        if (budget != null && flex != null && bills != null && total != null)
          out.capture = {
            at: cap.at,
            balances: amounts(cap.balances) ?? {},
            check: { budget, flex, bills, total, billsWhy: typeof c.billsWhy === "string" ? c.billsWhy.slice(0, 300) : "" },
          };
      }
      if (Object.keys(out).length) paydayEdits[m] = out;
    }
  }
  return { labels, payday, paydayMonths, paydayEdits };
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

/** BUSINESS_RULES.md, "Direct debits". */
export const DEFAULT_DIRECT_DEBITS: DirectDebit[] = [
  { id: "council_tax", label: "Council Tax", account: "lloyds", source: { kind: "rent", key: "council_tax" } },
  { id: "ee", label: "EE", account: "lloyds", source: { kind: "category", name: "Mobile" }, match: "EE" },
  { id: "water", label: "Thames Water", account: "lloyds", source: { kind: "rent", key: "water" } },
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
