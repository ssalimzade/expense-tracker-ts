import type { Sql } from "./db";
import { kvGet, kvSet } from "./kv";
import { ruleKeyFor, type Rules } from "./categorize";

// Config stores in app_config. Each function mirrors a Python services/*_utils.py
// helper so read/write behavior is identical.

type Dict = Record<string, any>;

// Python-equivalent string comparison (code-point order, stable sort).
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// ── budgets ─────────────────────────────────────────────────────────────────
export async function saveBudgetForMonth(sql: Sql, month: string, budgets: Dict) {
  const all = await kvGet<Dict>(sql, "budgets", {});
  all[month] = budgets;
  await kvSet(sql, "budgets", all);
}

// ── category rules ──────────────────────────────────────────────────────────
export const loadRules = (sql: Sql) => kvGet<Rules>(sql, "category_rules", {});
export const saveRules = (sql: Sql, rules: Dict) => kvSet(sql, "category_rules", rules);

/**
 * Drops the rule pinning `description` to `subcategory` — but only while that
 * is still what it says. Used when a row is marked one-time after its category
 * was changed: the category is meant for that row alone, so the merchant is
 * unpinned, while a rule reading something else was set from a different row
 * and is left where it is. Returns whether anything was dropped.
 */
export async function unpinRule(
  sql: Sql,
  description: string,
  subcategory: string,
): Promise<boolean> {
  const rules = await loadRules(sql);
  const key = ruleKeyFor(description, rules);
  if (key === undefined || rules[key].subcategory !== subcategory) return false;
  delete rules[key];
  await saveRules(sql, rules);
  return true;
}

// ── one-time flags (per month) ──────────────────────────────────────────────
/** Every month's flags in one read, for callers that span several months. */
export const loadAllFlags = (sql: Sql) => kvGet<Dict>(sql, "one_time_flags", {});
export async function getFlagsForMonth(sql: Sql, month: string): Promise<Dict> {
  const all = await loadAllFlags(sql);
  return all[month] ?? {};
}

export async function setFlagsForMonth(sql: Sql, month: string, monthFlags: Dict) {
  const all = await kvGet<Dict>(sql, "one_time_flags", {});
  all[month] = monthFlags;
  await kvSet(sql, "one_time_flags", all);
}

// ── savings (re-chained series) ─────────────────────────────────────────────
function rechain(rows: Dict[]): Dict[] {
  rows.sort((a, b) => cmp(String(a.start_date ?? ""), String(b.start_date ?? "")));
  let prevEnd: number | null = null;
  for (const r of rows) {
    if (prevEnd !== null) r.starting_balance = prevEnd;
    r.ending_balance =
      (r.starting_balance ?? 0) + (r.savings ?? 0) + (r.adjustments ?? 0);
    prevEnd = r.ending_balance;
  }
  return rows;
}
/**
 * One canonical shape for a savings row's dates — "YYYY-MM-01T00:00:00" to the
 * month's last day — whatever a writer sent. Rows were once stored both with
 * and without ".000"; normalising every row on each write means a month is
 * always one string, so it can never end up with two rows.
 */
function canonicalDates(r: Dict): Dict {
  const month = String(r.start_date ?? "").slice(0, 7);
  const [y, m] = month.split("-").map(Number);
  const last = String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0");
  return { ...r, start_date: `${month}-01T00:00:00`, end_date: `${month}-${last}T00:00:00` };
}

export async function upsertSavingsRow(sql: Sql, row: Dict): Promise<Dict[]> {
  const next = canonicalDates(row);
  const rows = (await kvGet<Dict[]>(sql, "savings_data", []))
    .map(canonicalDates)
    .filter((r) => r.start_date !== next.start_date);
  rows.push(next);
  rechain(rows);
  await kvSet(sql, "savings_data", rows);
  return rows;
}

// ── savings goals (list, oldest first) ─────────────────────────────────────
export const MAX_GOAL_NAME = 40;
const MAX_GOAL_AMOUNT = 100_000_000;
const GOAL_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

