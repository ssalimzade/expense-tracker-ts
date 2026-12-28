import { Hono } from "hono";
import { getSql, type Env } from "../lib/db";
import { kvGet, kvSet, kvKeysWithPrefix } from "../lib/kv";
import {
  loadDirectDebits,
  loadParitySettings,
  saveDirectDebits,
  saveParitySettings,
} from "../lib/accountsPlan";
import { loadRepaymentTicks, saveRepaymentTicks } from "../lib/repaymentTicks";
import {
  saveBudgetForMonth,
  loadRules,
  saveRules,
  unpinRule,
  getFlagsForMonth,
  setFlagsForMonth,
  upsertSavingsRow,
  upsertSavingsGoal,
  deleteSavingsGoal,
  upsertProjectionRow,
  upsertRemunerationRow,
  deleteRemunerationRow,
  loadRentData,
  upsertRentMonth,
  upsertRentItem,
  upsertRentPot,
  upsertNote,
  deleteNote,
  savePlanner,
  saveBalance,
  loadAccountBalances,
  loadBalanceHistory,
  saveWorksheet,
  addRepaymentCategory,
  addDeletedRepayment,
  removeDeletedRepayment,
  setRepaymentFlag,
  loadHidden,
  saveHiddenMonth,
} from "../lib/config";
import {
  loadTravel,
  upsertTrip,
  setTripPlanLine,
  deleteTrip,
  upsertTripExpense,
  upsertTripExpenses,
  deleteTripExpense,
  TravelConflictError,
  TravelLinkError,
} from "../lib/travel";
import { subcategoryToCategory, categorizeRow, type Rules } from "../lib/categorize";
import {
  serializeTransactions,
  fetchFlexRows,
  serializeRepayments,
  updateFlexRepayment,
  repaymentId,
  reconcileRent,
  defaultRentRange,
  rentRangesForYear,
  requisitionStatus,
} from "../lib/transactions";
import {
  listSynthetic,
  syncMonth,
  deleteMonth,
  autoSyncCurrent,
  categoryTotals,
  SyntheticLocked,
} from "../lib/synthetic";

// Worker bindings: the Neon URL plus the static-assets fetcher (the built SPA).
type Bindings = Env & { ASSETS: Fetcher };

const app = new Hono<{ Bindings: Bindings }>().basePath("/api");
const sqlOf = (c: any) => getSql(c.env);

const BALANCE_DEFAULTS = {
  savings: 0,
  monzo: 0,
  chase: 0,
  santander: 0,
  lloyds: 0,
  amex: 0,
  diff_in_bills: 0,
  diff_in_bills_manual: false,
  monzo_manual: false,
  chase_manual: false,
  santander_manual: false,
  lloyds_manual: false,
  amex_manual: false,
  captured_at: null as string | null,
};
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAIN_CATEGORIES = [
  "Groceries", "Lunch", "Social Life", "Shopping", "Sports",
  "Transport", "Mobile", "Barber", "Other", "Travel",
];
const round2 = (n: number) => Math.round(n * 100) / 100;

// ── Requisition status ──────────────────────────────────────────────────────
app.get("/requisition-status", async (c) => c.json(await requisitionStatus(sqlOf(c))));

// ── Transactions ────────────────────────────────────────────────────────────
app.get("/transactions", async (c) => {
  // Required, and shape-checked: the query is bounded by this string, so a
  // missing or malformed one has no sensible reading. It used to fall back to
  // reading every table in full, which is far more work than any caller wants.
  const month = c.req.query("month") ?? "";
  if (!MONTH_RE.test(month)) return c.json({ detail: "month=YYYY-MM is required" }, 400);
  return c.json(await serializeTransactions(sqlOf(c), month));
});

