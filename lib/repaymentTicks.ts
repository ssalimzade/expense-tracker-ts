import type { Sql } from "./db";
import { kvGet, kvSet } from "./kv";

/**
 * Ticks from the Repayments tab's "Due <date>" popup: due date → the splits
 * ticked off on it, each as `<repayment id>:<split 1|2|3>`. A visual checklist
 * only — it changes no sums. Sanitised on the way in, like the other UI blobs.
 */
export type RepaymentTicks = Record<string, string[]>;

const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const KEY_RE = /^[A-Za-z0-9_-]{1,128}:[123]$/;

export function sanitizeRepaymentTicks(raw: unknown): RepaymentTicks {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: RepaymentTicks = {};
  // A year of due dates is plenty; older ticks are history nobody reads.
  const dates = Object.keys(raw).filter((d) => DATE_RE.test(d)).sort().slice(-366);
  for (const d of dates) {
    const keys = (raw as Record<string, unknown>)[d];
    if (!Array.isArray(keys)) continue;
    const clean = [...new Set(keys.filter((k): k is string => typeof k === "string" && KEY_RE.test(k)))].slice(0, 500);
    if (clean.length) out[d] = clean;
  }
  return out;
}

export const loadRepaymentTicks = async (sql: Sql) =>
  sanitizeRepaymentTicks(await kvGet<unknown>(sql, "repayment_ticks", {}));

export async function saveRepaymentTicks(sql: Sql, raw: unknown) {
  const clean = sanitizeRepaymentTicks(raw);
  await kvSet(sql, "repayment_ticks", clean);
  return clean;
}