/** Whole pounds; null when blank; undefined when it isn't an amount at all. */
const optionalAmount = (v: unknown): number | null | undefined => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= MAX_GOAL_AMOUNT ? Math.round(n) : undefined;
};

/**
 * Checks a whole goal, or returns why it can't be saved. Amounts are whole
 * pounds, like every table, and a plan of £0 a month is no plan.
 */
export function cleanSavingsGoal(b: Dict): Dict | string {
  const id = String(b.id ?? "");
  if (!GOAL_ID_RE.test(id)) return "id must be 1-40 letters, digits, - or _";
  const name = String(b.name ?? "").trim().slice(0, MAX_GOAL_NAME);
  if (!name) return "name is required";
  const target = Number(b.target);
  if (!Number.isFinite(target) || target < 1 || target > MAX_GOAL_AMOUNT) {
    return "target must be between £1 and £100,000,000";
  }
  const month = /^\d{4}-(0[1-9]|1[0-2])$/;
  const start = b.start ? String(b.start) : null;
  if (start && !month.test(start)) return "start must be YYYY-MM";
  const deadline = b.deadline ? String(b.deadline) : null;
  if (deadline && !month.test(deadline)) return "deadline must be YYYY-MM";
  if (start && deadline && deadline < start) return "deadline can't be before the start";
  const saved = optionalAmount(b.saved);
  if (saved === undefined) return "saved must be an amount in pounds";
  const monthly = optionalAmount(b.monthly);
  if (monthly === undefined) return "monthly must be an amount in pounds";
  const basis = b.basis ?? null;
  if (basis !== null && basis !== "fixed" && basis !== "planned") return "basis must be fixed or planned";
  const created = typeof b.created_at === "string" && !Number.isNaN(Date.parse(b.created_at));
  return {
    id,
    name,
    target: Math.round(target),
    start,
    deadline,
    saved,
    monthly: monthly || null,
    basis,
    created_at: created ? b.created_at : nowIso(),
  };
}

/**
 * Saves a goal, or returns why it can't be saved. For a goal that exists, the
 * fields sent are laid over the stored ones: saving a plan (`{ id, monthly }`)
 * can't undo an edit it never saw, and an edit that leaves `monthly` out keeps
 * the plan. A new goal gets its id here unless it brings one (an Undo does).
 */
export async function upsertSavingsGoal(sql: Sql, body: Dict): Promise<Dict[] | string> {
  const goals = await kvGet<Dict[]>(sql, "savings_goals", []);
  const i = body.id ? goals.findIndex((g) => g.id === body.id) : -1;
  if (i >= 0) {
    // An edit keeps the goal's place in the list and the day it was made.
    const goal = cleanSavingsGoal({ ...goals[i], ...body, created_at: goals[i].created_at });
    if (typeof goal === "string") return goal;
    goals[i] = goal;
  } else {
    const goal = cleanSavingsGoal({ ...body, id: body.id ?? crypto.randomUUID().replace(/-/g, "").slice(0, 12) });
    if (typeof goal === "string") return goal;
    // Oldest first, so a goal put back by Undo returns to where it was.
    const at = goals.findIndex((g) => String(g.created_at ?? "") > goal.created_at);
    goals.splice(at < 0 ? goals.length : at, 0, goal);
  }
  await kvSet(sql, "savings_goals", goals);
  return goals;
}

export async function deleteSavingsGoal(sql: Sql, id: string): Promise<Dict[]> {
  const goals = await kvGet<Dict[]>(sql, "savings_goals", []);
  const kept = goals.filter((g) => g.id !== id);
  if (kept.length < goals.length) await kvSet(sql, "savings_goals", kept);
  return kept;
}

// ── projections (keyed by month, sorted) ────────────────────────────────────
export async function upsertProjectionRow(sql: Sql, row: Dict): Promise<Dict[]> {
  const rows = await kvGet<Dict[]>(sql, "projections_data", []);
  const i = rows.findIndex((r) => r.month === row.month);
  if (i >= 0) rows[i] = row;
  else rows.push(row);
  rows.sort((a, b) => cmp(String(a.month ?? ""), String(b.month ?? "")));
  await kvSet(sql, "projections_data", rows);
  return rows;
}

