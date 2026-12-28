import type { Sql } from "./db";
import { kvGet, kvSet } from "./kv";
import { makeTransactionId } from "./hash";
import { fetchFlexRows } from "./transactions";
import { loadRepaymentFlags, loadDeletedRepayments } from "./config";

// Port of services/synthetic_repayments.py — synthetic Monzo rows that make Flex
// repayments show up as monthly spend on the dashboard.

type Row = Record<string, any>;
const MANUAL_ID_PREFIX = "tx_created_";
const DEFAULT_BUDGET_CATEGORIES = [
  "Groceries", "Lunch", "Social Life", "Shopping", "Sports",
  "Transport", "Mobile", "Barber", "Other", "Travel",
];
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const round2 = (n: number) => Math.round(n * 100) / 100;

// isoformat of created (second precision here — synthetic rows are dated the 1st).
const ISO_CREATED =
  `CASE WHEN to_char(created,'US')='000000' ` +
  `THEN to_char(created,'YYYY-MM-DD"T"HH24:MI:SS') ` +
  `ELSE to_char(created,'YYYY-MM-DD"T"HH24:MI:SS.US') END`;

const loadMarker = (sql: Sql) => kvGet<Record<string, string[]>>(sql, "synthetic_repayments", {});
const saveMarker = (sql: Sql, m: Record<string, string[]>) => kvSet(sql, "synthetic_repayments", m);

async function budgetCategories(sql: Sql, month: string): Promise<Set<string>> {
  const budgets = await kvGet<Record<string, any>>(sql, "budgets", {});
  const b = budgets[month];
  const keys = b && Object.keys(b).length ? Object.keys(b) : DEFAULT_BUDGET_CATEGORIES;
  return new Set(keys.filter((k) => k !== "Savings"));
}

async function getMaxManualSeq(sql: Sql): Promise<number> {
  const rows = await sql.query(
    `SELECT id FROM monzo_transactions WHERE id LIKE '${MANUAL_ID_PREFIX}%'`,
    [],
  );
  let max = 0;
  for (const r of rows) {
    const suffix = String(r.id).replace(MANUAL_ID_PREFIX, "");
    if (/^\d+$/.test(suffix)) max = Math.max(max, parseInt(suffix, 10));
  }
  return max;
}

async function getMonzoByIds(sql: Sql, ids: string[]): Promise<Row[]> {
  if (!ids.length) return [];
  return sql.query(
    `SELECT id, ${ISO_CREATED} AS created_iso, description, amount ` +
      `FROM monzo_transactions WHERE id = ANY($1)`,
    [ids],
  );
}

async function deleteMonzoByIds(sql: Sql, ids: string[]): Promise<void> {
  if (!ids.length) return;
  await sql.query(`DELETE FROM monzo_transactions WHERE id = ANY($1)`, [ids]);
}

export async function categoryTotals(sql: Sql, month: string): Promise<Record<string, number>> {
  const flags = await loadRepaymentFlags(sql);
  const deleted = new Set(await loadDeletedRepayments(sql));
  const eligible = await budgetCategories(sql, month);

  const totals: Record<string, number> = {};
  for (const t of await fetchFlexRows(sql)) {
    if (t.description === "Flex") continue;
    const rid = await makeTransactionId(t.description ?? "", t.created_iso ?? "");
    if (deleted.has(rid)) continue;
    const category = flags[rid]?.category ?? "";
    if (!eligible.has(category)) continue;
    const splits: [any, any][] = [
      [t.r1d, t.r1a],
      [t.r2d, t.r2a],
      [t.r3d, t.r3a],
    ];
    for (const [date, amount] of splits) {
      if (!date || !amount) continue;
      if (String(date).slice(0, 7) !== month) continue;
      totals[category] = (totals[category] ?? 0) + Math.abs(amount);
    }
  }
  const out: Record<string, number> = {};
  for (const [c, v] of Object.entries(totals)) if (v) out[c] = round2(v);
  return out;
}

export async function listSynthetic(sql: Sql): Promise<Row[]> {
  const marker = await loadMarker(sql);
  const idToMonth: Record<string, string> = {};
  for (const [month, ids] of Object.entries(marker)) for (const rid of ids) idToMonth[rid] = month;
  const rows = await getMonzoByIds(sql, Object.keys(idToMonth));
  const out = rows.map((r) => ({
    id: r.id,
    month: idToMonth[r.id],
    created: r.created_iso,
    category: r.description,
    amount: r.amount,
  }));
  out.sort((a, b) => cmp(a.month ?? "", b.month ?? "") || cmp(a.category ?? "", b.category ?? ""));
  return out;
}

/** Refused because the month's pushed rows are protected; the message says why. */
export class SyntheticLocked extends Error {}

const LONDON_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/London",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Today's YYYY-MM-DD where the user lives. */
export const londonToday = (now = new Date()): string => LONDON_DAY.format(now);

