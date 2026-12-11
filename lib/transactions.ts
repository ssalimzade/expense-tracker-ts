import type { Sql } from "./db";
import { makeTransactionId, sha256Hex } from "./hash";
import {
  categorizeOne,
  categorizeRow,
  subcategoryToCategory,
  type Rules,
} from "./categorize";
import {
  loadRules,
  getFlagsForMonth,
  loadAllFlags,
  loadRepaymentFlags,
  loadDeletedRepayments,
} from "./config";

type Row = Record<string, any>;

// created formatted like Python strftime("%Y-%m-%dT%H:%M:%S") — second precision.
const CREATED_STRFTIME = `to_char(created,'YYYY-MM-DD"T"HH24:MI:SS')`;

// A column formatted like Python datetime.isoformat(): 6-digit microseconds only
// when nonzero, otherwise omitted.
const iso = (col: string) =>
  `CASE WHEN to_char(${col},'US')='000000' ` +
  `THEN to_char(${col},'YYYY-MM-DD"T"HH24:MI:SS') ` +
  `ELSE to_char(${col},'YYYY-MM-DD"T"HH24:MI:SS.US') END`;

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// ── Transactions ────────────────────────────────────────────────────────────

const TX_COLS =
  `id, ${CREATED_STRFTIME} AS created_iso, description, amount, currency, ` +
  `merchant_name, status, source`;
const MONTH_TABLES = [
  "monzo_transactions",
  "chase_transactions",
  "amex_transactions",
  "santander_transactions",
  "lloyds_transactions",
];
const ALL_TABLES = [
  "monzo_transactions",
  "flex_transactions",
  "chase_transactions",
  "amex_transactions",
  "santander_transactions",
  "lloyds_transactions",
];

/**
 * AMEX re-issues a pending charge under a new id once it books, so the pending
 * row can outlive the charge. A pending row is live only while the newest pull
 * still returns it — the rule `pendingAmex` uses for the balance. Rows from
 * before `last_seen_at` was tracked are null there and stay as they were. AMEX
 * only: Chase keeps reporting old rows as pending, and they are real spend.
 */
const LIVE_AMEX_ROWS =
  ` AND NOT (status = 'pending' AND COALESCE(` +
  `last_seen_at < (SELECT MAX(last_seen_at) FROM amex_transactions), false))`;

/**
 * One month's rows. Always bounded: the list is rendered a month at a time, and
 * the unbounded variant this used to offer read all five tables and hashed
 * every row in them — 3k rows and climbing, for a page that shows 40. Nothing
 * called it, and leaving it reachable was the same trap `reconcileRent` fell
 * into before its window was narrowed.
 */
async function fetchTxRows(sql: Sql, month: string): Promise<Row[]> {
  const [y, m] = month.split("-").map(Number);
  const start = `${month}-01`;
  const end = m < 12 ? `${y}-${String(m + 1).padStart(2, "0")}-01` : `${y + 1}-01-01`;

  const out: Row[] = [];
  for (const t of MONTH_TABLES) {
    const live = t === "amex_transactions" ? LIVE_AMEX_ROWS : "";
    const rows = await sql.query(
      `SELECT ${TX_COLS} FROM ${t} WHERE created >= $1 AND created < $2${live}`,
      [start, end],
    );
    out.push(...rows);
  }
  return out;
}

/**
 * One flag_id per row.
 *
 * The id is a hash of description + created, which identifies a row only while
 * that pair is unique. Banks that send date-only timestamps (HSBC) stamp every
 * purchase that day 00:00:00, so two visits to the same shop on one day are
 * identical in both fields and collapse onto a single flag — ticking One-time
 * on one shows it on the other, and a category set on one lands on both.
 *
 * Duplicates are separated by the bank's own row id, which is unique and does
 * not change between pulls. The first row of a group keeps the plain hash so
 * every flag, note and hidden row already stored against it stays attached;
 * only the extra rows in a group — the ones sharing a flag today — take a new
 * id, and they take the same one on every request.
 */
async function flagIdsFor(rows: Row[]): Promise<Map<Row, string>> {
  const groups = new Map<string, Row[]>();
  for (const t of rows) {
    const key = `${t.description ?? ""}|${t.created_iso ?? ""}`;
    const group = groups.get(key);
    if (group) group.push(t);
    else groups.set(key, [t]);
  }

  const ids = new Map<Row, string>();
  for (const [key, group] of groups) {
    if (group.length === 1) {
      ids.set(group[0], await sha256Hex(key));
      continue;
    }
    const ordered = [...group].sort((a, b) => cmp(String(a.id), String(b.id)));
    for (let i = 0; i < ordered.length; i++) {
      ids.set(ordered[i], await sha256Hex(i === 0 ? key : `${key}|${ordered[i].id}`));
    }
  }
  return ids;
}