app.post("/transactions/:flag_id/flag", async (c) => {
  const flagId = c.req.param("flag_id");
  const b = await c.req.json();
  const monthFlags = await getFlagsForMonth(sqlOf(c), b.month);
  const entry = monthFlags[flagId] ?? {};
  if (b.notes != null) entry.notes = b.notes;
  if (b.subcategory != null) entry.subcategory = b.subcategory;
  if (b.one_time != null) entry.one_time = b.one_time;
  monthFlags[flagId] = entry;
  await setFlagsForMonth(sqlOf(c), b.month, monthFlags);

  // One-time says this row's category is an exception, so the merchant must not
  // stay pinned to it. Ticking the box before picking the category is the plain
  // case — no rule is ever written. Ticking it afterwards has to undo the rule
  // that change left behind, which is what this does: only while the rule still
  // says what this row says, since one reading anything else was set from a
  // different row and is none of this row's business.
  if (b.one_time === true && entry.subcategory && b.description) {
    await unpinRule(sqlOf(c), String(b.description), entry.subcategory);
  }
  return c.json({ flag_id: flagId, month: b.month, ...entry });
});

app.delete("/transactions/:flag_id/flag", async (c) => {
  const flagId = c.req.param("flag_id");
  const month = c.req.query("month") as string;
  const monthFlags = await getFlagsForMonth(sqlOf(c), month);
  delete monthFlags[flagId];
  await setFlagsForMonth(sqlOf(c), month, monthFlags);
  return c.json({ flag_id: flagId, month, deleted: true });
});

// ── Budgets ─────────────────────────────────────────────────────────────────
app.get("/budgets/all", async (c) => c.json(await kvGet(sqlOf(c), "budgets", {})));

app.get("/budgets", async (c) => {
  const month = c.req.query("month") ?? "";
  const all = await kvGet<Record<string, unknown>>(sqlOf(c), "budgets", {});
  return c.json({ month, budgets: all[month] ?? {} });
});

app.post("/budgets/:month", async (c) => {
  const month = c.req.param("month");
  const b = await c.req.json();
  await saveBudgetForMonth(sqlOf(c), month, b.budgets);
  return c.json({ month, budgets: b.budgets });
});

// ── Category rules ──────────────────────────────────────────────────────────
app.get("/category-rules", async (c) => c.json(await loadRules(sqlOf(c))));

app.post("/category-rules", async (c) => {
  const b = await c.req.json();
  const description = String(b.description ?? "").trim();
  const subcategory = String(b.subcategory ?? "");
  if (!description) return c.json({ detail: "description is required" }, 400);
  const rules = (await loadRules(sqlOf(c))) as Rules;
  // A rule pins one exact spelling, and banks send a merchant under several.
  // Storing one that only repeats what the keyword list already says is how a
  // single shop ends up split across categories: the spellings the keywords
  // cover stay right while the pinned one follows a rule that has drifted. So
  // a rule is kept only where it actually changes the answer — and re-saving a
  // row the keywords now get right clears the stale rule instead.
  const byKeyword = categorizeRow(description, {});

  // An empty sub-category means the row was cleared back to Uncategorized, so
  // the remembered rule is dropped rather than stored as a blank mapping.
  //
  // `since` is what keeps the rule off the rows already on screen: it applies
  // to transactions that arrive from now on, and to older rows only where the
  // keyword lists have nothing to say. Re-saving refreshes it, so a rule never
  // reaches further back than the moment it was last chosen.
  if (subcategory && subcategory !== byKeyword) {
    rules[description] = { subcategory, since: new Date().toISOString().slice(0, 19) };
  } else delete rules[description];
  await saveRules(sqlOf(c), rules);
  return c.json({
    description,
    subcategory,
    category: subcategoryToCategory[subcategory] ?? "Uncategorized",
  });
});

// ── Repayments (Flex) ───────────────────────────────────────────────────────
app.get("/repayments", async (c) => {
  // On first load of a new month, push that month's repayments so they count as
  // spend on the dashboard (idempotent — guarded by a marker).
  await autoSyncCurrent(sqlOf(c));
  return c.json(await serializeRepayments(sqlOf(c), await fetchFlexRows(sqlOf(c))));
});