/** Today's YYYY-MM where the user lives. */
export const currentMonth = (now = new Date()): string => londonToday(now).slice(0, 7);

const prevMonth = (month: string): string => {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
};

/**
 * The latest month whose pushed figures are locked on `today` (YYYY-MM-DD).
 * A month can be changed until its 10th; from the 11th it's the live payday
 * month and its figures are what the budget runs on. The same day rule as
 * `livePaydayMonth` in src/lib/payday.ts (a test keeps the two in step).
 */
export const lastLockedMonth = (today: string): string =>
  Number(today.slice(8, 10)) <= 10 ? prevMonth(today.slice(0, 7)) : today.slice(0, 7);

/** Why a pushed month can't be replaced or removed on `today`, or null when it can. */
export function lockReason(pushed: boolean, month: string, today = londonToday()): string | null {
  if (!pushed) return null;
  if (month <= lastLockedMonth(today)) {
    return `${month}'s pushed figures are locked: a month can only be changed until its 10th`;
  }
  return null;
}

/** The ids a month was pushed as that still exist (a hand-deleted row doesn't count). */
async function pushedIds(sql: Sql, marker: Record<string, string[]>, month: string): Promise<string[]> {
  const ids = marker[month] ?? [];
  if (!ids.length) return [];
  return (await getMonzoByIds(sql, ids)).map((r) => String(r.id));
}

const sameTotals = (a: Record<string, number>, b: Record<string, number>): boolean => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((k) => Math.abs((a[k] ?? 0) - (b[k] ?? 0)) < 0.005);
};

/**
 * Push a month's synthetic rows from its repayment totals as they stand now.
 *
 * A month already pushed is protected (SyntheticLocked): it's only replaced
 * with `replace` set, while it isn't locked (until its 10th), and when
 * `expect` (the totals the user confirmed) still matches what would be
 * pushed, so nothing is written that the user didn't see.
 */
export async function syncMonth(
  sql: Sql,
  month: string,
  opts: { replace?: boolean; expect?: Record<string, number> } = {},
): Promise<Row[]> {
  const marker = await loadMarker(sql);
  const pushed = (await pushedIds(sql, marker, month)).length > 0;
  const totals = await categoryTotals(sql, month);

  if (pushed) {
    const locked = lockReason(true, month);
    if (locked) throw new SyntheticLocked(locked);
    if (!opts.replace) throw new SyntheticLocked(`${month} is already pushed: confirm replacing its figures`);
    if (!opts.expect || !sameTotals(opts.expect, totals)) {
      throw new SyntheticLocked(`${month}'s repayments changed since you checked: review the figures again`);
    }
  }
  if (month in marker) {
    await deleteMonzoByIds(sql, marker[month]);
    delete marker[month];
  }

  const created = `${month}-01 00:00:00`;
  const pulledAt = new Date().toISOString().replace("T", " ").replace("Z", "");
  let seq = await getMaxManualSeq(sql);

  const ids: string[] = [];
  const entries = Object.entries(totals).sort((a, b) => cmp(a[0], b[0]));
  for (const [category, total] of entries) {
    seq += 1;
    const id = `${MANUAL_ID_PREFIX}${String(seq).padStart(6, "0")}`;
    await sql.query(
      `INSERT INTO monzo_transactions ` +
        `(id, created, description, amount, currency, merchant_name, status, pulled_at, source) ` +
        `VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [id, created, category, -Math.abs(total), "GBP", "manual", "booked", pulledAt, "monzo"],
    );
    ids.push(id);
  }

  // A month that pushed nothing is left unmarked: recording it would read as
  // "already done" and stop the month from ever being pushed once repayments
  // for it are categorised.
  if (ids.length) marker[month] = ids;
  await saveMarker(sql, marker);
  return listSynthetic(sql);
}

export async function autoSyncCurrent(sql: Sql): Promise<void> {
  const month = currentMonth();
  const marker = await loadMarker(sql);
  // Keyed on rows actually pushed, not on the key existing, so a month left
  // empty by an earlier sync is retried rather than written off as done.
  if ((await pushedIds(sql, marker, month)).length) return;
  try {
    await syncMonth(sql, month);
  } catch (e) {
    // Another request pushed it in between: it's done, which is all we wanted.
    if (!(e instanceof SyntheticLocked)) throw e;
  }
}

/**
 * Removing is replacing with nothing: refused once the month is locked. Only a
 * future month is worth removing — the current one would be pushed again by
 * the next auto-sync — so the app offers it only there.
 */
export async function deleteMonth(sql: Sql, month: string): Promise<boolean> {
  const marker = await loadMarker(sql);
  const pushed = (await pushedIds(sql, marker, month)).length > 0;
  const locked = lockReason(pushed, month);
  if (locked) throw new SyntheticLocked(locked);
  if (!(month in marker)) return false;
  await deleteMonzoByIds(sql, marker[month]);
  delete marker[month];
  await saveMarker(sql, marker);
  return true;
}