// ── remuneration (keyed by period) ──────────────────────────────────────────

/**
 * The newest salary is the one you're on, so "current" is positional rather
 * than a flag that can drift out of step with the list.
 */
function normalizeCurrent(rows: Dict[]): Dict[] {
  return rows.map((r, i) => ({ ...r, current: i === rows.length - 1 }));
}

/**
 * Upsert one salary period. `originalPeriod` lets a row be renamed in place —
 * the period doubles as the key, so without it a rename would fork a new row.
 */
export async function upsertRemunerationRow(
  sql: Sql,
  row: Dict,
  originalPeriod?: string,
  index?: number,
): Promise<Dict[]> {
  let rows = await kvGet<Dict[]>(sql, "remuneration_data", []);
  const key = originalPeriod ?? row.period;
  const i = rows.findIndex((r) => r.period === key);
  if (i >= 0) rows[i] = row;
  // Undoing a delete puts the period back where it was, so the order — and with
  // it which row counts as current — is unchanged.
  else if (index != null && index >= 0 && index <= rows.length) rows.splice(index, 0, row);
  else rows.push(row);
  rows = normalizeCurrent(rows);
  await kvSet(sql, "remuneration_data", rows);
  return rows;
}

/** Drop a salary period, handing "current" to the newest survivor if needed. */
export async function deleteRemunerationRow(sql: Sql, period: string): Promise<Dict[]> {
  const rows = (await kvGet<Dict[]>(sql, "remuneration_data", [])).filter(
    (r) => r.period !== period,
  );
  const next = normalizeCurrent(rows);
  await kvSet(sql, "remuneration_data", next);
  return next;
}

// ── rent ────────────────────────────────────────────────────────────────────
export const RENT_DEFAULT_ITEMS = [
  { key: "flat", label: "Rent", saved: false },
  { key: "wifi", label: "Wifi", saved: false },
  { key: "energy", label: "Energy", saved: false },
  { key: "water", label: "Water", saved: false },
  { key: "water_savings", label: "Water (Savings)", saved: true },
  { key: "council_tax", label: "Council Tax", saved: false },
  { key: "hot_water", label: "Hot Water", saved: true },
];
/**
 * A fresh copy of the seed, items included. Handing the constant itself out
 * would let a caller that edits an item — or pushes a new one — rewrite the
 * defaults for every later call, and a Worker isolate outlives the request.
 */
const defaultRentData = (): Dict => ({
  items: RENT_DEFAULT_ITEMS.map((i) => ({ ...i })),
  months: {},
});

export const loadRentData = (sql: Sql) => kvGet<Dict>(sql, "rent_data", defaultRentData());
export async function upsertRentMonth(sql: Sql, month: string, entry: Dict) {
  const data = await kvGet<Dict>(sql, "rent_data", defaultRentData());
  if (!data.months) data.months = {};
  // Merge rather than replace: a month may hold keys the caller didn't send
  // (an item hidden from its view), and those must survive the write.
  data.months[month] = { ...(data.months[month] ?? {}), ...entry };
  await kvSet(sql, "rent_data", data);
  return data;
}

/**
 * A key derived from a label — months, pots and matches are all keyed by it, so
 * it has to be stable and safe to put in a JSON object.
 */
const rentItemKey = (label: string) =>
  label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);

/**
 * Insert or update one rent line item. Used to give a bill a savings pot, to
 * take one away again, and to add an item that is nothing but a pot.
 *
 * Never rewrites `months`: a pot added to a bill with history takes
 * `pot_default: false`, so every month already recorded keeps reading as a
 * payment and only the months explicitly marked from here on accrue.
 *
 * A brand-new item records `since`, so the months before it existed read blank
 * rather than £0. An existing item keeps whatever it had: it has history.
 */