app.post("/repayments", async (c) => {
  const b = await c.req.json();
  const raw: Record<string, any> = {
    repayment_1_date: b.repayment_1_date && b.repayment_1_date !== "" ? b.repayment_1_date : null,
    repayment_1_amount: b.repayment_1_amount ?? null,
    repayment_2_date: b.repayment_2_date && b.repayment_2_date !== "" ? b.repayment_2_date : null,
    repayment_2_amount: b.repayment_2_amount ?? null,
    repayment_3_date: b.repayment_3_date && b.repayment_3_date !== "" ? b.repayment_3_date : null,
    repayment_3_amount: b.repayment_3_amount ?? null,
  };
  const fields: Record<string, any> = {};
  for (const [k, v] of Object.entries(raw)) if (v != null) fields[k] = v;

  const tx = await updateFlexRepayment(sqlOf(c), b.flex_id, fields);
  if (!tx) return c.json({ detail: "Flex transaction not found" }, 404);

  const rid = await repaymentId(tx.description ?? "", tx.created_iso ?? "");
  if (b.category != null || b.notes != null || b.refunded != null) {
    await setRepaymentFlag(sqlOf(c), rid, b.category ?? null, b.notes ?? null, b.refunded ?? null);
  }
  const rows = await serializeRepayments(sqlOf(c), [tx]);
  return c.json(rows[0]);
});

// Synthetic (manual) Monzo rows generated from the repayment amounts.
app.get("/repayments/synthetic", async (c) => c.json(await listSynthetic(sqlOf(c))));
// What a sync would push now, without writing — for the replace confirmation.
app.get("/repayments/synthetic/preview/:month", async (c) => {
  const month = c.req.param("month");
  if (!MONTH_RE.test(month)) return c.json({ detail: "month must be YYYY-MM" }, 400);
  return c.json({ month, totals: await categoryTotals(sqlOf(c), month) });
});
app.post("/repayments/synthetic/sync", async (c) => {
  const b = await c.req.json();
  if (!MONTH_RE.test(String(b?.month ?? ""))) return c.json({ detail: "month must be YYYY-MM" }, 400);
  const expect =
    b.expect && typeof b.expect === "object" && !Array.isArray(b.expect)
      ? (b.expect as Record<string, number>)
      : undefined;
  try {
    return c.json(await syncMonth(sqlOf(c), b.month, { replace: b.replace === true, expect }));
  } catch (e) {
    if (e instanceof SyntheticLocked) return c.json({ detail: e.message }, 409);
    throw e;
  }
});
// Removing needs ?confirm=1, so only the app's confirm step can do it.
app.delete("/repayments/synthetic/:month", async (c) => {
  const month = c.req.param("month");
  if (!MONTH_RE.test(month)) return c.json({ detail: "month must be YYYY-MM" }, 400);
  if (c.req.query("confirm") !== "1") return c.json({ detail: "confirm=1 is required to remove a month" }, 409);
  try {
    return c.json({ month, deleted: await deleteMonth(sqlOf(c), month) });
  } catch (e) {
    if (e instanceof SyntheticLocked) return c.json({ detail: e.message }, 409);
    throw e;
  }
});

app.get("/repayment-categories", async (c) =>
  c.json(await kvGet(sqlOf(c), "repayment_categories", ["Savings"])),
);
app.post("/repayment-categories", async (c) => {
  const b = await c.req.json();
  return c.json(await addRepaymentCategory(sqlOf(c), b.name));
});

app.delete("/repayments/:rid", async (c) => {
  const rid = c.req.param("rid");
  await addDeletedRepayment(sqlOf(c), rid);
  return c.json({ id: rid, deleted: true });
});
app.post("/repayments/:rid/restore", async (c) => {
  const rid = c.req.param("rid");
  await removeDeletedRepayment(sqlOf(c), rid);
  return c.json({ id: rid, restored: true });
});