export async function serializeTransactions(sql: Sql, month: string): Promise<Row[]> {
  // Dropped before the ids are built rather than inside the loop: these rows
  // are never rendered, so hashing them is pure cost.
  const rows = (await fetchTxRows(sql, month)).filter(
    (t) => (t.description ?? "").trim() !== "TFL TRAVEL CHARGE",
  );
  const rules = (await loadRules(sql)) as Rules;
  const monthFlags = await getFlagsForMonth(sql, month);
  const flagIds = await flagIdsFor(rows);

  const result: Row[] = [];
  for (const t of rows) {
    const createdIso: string | null = t.created_iso ?? null;
    const flagId = flagIds.get(t)!;

    let [subcategory, category] = categorizeOne(
      t.description ?? "",
      rules,
      t.merchant_name ?? "",
      createdIso,
    );
    const flag = monthFlags[flagId] ?? {};
    if ("subcategory" in flag) {
      subcategory = flag.subcategory;
      category = subcategoryToCategory[subcategory] ?? "Uncategorized";
    }

    result.push({
      id: t.id,
      flag_id: flagId,
      created: createdIso,
      description: t.description,
      amount: t.amount,
      currency: t.currency,
      merchant_name: t.merchant_name,
      status: t.status,
      source: t.source,
      subcategory,
      category,
      notes: "notes" in flag ? flag.notes : "",
      one_time: Boolean("one_time" in flag ? flag.one_time : false),
      // Whether the sub-category above is a manual override rather than the
      // categoriser's own answer, so the UI can offer to drop it.
      overridden: "subcategory" in flag,
    });
  }
  // sort by created desc, stable (matches Python sort(reverse=True))
  result.sort((a, b) => cmp(String(b.created ?? ""), String(a.created ?? "")));
  return result;
}

// ── Repayments (Flex) ───────────────────────────────────────────────────────

const FLEX_COLS =
  `id, description, amount, ${iso("created")} AS created_iso, ` +
  `${iso("repayment_1_date")} AS r1d, repayment_1_amount AS r1a, ` +
  `${iso("repayment_2_date")} AS r2d, repayment_2_amount AS r2a, ` +
  `${iso("repayment_3_date")} AS r3d, repayment_3_amount AS r3a`;

export const fetchFlexRows = (sql: Sql) =>
  sql.query(`SELECT ${FLEX_COLS} FROM flex_transactions ORDER BY created DESC`, []);

export async function serializeRepayments(sql: Sql, flexRows: Row[]): Promise<Row[]> {
  const flags = await loadRepaymentFlags(sql);
  const deleted = new Set(await loadDeletedRepayments(sql));

  const out: Row[] = [];
  for (const t of flexRows) {
    const rid = await makeTransactionId(t.description ?? "", t.created_iso ?? "");
    if (deleted.has(rid)) continue;
    const flag = flags[rid] ?? {};
    out.push({
      id: rid,
      flex_id: t.id,
      created: t.created_iso,
      description: t.description,
      amount: t.amount,
      category: "category" in flag ? flag.category : "",
      notes: "notes" in flag ? flag.notes : "",
      refunded: Boolean("refunded" in flag ? flag.refunded : false),
      repayment_1_date: t.r1d,
      repayment_1_amount: t.r1a,
      repayment_2_date: t.r2d,
      repayment_2_amount: t.r2a,
      repayment_3_date: t.r3d,
      repayment_3_amount: t.r3a,
    });
  }
  return out;
}

const FLEX_FIELDS = new Set([
  "repayment_1_date",
  "repayment_1_amount",
  "repayment_2_date",
  "repayment_2_amount",
  "repayment_3_date",
  "repayment_3_amount",
]);

/** Update repayment columns on a flex row; returns the refreshed raw row or null. */
export async function updateFlexRepayment(
  sql: Sql,
  flexId: string,
  fields: Row,
): Promise<Row | null> {
  const sets: string[] = [];
  const params: any[] = [];
  let i = 1;
  for (const [k, v] of Object.entries(fields)) {
    if (!FLEX_FIELDS.has(k)) continue;
    sets.push(`${k} = $${i++}`);
    params.push(v);
  }
  if (sets.length) {
    params.push(flexId);
    const upd = await sql.query(
      `UPDATE flex_transactions SET ${sets.join(", ")} WHERE id = $${i} RETURNING id`,
      params,
    );
    if (!upd.length) return null;
  } else {
    const chk = await sql.query(`SELECT id FROM flex_transactions WHERE id = $1`, [
      flexId,
    ]);
    if (!chk.length) return null;
  }
  const rows = await sql.query(`SELECT ${FLEX_COLS} FROM flex_transactions WHERE id = $1`, [
    flexId,
  ]);
  return rows[0] ?? null;
}