export async function upsertRentItem(
  sql: Sql,
  item: {
    key?: string;
    label: string;
    saved: boolean;
    pot_default?: boolean;
    since?: string;
    delete?: boolean;
  },
): Promise<Dict> {
  const data = await kvGet<Dict>(sql, "rent_data", defaultRentData());
  const items: Dict[] = (data.items ??= defaultRentData().items);

  const existing = item.key ? items.find((i) => i.key === item.key) : undefined;
  if (item.delete && existing) {
    const key = String(existing.key);
    const nextItems = items.filter((i) => i.key !== key);
    data.items = nextItems;

    for (const [month, entry] of Object.entries(data.months ?? {})) {
      const monthEntry = entry as Record<string, unknown> | undefined;
      if (monthEntry && Object.prototype.hasOwnProperty.call(monthEntry, key)) {
        const { [key]: _removed, ...rest } = monthEntry;
        if (Object.keys(rest).length) data.months[month] = rest;
        else delete data.months[month];
      }
    }

    if (data.pots && Object.prototype.hasOwnProperty.call(data.pots, key)) delete data.pots[key];
    if (Object.keys(data.pots ?? {}).length === 0) delete data.pots;
  } else if (existing) {
    existing.label = item.label || existing.label;
    existing.saved = item.saved;
    if (item.pot_default == null) delete existing.pot_default;
    else existing.pot_default = item.pot_default;
  } else {
    // A new key must collide with nothing — not even an item added and removed
    // earlier, whose months may still be sitting in `data.months`.
    const base = rentItemKey(item.key || item.label) || "item";
    let key = base;
    for (let n = 2; items.some((i) => i.key === key); n++) key = `${base}_${n}`;
    items.push({
      key,
      label: item.label,
      saved: item.saved,
      ...(item.pot_default != null && { pot_default: item.pot_default }),
      ...(item.since && { since: item.since }),
    });
  }

  await kvSet(sql, "rent_data", data);
  return data;
}

/** Replace one pot's settlement history (savings pots for quarterly bills). */
export async function upsertRentPot(sql: Sql, key: string, settlements: Dict[]) {
  const data = await kvGet<Dict>(sql, "rent_data", defaultRentData());
  if (!data.pots) data.pots = {};
  data.pots[key] = { settlements };
  await kvSet(sql, "rent_data", data);
  return data;
}

// ── notes ───────────────────────────────────────────────────────────────────
const nowIso = () => new Date().toISOString();
export async function upsertNote(sql: Sql, note: Dict): Promise<Dict[]> {
  const notes = await kvGet<Dict[]>(sql, "notes", []);
  // Pinning or archiving isn't an edit — it keeps the note's date and place.
  const flagsOnly = Object.keys(note).every((k) => ["id", "pinned", "archived"].includes(k));
  note = { ...note, updated_at: nowIso() };
  const nid = note.id;
  if (nid) {
    const i = notes.findIndex((n) => n.id === nid);
    if (i >= 0) {
      if (flagsOnly) note.updated_at = notes[i].updated_at ?? note.updated_at;
      note.created_at = notes[i].created_at ?? nowIso();
      notes[i] = { ...notes[i], ...note };
    } else if (flagsOnly) {
      // Pin/archive for a note that's gone (deleted elsewhere, a late Undo):
      // don't resurrect it as a blank card.
      return notes;
    } else {
      note.created_at = note.created_at ?? nowIso();
      notes.push(note);
    }
  } else {
    note.id = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
    note.created_at = nowIso();
    notes.push(note);
  }
  await kvSet(sql, "notes", notes);
  return notes;
}
export async function deleteNote(sql: Sql, noteId: string): Promise<Dict[]> {
  const notes = (await kvGet<Dict[]>(sql, "notes", [])).filter((n) => n.id !== noteId);
  await kvSet(sql, "notes", notes);
  return notes;
}

// ── planner ─────────────────────────────────────────────────────────────────
export async function savePlanner(
  sql: Sql,
  month: string,
  daysOff: number[],
  budgets: Dict,
) {
  const all = await kvGet<Dict>(sql, "planner_data", {});
  const entry = { days_off: [...new Set(daysOff)].sort((a, b) => a - b), budgets };
  all[month] = entry;
  await kvSet(sql, "planner_data", all);
  return entry;
}