// ── Savings ─────────────────────────────────────────────────────────────────
app.get("/savings", async (c) => c.json(await kvGet(sqlOf(c), "savings_data", [])));
app.post("/savings", async (c) => {
  const b = await c.req.json();
  // Rows are matched by month, so one without a month can't be placed.
  if (!/^\d{4}-\d{2}/.test(String(b?.start_date ?? ""))) return c.json({ detail: "start_date must start YYYY-MM" }, 400);
  const row = {
    start_date: b.start_date,
    end_date: b.end_date ?? null,
    starting_balance: b.starting_balance ?? 0,
    home_contributions: b.home_contributions ?? 0,
    savings: b.savings ?? 0,
    adjustments: b.adjustments ?? 0,
    investments: b.investments ?? 0,
    adjustment_notes: b.adjustment_notes ?? "",
  };
  return c.json(await upsertSavingsRow(sqlOf(c), row));
});
app.get("/savings/goals", async (c) => c.json(await kvGet(sqlOf(c), "savings_goals", [])));
app.post("/savings/goals", async (c) => {
  const b = await c.req.json().catch(() => null);
  if (!b || typeof b !== "object" || Array.isArray(b)) return c.json({ detail: "expected a goal" }, 400);
  const goals = await upsertSavingsGoal(sqlOf(c), b);
  if (typeof goals === "string") return c.json({ detail: goals }, 400);
  return c.json(goals);
});
app.delete("/savings/goals/:id", async (c) =>
  c.json(await deleteSavingsGoal(sqlOf(c), c.req.param("id"))),
);

// ── Projections ─────────────────────────────────────────────────────────────
app.get("/projections", async (c) => c.json(await kvGet(sqlOf(c), "projections_data", [])));
app.post("/projections", async (c) => {
  const b = await c.req.json();
  const row = {
    month: b.month,
    salary: b.salary ?? 0,
    bonus: b.bonus ?? 0,
    monthly_costs: b.monthly_costs ?? 0,
    housing_costs: b.housing_costs ?? 0,
    home_contributions: b.home_contributions ?? 0,
    savings: b.savings ?? 0,
    investments: b.investments ?? 0,
    other_pl: b.other_pl ?? 0,
    notes: b.notes ?? "",
  };
  return c.json(await upsertProjectionRow(sqlOf(c), row));
});

// ── Rent ────────────────────────────────────────────────────────────────────
app.get("/rent", async (c) => {
  // Without `year`, the window every view shares; with it (the Rent tab), that
  // window stretched back to cover the whole year.
  const year = c.req.query("year");
  const ranges = year === undefined ? [defaultRentRange()] : /^\d{4}$/.test(year) ? rentRangesForYear(Number(year)) : null;
  if (!ranges) return c.json({ detail: "year must be YYYY, no later than next year" }, 400);
  const data = await loadRentData(sqlOf(c));
  // The ranges never overlap, so their rows simply combine.
  data.reconciled = {};
  for (const range of ranges) Object.assign(data.reconciled, await reconcileRent(sqlOf(c), range));
  return c.json(data);
});
app.post("/rent", async (c) => {
  const b = await c.req.json();
  const entry: Record<string, any> = {};
  for (const [k, v] of Object.entries(b.entry ?? {})) {
    const item = v as any;
    entry[k] = {
      amount: item.amount ?? 0,
      paid: item.paid ?? false,
      // Null means "paid what was allocated" — kept distinct from a real £0.
      paid_amount: item.paid_amount ?? null,
      // The slice someone else covers. Null (not 0) means "not split", so the
      // cell keeps tracking the bill on its own.
      contribution: item.contribution ?? null,
      unlinked: item.unlinked ?? false,
      // Which side of a pot item this month landed on. Null (not false) means
      // the month never said, leaving the item's own default to answer.
      to_pot: item.to_pot == null ? null : Boolean(item.to_pot),
    };
  }
  return c.json(await upsertRentMonth(sqlOf(c), b.month, entry));
});

app.post("/rent/item", async (c) => {
  const b = await c.req.json();
  const label = String(b.label ?? "").trim();
  if (!label) return c.json({ detail: "label is required" }, 400);
  return c.json(
    await upsertRentItem(sqlOf(c), {
      key: b.key ? String(b.key) : undefined,
      label,
      saved: Boolean(b.saved),
      pot_default: b.pot_default == null ? undefined : Boolean(b.pot_default),
      // The client's month, not the Worker's: it's the user's calendar that counts.
      since: MONTH_RE.test(String(b.since ?? "")) ? String(b.since) : undefined,
      delete: Boolean(b.delete),
    }),
  );
});