/** repayment_id — sha256(description | isoformat(created)). */
export const repaymentId = (description: string, createdIso: string) =>
  makeTransactionId(description ?? "", createdIso ?? "");

// ── Rent reconcile ──────────────────────────────────────────────────────────

// subcategory -> [rent item key, month offset]
// Energy's −1 is the old arrears rule: Octopus bills a month's usage around the
// 12th of the next, so a payment was booked to the month before. From December
// 2026 a payment counts in the month it's paid, like every other bill
// (`ENERGY_SAME_MONTH_FROM`). Earlier payments keep the row they were linked to.
const SUBCAT_TO_RENT_ITEM: Record<string, [string, number]> = {
  Rent: ["flat", 1],
  Energy: ["energy", -1],
  Water: ["water", 0],
  Wifi: ["wifi", 0],
  "Council Tax": ["council_tax", 0],
};

/** First month whose energy payment counts in the month it's paid (BUSINESS_RULES.md). */
export const ENERGY_SAME_MONTH_FROM = "2026-12";

function shiftMonth(yr: number, mo: number, offset: number): string {
  const base = yr * 12 + (mo - 1) + offset;
  const y = Math.floor(base / 12);
  const m = ((base % 12) + 12) % 12;
  return `${String(y).padStart(4, "0")}-${String(m + 1).padStart(2, "0")}`;
}

const RECONCILE_COLS =
  `description, merchant_name, amount, extract(year from created)::int AS yr, ` +
  `extract(month from created)::int AS mo, to_char(created,'YYYY-MM-DD') AS created_date, ` +
  `${CREATED_STRFTIME} AS created_iso`;

/** Rent rows ("YYYY-MM", inclusive) a reconcile covers. */
export interface MonthRange {
  from: string;
  to: string;
}

/** A whole calendar year as a range. */
export const yearRange = (year: number): MonthRange => ({ from: `${year}-01`, to: `${year}-12` });

/**
 * The rows every view but an old Rent year reads: the last twelve months
 * through the end of next year. A payment can belong to the row either side
 * of its month, so a fixed calendar year dropped December's rent (it belongs
 * to January's row) and, from 1 January, every December match. The window
 * moves with today instead. It reads about as many months of transactions as
 * a calendar year did in December — the months ahead have none yet.
 */
export function defaultRentRange(now = new Date()): MonthRange {
  const y = now.getFullYear();
  return { from: shiftMonth(y, now.getMonth() + 1, -12), to: `${y + 1}-12` };
}

/**
 * The rows the Rent tab's view of `year` needs: the whole year, and always the
 * default window too, so the bills pots (which stand as of today) read the
 * same matches whichever year is on screen. Worked out here only, so client
 * and server can't disagree on what a view covers. One range when the two
 * touch; two when the year is further back, so an old year costs one extra
 * year of rows rather than everything since. Past next year: null.
 */
export function rentRangesForYear(year: number, now = new Date()): MonthRange[] | null {
  if (!Number.isInteger(year) || year < 2000 || year > now.getFullYear() + 1) return null;
  const base = defaultRentRange(now);
  const whole = yearRange(year);
  const [by, bm] = base.from.split("-").map(Number);
  // Touching: the year runs up to (or into) the month before the window starts.
  if (whole.to >= shiftMonth(by, bm, -1)) return [{ from: whole.from < base.from ? whole.from : base.from, to: base.to }];
  return [whole, base];
}

/**
 * Bank matches for the rent rows in `range` (or a whole calendar year). A
 * range, not just a year, so a view near 1 January can ask for the months
 * either side of it: a January payment can belong to a December row.
 */