// ── balance ─────────────────────────────────────────────────────────────────
// `*_manual` flags mark a card as manually overridden; when false the UI shows
// the auto value (live account balance / derived diff), when true the saved
// amount persists.
export const BALANCE_KEYS = [
  "savings",
  "monzo",
  "chase",
  "santander",
  "lloyds",
  "amex",
  "diff_in_bills",
  "diff_in_bills_manual",
  "monzo_manual",
  "chase_manual",
  "santander_manual",
  "lloyds_manual",
  "amex_manual",
];
export async function saveBalance(sql: Sql, month: string, values: Dict) {
  const all = await kvGet<Dict>(sql, "balance_data", {});
  const saved: Dict = {};
  for (const k of BALANCE_KEYS) {
    saved[k] = k.endsWith("_manual") ? Boolean(values[k]) : values[k] ?? 0;
  }
  // When the month's balances were captured: from then on they are what was
  // saved, never the live feed. Null (or anything odd) means not captured.
  const at = values.captured_at;
  saved.captured_at = typeof at === "string" && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z?$/.test(at) ? at : null;
  all[month] = saved;
  await kvSet(sql, "balance_data", all);
  return saved;
}

/**
 * Pending AMEX charges the newest pull still reports, as a negative number.
 *
 * Two kinds of pending row have to stay out of it. Rows the feed has stopped
 * returning are left behind rather than deleted, and a charge that has since
 * booked comes back under a fresh id — counting the stale row too would double
 * it. Matching the newest `last_seen_at` keeps only what the last pull still
 * called pending; where nothing has been stamped yet the MAX is null, no row
 * matches, and the balance is left exactly as the issuer reported it.
 *
 * Bare "TFL TRAVEL CHARGE" rows are the pre-booking duplicates that
 * `serializeTransactions` drops, so folding them in here would reopen the gap
 * this closes.
 */
async function pendingAmex(sql: Sql): Promise<number> {
  const rows = (await sql`
    SELECT COALESCE(SUM(amount), 0) AS total
      FROM amex_transactions
     WHERE status = 'pending'
       AND btrim(description) <> 'TFL TRAVEL CHARGE'
       AND last_seen_at = (SELECT MAX(last_seen_at) FROM amex_transactions)
  `) as { total: number }[];
  return Number(rows[0]?.total ?? 0);
}

/**
 * Live per-account balances (updated daily by an external job). Positive for
 * debit accounts, negative for the AMEX credit card. Keyed by source.
 *
 * AMEX reports a booked-only balance, but a pending charge counts as spend on
 * the dashboard the day it appears — so the card and "Remaining" drift apart by
 * whatever is in flight until the charge posts. Folding the pending total in
 * here keeps the two reading the same charges. `amex_pending` rides along so
 * the card can say why it differs from the figure in the AMEX app; it is not a
 * card key itself, so nothing else picks it up.
 *
 * Only AMEX is adjusted. The debit feeds report a balance that already includes
 * what has left the account, and Chase keeps months-old travel rows pending
 * that its balance settled long ago.
 */
export async function loadAccountBalances(sql: Sql): Promise<Dict> {
  const rows = (await sql`SELECT source, balance, as_of FROM account_balances`) as {
    source: string;
    balance: number;
    as_of?: string | Date | null;
  }[];
  const out: Dict = {};
  // The day each balance is valid for, so a feed that stopped updating can be
  // called out instead of quietly skewing Total Balance. Kept under its own key
  // so nothing that sums the numeric entries picks it up.
  const asOf: Record<string, string> = {};
  for (const r of rows) {
    out[r.source] = Number(r.balance ?? 0);
    if (r.as_of) asOf[r.source] = new Date(r.as_of).toISOString().slice(0, 10);
  }
  out.as_of = asOf;
  if ("amex" in out) {
    const pending = await pendingAmex(sql);
    out.amex = Math.round((out.amex + pending) * 100) / 100;
    out.amex_pending = pending;
  }
  return out;
}