app.post("/rent/pot", async (c) => {
  const b = await c.req.json();
  const settlements = (Array.isArray(b.settlements) ? b.settlements : [])
    .filter((s: any) => MONTH_RE.test(String(s?.month ?? "")))
    .map((s: any) => ({
      month: String(s.month),
      // Never negative: a negative part-payment would quietly add to the pot.
      bill: Math.max(0, round2(Number(s.bill) || 0)),
      note: String(s.note ?? ""),
      // Paid in part, the rest stays in the pot. Absent means a full settlement,
      // which is what every entry written before this existed was.
      ...(s.partial === true && { partial: true }),
      // What it moved to or from savings, frozen when recorded. Entries without
      // one predate it and are worked out from the months instead.
      ...(typeof s.diff === "number" && Number.isFinite(s.diff) && { diff: round2(s.diff) }),
    }));
  return c.json(await upsertRentPot(sqlOf(c), String(b.key), settlements));
});

// ── Remuneration ────────────────────────────────────────────────────────────
app.get("/remuneration", async (c) => c.json(await kvGet(sqlOf(c), "remuneration_data", [])));
app.post("/remuneration", async (c) => {
  const b = await c.req.json();
  // Null on a derived field means "use the calculated value" — kept distinct
  // from a real 0, so these can't be defaulted away.
  const num = (v: any) => (v == null || v === "" ? null : Number(v));
  const row = {
    period: String(b.period ?? "").trim() || "Untitled",
    gross: b.gross ?? 0,
    bonus: b.bonus ?? 0,
    pension_pct: b.pension_pct ?? 0,
    current: b.current ?? false,
    deductions: num(b.deductions),
    pension: num(b.pension),
    net_pa: num(b.net_pa),
    net_pm: num(b.net_pm),
  };
  const original = b.original_period ? String(b.original_period) : undefined;
  const index = Number.isInteger(b.index) ? Number(b.index) : undefined;
  return c.json(await upsertRemunerationRow(sqlOf(c), row, original, index));
});
app.delete("/remuneration/:period", async (c) =>
  c.json(await deleteRemunerationRow(sqlOf(c), decodeURIComponent(c.req.param("period")))),
);

// ── Archive ─────────────────────────────────────────────────────────────────
app.get("/archive", async (c) => {
  const keys = await kvKeysWithPrefix(sqlOf(c), "archive:");
  const months = keys.map((k) => k.split(":")[1]).filter((m) => MONTH_RE.test(m)).sort();
  return c.json(months);
});

app.get("/archive/:month", async (c) => {
  const month = c.req.param("month");
  const data = await kvGet(sqlOf(c), `archive:${month}`, null);
  if (data === null) return c.json({ detail: `No archive for ${month}` }, 404);
  return c.json(data);
});

app.post("/archive/:month", async (c) => {
  const month = c.req.param("month");
  const body = (await c.req.json()) as any[];
  await kvSet(sqlOf(c), `archive:${month}`, body);
  return c.json({ month, rows: body.length });
});

app.post("/archive/:month/recompute", async (c) => {
  const month = c.req.param("month");
  if (!MONTH_RE.test(month)) return c.json({ detail: "month must be YYYY-MM" }, 400);
  const txns = await serializeTransactions(sqlOf(c), month);
  const raw: Record<string, number> = {};
  for (const t of txns) {
    const cat = t.category;
    if (cat === "Uncategorized" || cat === "Rent & Utilities") continue;
    raw[cat] = (raw[cat] ?? 0) + t.amount;
  }
  const budgets = ((await kvGet<Record<string, any>>(sqlOf(c), "budgets", {}))[month]) ?? {};
  const archiveRows = MAIN_CATEGORIES.map((cat) => {
    const s = raw[cat] ?? 0;
    const spent = s < 0 ? round2(-s) : 0.0;
    const budget = budgets[cat] ?? 0;
    return {
      Category: cat,
      "Budget (£)": budget,
      "Spent (£)": spent,
      "Remaining (£)": round2(budget - spent),
    };
  });
  await kvSet(sqlOf(c), `archive:${month}`, archiveRows);
  return c.json(null);
});