export async function reconcileRent(sql: Sql, range: number | MonthRange): Promise<Row> {
  const { from: firstRow, to: lastRow } = typeof range === "number" ? yearRange(range) : range;
  const rules = (await loadRules(sql)) as Rules;
  const allFlags = await loadAllFlags(sql); // month -> flagId -> flag
  const out: Row = {};
  // Only months that can land inside the range are worth reading. A row counts
  // towards its own month shifted by the item's offset, and those run from -1
  // to +1, so the month before the first row through the month after the last
  // covers every row that can contribute. Reading the whole history instead
  // meant hashing every transaction ever recorded, in all five tables, to
  // discard almost all of them — which is what put this over the Worker's CPU
  // limit as the history grew.
  const [fy, fm] = firstRow.split("-").map(Number);
  const [ly, lm] = lastRow.split("-").map(Number);
  const from = `${shiftMonth(fy, fm, -1)}-01`;
  const until = `${shiftMonth(ly, lm, 2)}-01`;

  // Whether a month holds any override naming a rent item — the only way a row
  // the rules read as something else can be pulled in. Answered once per month.
  const pullsIn = new Map<string, boolean>();
  const monthPullsIn = (month: string): boolean => {
    let known = pullsIn.get(month);
    if (known === undefined) {
      known = Object.values(allFlags[month] ?? {}).some(
        (f: any) => f && "subcategory" in f && SUBCAT_TO_RENT_ITEM[f.subcategory],
      );
      pullsIn.set(month, known);
    }
    return known;
  };

  for (const t of ALL_TABLES) {
    const rows = await sql.query(
      `SELECT ${RECONCILE_COLS} FROM ${t} WHERE created >= $1 AND created < $2`,
      [from, until],
    );
    for (const r of rows) {
      const rawAmount = Number(r.amount ?? 0);
      // Only real payments (debits) reconcile. A positive amount is a
      // credit/refund (e.g. a Thames Water refund) and must never be linked.
      if (!Number.isFinite(rawAmount) || rawAmount >= 0) continue;

      // Effective sub-category = the manual per-transaction override (the same
      // one the transactions tab applies) when present, else the rules-based
      // guess. This is what lets re-categorising a row to "Uncategorized"
      // unlink it here too. flag_id (needed both to look up the override and to
      // link the row in the UI) is computed lazily.
      //
      // Looking an override up costs a hash, so it is only worth doing where
      // one could change the outcome: on a row the rules already read as a rent
      // bill (the override may unlink it), or in a month that has an override
      // naming a rent item at all (it may pull a row in). Everything else keeps
      // the rules' answer either way, and skips the hash.
      const txMonth = `${r.yr}-${String(r.mo).padStart(2, "0")}`;
      const monthFlags = allFlags[txMonth];
      let flagId: string | undefined;
      let sub = categorizeRow(
        r.description ?? "",
        rules,
        r.merchant_name ?? "",
        r.created_iso ?? null,
      );
      if (monthFlags && (SUBCAT_TO_RENT_ITEM[sub] || monthPullsIn(txMonth))) {
        flagId = await makeTransactionId(r.description ?? "", r.created_iso ?? "");
        const flag = monthFlags[flagId] ?? {};
        if ("subcategory" in flag) sub = flag.subcategory;
      }

      const mapping = SUBCAT_TO_RENT_ITEM[sub];
      if (!mapping) continue;
      const [itemKey, ruleOffset] = mapping;
      const offset = itemKey === "energy" && txMonth >= ENERGY_SAME_MONTH_FROM ? 0 : ruleOffset;
      const targetMonth = shiftMonth(r.yr, r.mo, offset);
      if (targetMonth < firstRow || targetMonth > lastRow) continue;
      const bucket = (out[targetMonth] ??= {});
      const amount = Math.round(Math.abs(rawAmount) * 100) / 100;
      const existing = bucket[itemKey];
      if (existing == null || amount > existing.amount) {
        // flag_id matches the id serializeTransactions computes, so the UI can
        // jump straight to this exact bank row.
        flagId ??= await makeTransactionId(r.description ?? "", r.created_iso ?? "");
        bucket[itemKey] = {
          amount,
          date: r.created_date,
          description: r.description,
          merchant_name: r.merchant_name ?? null,
          flag_id: flagId,
        };
      }
    }
  }
  return out;
}

// ── Requisition status ──────────────────────────────────────────────────────

export async function requisitionStatus(sql: Sql): Promise<Row[]> {
  const rows = await sql.query(
    `SELECT source, ${iso("expires_at")} AS expires_iso, ` +
      `CASE WHEN expires_at IS NULL THEN NULL ` +
      `ELSE floor(extract(epoch from (expires_at - (now() at time zone 'utc'))) / 86400)::int ` +
      `END AS days_left ` +
      `FROM requisition_status`,
    [],
  );
  return rows.map((r) => ({
    source: r.source,
    expires_at: r.expires_iso ?? null,
    days_left: r.days_left ?? null,
  }));
}