/**
 * Each account's balance at the end of `day`, from the daily history the ingest
 * job writes (one row per source per London day, last run of the day wins). A
 * source with no row that day falls back to its latest row in the five days
 * before — a missed run shouldn't drop an account from the opening figure.
 * `days` says which day each balance actually came from.
 *
 * Lloyds replaced Nationwide on 2026-11-30 and took its money, so Nationwide's
 * rows are read as Lloyds' — otherwise any day before the switch would open
 * with nothing in that account. On a day with both, Lloyds' own row wins.
 */
export async function loadBalanceHistory(sql: Sql, day: string) {
  const rows = (await sql`
    SELECT DISTINCT ON (account) account AS source, balance, to_char(day, 'YYYY-MM-DD') AS day
    FROM (
      SELECT CASE source WHEN 'nationwide' THEN 'lloyds' ELSE source END AS account,
             source, balance, day
      FROM account_balance_history
      WHERE day <= ${day}::date AND day >= ${day}::date - 5
    ) h
    ORDER BY account, day DESC, (source = 'lloyds') DESC`) as { source: string; balance: number; day: string }[];
  const balances: Record<string, number> = {};
  const days: Record<string, string> = {};
  for (const r of rows) {
    balances[r.source] = Number(r.balance ?? 0);
    days[r.source] = r.day;
  }
  return { day, balances, days };
}

// ── worksheet ───────────────────────────────────────────────────────────────
export async function saveWorksheet(sql: Sql, doc: Dict) {
  await kvSet(sql, "worksheet", doc);
  return doc;
}

// ── repayment categories ────────────────────────────────────────────────────
export async function addRepaymentCategory(sql: Sql, name: string): Promise<string[]> {
  name = (name ?? "").trim();
  const categories = await kvGet<string[]>(sql, "repayment_categories", ["Savings"]);
  if (name && !categories.includes(name)) {
    categories.push(name);
    await kvSet(sql, "repayment_categories", categories);
  }
  return categories;
}

// ── repayment flags / deleted (kv) ──────────────────────────────────────────
export const loadRepaymentFlags = (sql: Sql) =>
  kvGet<Dict>(sql, "scheduled_repayment_flags", {});
export const saveRepaymentFlags = (sql: Sql, flags: Dict) =>
  kvSet(sql, "scheduled_repayment_flags", flags);
export const loadDeletedRepayments = (sql: Sql) =>
  kvGet<string[]>(sql, "deleted_repayments", []);
export async function addDeletedRepayment(sql: Sql, rid: string) {
  const deleted = await loadDeletedRepayments(sql);
  if (!deleted.includes(rid)) {
    deleted.push(rid);
    await kvSet(sql, "deleted_repayments", deleted);
  }
  return deleted;
}
export async function removeDeletedRepayment(sql: Sql, rid: string) {
  const deleted = (await loadDeletedRepayments(sql)).filter((d) => d !== rid);
  await kvSet(sql, "deleted_repayments", deleted);
  return deleted;
}
export async function setRepaymentFlag(
  sql: Sql,
  rid: string,
  category: string | null,
  notes: string | null,
  refunded: boolean | null,
) {
  const flags = await loadRepaymentFlags(sql);
  const entry = flags[rid] ?? {};
  if (category != null) entry.category = category;
  if (notes != null) entry.notes = notes;
  if (refunded != null) entry.refunded = Boolean(refunded);
  flags[rid] = entry;
  await saveRepaymentFlags(sql, flags);
  return entry;
}

// ── hidden transactions (per month, synced across devices via Neon) ─────────
export const loadHidden = (sql: Sql) =>
  kvGet<Record<string, string[]>>(sql, "hidden_transactions", {});

export async function saveHiddenMonth(sql: Sql, month: string, ids: string[]) {
  const all = await loadHidden(sql);
  if (ids.length) all[month] = ids;
  else delete all[month];
  await kvSet(sql, "hidden_transactions", all);
  return all;
}