// ── Balance ─────────────────────────────────────────────────────────────────
// Live per-account balances (auto-fetched default for the balance cards).
app.get("/account-balances", async (c) => c.json(await loadAccountBalances(sqlOf(c))));
// End-of-day balances from the daily history, e.g. the month's opening figure.
app.get("/account-balances/history/:day", async (c) => {
  const day = c.req.param("day");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day)))
    return c.json({ detail: "expected YYYY-MM-DD" }, 400);
  return c.json(await loadBalanceHistory(sqlOf(c), day));
});
app.get("/balance/:month", async (c) => {
  const month = c.req.param("month");
  const all = await kvGet<Record<string, any>>(sqlOf(c), "balance_data", {});
  // Santander replaced HSBC. Months saved before the switch hold the figure as
  // `hsbc`, so it is read as Santander's — dropping it would quietly lower
  // those months' Total Balance. The next save writes it back as `santander`.
  const { hsbc, hsbc_manual, nationwide, nationwide_manual, ...saved } = all[month] ?? {};
  if (hsbc !== undefined && saved.santander === undefined) {
    saved.santander = hsbc;
    saved.santander_manual = Boolean(hsbc_manual);
  }
  // Likewise Lloyds replaced Nationwide (November 2026).
  if (nationwide !== undefined && saved.lloyds === undefined) {
    saved.lloyds = nationwide;
    saved.lloyds_manual = Boolean(nationwide_manual);
  }
  return c.json({ month, ...BALANCE_DEFAULTS, ...saved });
});
app.put("/balance/:month", async (c) => {
  const month = c.req.param("month");
  const b = await c.req.json();
  const saved = await saveBalance(sqlOf(c), month, b);
  return c.json({ month, ...saved });
});

// ── Parity & account planning ──────────────────────────────────────────────
app.get("/parity-settings", async (c) => c.json(await loadParitySettings(sqlOf(c))));
app.put("/parity-settings", async (c) => {
  const body = await c.req.json().catch(() => undefined);
  if (!body || typeof body !== "object") return c.json({ detail: "expected a JSON object" }, 400);
  return c.json(await saveParitySettings(sqlOf(c), body));
});
app.get("/direct-debits", async (c) => c.json(await loadDirectDebits(sqlOf(c))));
app.put("/direct-debits", async (c) => {
  // Malformed input must be refused, not sanitised into [] — that would wipe the list.
  const body = await c.req.json().catch(() => undefined);
  if (!Array.isArray(body)) return c.json({ detail: "expected a JSON array" }, 400);
  return c.json(await saveDirectDebits(sqlOf(c), body));
});
app.get("/repayment-ticks", async (c) => c.json(await loadRepaymentTicks(sqlOf(c))));
app.put("/repayment-ticks", async (c) => {
  const body = await c.req.json().catch(() => undefined);
  if (!body || typeof body !== "object" || Array.isArray(body)) return c.json({ detail: "expected a JSON object" }, 400);
  return c.json(await saveRepaymentTicks(sqlOf(c), body));
});

// ── Planner ─────────────────────────────────────────────────────────────────
app.get("/planner", async (c) => c.json(await kvGet(sqlOf(c), "planner_data", {})));
app.get("/planner/:month", async (c) => {
  const month = c.req.param("month");
  const all = await kvGet<Record<string, any>>(sqlOf(c), "planner_data", {});
  const e = all[month];
  return c.json({ month, days_off: e?.days_off ?? [], budgets: e?.budgets ?? {} });
});
app.put("/planner/:month", async (c) => {
  const month = c.req.param("month");
  const b = await c.req.json();
  const saved = await savePlanner(sqlOf(c), month, b.days_off ?? [], b.budgets ?? {});
  return c.json({ month, ...saved });
});

// ── Notes ───────────────────────────────────────────────────────────────────
app.get("/notes", async (c) => c.json(await kvGet(sqlOf(c), "notes", [])));
app.post("/notes", async (c) => c.json(await upsertNote(sqlOf(c), await c.req.json())));
app.delete("/notes/:note_id", async (c) =>
  c.json(await deleteNote(sqlOf(c), c.req.param("note_id"))),
);

// ── Worksheet ───────────────────────────────────────────────────────────────
app.get("/worksheet", async (c) => c.json(await kvGet(sqlOf(c), "worksheet", { data: [] })));
app.put("/worksheet", async (c) => {
  const b = await c.req.json();
  return c.json(await saveWorksheet(sqlOf(c), { data: b.data ?? [] }));
});

// ── Travel ──────────────────────────────────────────────────────────────────
app.get("/travel", async (c) => c.json(await loadTravel(sqlOf(c))));
// Today's rate for a new trip: local units per £1. Fetched once when the trip is
// set up; the trip stores the number, so it never moves afterwards.
app.get("/travel/rate/:currency", async (c) => {
  const currency = c.req.param("currency").toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return c.json({ error: "Bad currency code" }, 400);
  if (currency === "GBP") return c.json({ currency, rate: 1, as_of: null });
  const res = await fetch("https://open.er-api.com/v6/latest/GBP");
  const body = (await res.json().catch(() => null)) as
    | { result?: string; rates?: Record<string, number>; time_last_update_unix?: number }
    | null;
  const rate = body?.result === "success" ? body.rates?.[currency] : undefined;
  if (!res.ok || !rate) return c.json({ error: `No rate for ${currency}` }, 502);
  const asOf = body?.time_last_update_unix
    ? new Date(body.time_last_update_unix * 1000).toISOString().slice(0, 10)
    : null;
  return c.json({ currency, rate: Math.round(rate * 10_000) / 10_000, as_of: asOf });
});
// A lost write race is 409 (retry later); anything else thrown by the store is
// a bad request, e.g. an expense for a trip that no longer exists.
const travelWrite = async (c: any, write: () => Promise<unknown>) => {
  try {
    return c.json(await write());
  } catch (e) {
    const status = e instanceof TravelConflictError || e instanceof TravelLinkError ? 409 : 400;
    return c.json({ error: e instanceof Error ? e.message : String(e) }, status);
  }
};
app.post("/travel/trips", async (c) => {
  const body = await c.req.json();
  return travelWrite(c, () => upsertTrip(sqlOf(c), body));
});
app.post("/travel/trips/:trip_id/plan", async (c) => {
  const body = await c.req.json();
  return travelWrite(c, () => setTripPlanLine(sqlOf(c), c.req.param("trip_id"), body));
});
app.delete("/travel/trips/:trip_id", (c) =>
  travelWrite(c, () => deleteTrip(sqlOf(c), c.req.param("trip_id"))),
);
app.post("/travel/expenses", async (c) => {
  const body = await c.req.json();
  return travelWrite(c, () => upsertTripExpense(sqlOf(c), body));
});
app.post("/travel/expenses/batch", async (c) => {
  const body = await c.req.json();
  if (!Array.isArray(body)) return c.json({ error: "Expected an array of expenses" }, 400);
  const restore = c.req.query("restore") === "1";
  return travelWrite(c, () => upsertTripExpenses(sqlOf(c), body, { restore }));
});
app.delete("/travel/expenses/:expense_id", (c) =>
  travelWrite(c, () => deleteTripExpense(sqlOf(c), c.req.param("expense_id"))),
);

// ── Hidden transactions (per month) ─────────────────────────────────────────
app.get("/hidden", async (c) => c.json(await loadHidden(sqlOf(c))));
app.put("/hidden/:month", async (c) => {
  const month = c.req.param("month");
  const ids = (await c.req.json()) as string[];
  return c.json(await saveHiddenMonth(sqlOf(c), month, ids));
});

// Workers entry: /api/* → Hono; everything else → static SPA assets.
export default {
  async fetch(request: Request, env: Bindings, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api")) {
      return app.fetch(request, env, ctx);
    }
    return env.ASSETS.fetch(request);
  },
};
