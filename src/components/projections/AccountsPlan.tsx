import { useRef, useState } from "react";
import { useCurrentParity } from "../../hooks/useParityCheck";
import { useDirectDebits, useSaveDirectDebits } from "../../hooks/usePlan";
import { useBudget } from "../../hooks/useBudget";
import type { DebitSource, DirectDebit } from "../../api/plan";
import { accountNeeds, DEBIT_ACCOUNTS, debitAccountLabel, newDebitId, resolveDebit, type AccountNeed } from "../../lib/directDebits";
import { effectiveBalance } from "../../lib/balances";
import { salaryCredits } from "../../lib/parity";
import { addMonths } from "../../lib/savingsGoal";
import { gbp, gbp0, formatMonthLabel } from "../../lib/format";
import { MAIN_CATEGORIES } from "../../types/categories";
import type { RentData } from "../../types/rent";
import { QueryState } from "../common";
import Select from "../Select";

const SURFACE = "rounded-3xl bg-white ring-1 ring-gray-100 dark:bg-gray-900 dark:ring-gray-800";
const LABEL = "text-[10px] font-semibold uppercase tracking-[0.14em] text-gray-400";
const GOOD = "text-[#5d7a45] dark:text-[#a9c48f]";
const BAD = "text-[#c9584f] dark:text-[#e8938a]";
const ACCOUNT_OPTIONS = DEBIT_ACCOUNTS.map((a) => ({ value: a.key, label: a.label }));

/** Rent-tab items that can be a direct debit: not rent (paid by hand on payday), not pots. */
const debitableItems = (rent: RentData) =>
  (rent.items ?? []).filter((it) => it.key !== "flat" && !it.saved && !it.pot_default);

function sourceOptions(rent: RentData) {
  return [
    { value: "fixed", label: "A fixed amount" },
    ...debitableItems(rent).map((it) => ({ value: `rent:${it.key}`, label: `Rent tab · ${it.label}` })),
    ...MAIN_CATEGORIES.map((c) => ({ value: `category:${c}`, label: `Budget · ${c}` })),
  ];
}

function parseSource(v: string, amount: number): DebitSource {
  if (v.startsWith("rent:")) return { kind: "rent", key: v.slice(5) };
  if (v.startsWith("category:")) return { kind: "category", name: v.slice(9) };
  return { kind: "fixed", amount };
}

function sourceLabel(s: DebitSource, rent: RentData) {
  if (s.kind === "rent") return `Rent tab · ${rent.items.find((i) => i.key === s.key)?.label ?? s.key}`;
  if (s.kind === "category") return `Budget · ${s.name}`;
  return "Fixed amount";
}

/** A text input that saves on blur / Enter and reverts on Escape. */
function InlineText({
  value,
  onCommit,
  placeholder,
  className = "",
  ariaLabel,
}: {
  value: string;
  onCommit: (v: string) => void;
  placeholder?: string;
  className?: string;
  ariaLabel: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  // Escape blurs straight away, and the blur handler would still see the typed
  // text in this render's closure — so it has to be told to discard it.
  const cancelled = useRef(false);
  return (
    <input
      type="text"
      aria-label={ariaLabel}
      value={draft ?? value}
      placeholder={placeholder}
      onFocus={() => {
        cancelled.current = false;
        setDraft(value);
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (!cancelled.current && draft != null && draft.trim() !== value) onCommit(draft.trim());
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          cancelled.current = true;
          setDraft(null);
          (e.target as HTMLInputElement).blur();
        }
      }}
      className={`min-w-0 rounded-lg bg-transparent px-2 py-1 text-sm outline-none ring-1 ring-transparent hover:ring-gray-200 focus:ring-gray-300 dark:hover:ring-gray-700 dark:focus:ring-gray-600 ${className}`}
    />
  );
}

function AccountCard({ a, nextMonth }: { a: AccountNeed; nextMonth: string }) {
  const short = a.spare < -0.005;
  return (
    <div className={`${SURFACE} flex flex-col p-4`}>
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-bold text-gray-800 dark:text-gray-100">{a.label}</p>
        <p className="text-lg font-extrabold tabular-nums text-gray-900 dark:text-white">{gbp0(a.balance)}</p>
      </div>
      {a.debits.length ? (
        <ul className="mt-2 space-y-1 text-xs">
          {a.debits.map((d) => (
            <li key={`${d.debit.id}-${d.month}`} className={`flex justify-between gap-2 ${d.paid ? "text-gray-400 line-through decoration-gray-300" : "text-gray-600 dark:text-gray-300"}`}>
              <span className="min-w-0 truncate">
                {d.debit.label}
                {d.month === nextMonth && <span className="ml-1 text-gray-400 no-underline">· {formatMonthLabel(d.month).split(" ")[0]}</span>}
              </span>
              <span className="shrink-0 tabular-nums">{gbp(d.amount)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-xs text-gray-400">No direct debits.</p>
      )}
      <div className="mt-auto flex items-baseline justify-between border-t border-gray-100 pt-2 text-xs dark:border-gray-800">
        <span className="text-gray-500 dark:text-gray-400">Still to go out {gbp0(a.needed)}</span>
        <span className={`font-bold tabular-nums ${short ? BAD : GOOD}`}>
          {short ? `Short ${gbp0(-a.spare)}` : `Spare ${gbp0(a.spare)}`}
        </span>
      </div>
    </div>
  );
}

/**
 * Projections → Accounts: do the balances cover the month, and does each
 * account hold enough for the direct debits that come out of it?
 */
export default function AccountsPlan() {
  const p = useCurrentParity();
  const ddQuery = useDirectDebits();
  const saveDd = useSaveDirectDebits();
  const nextBudget = useBudget(addMonths(p.month, 1));
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ label: "", source: "fixed", amount: "", account: "monzo", day: "", match: "" });
  // Only the deleted debit and where it sat — Undo puts it back into whatever
  // the list is by then, so edits made since aren't rolled back.
  const [undo, setUndo] = useState<{ debit: DirectDebit; index: number } | null>(null);

  if (p.loading || !ddQuery.data) {
    const error = (p.loading ? p.error : null) || ddQuery.error;
    return (
      <QueryState isLoading={!error} error={error}>
        {null}
      </QueryState>
    );
  }

  const { month, result, rent, values, live, transactions, budgets } = p;
  const debits = ddQuery.data;
  const nextMonth = addMonths(month, 1);
  const salaryLanded = salaryCredits(transactions).length > 0;

  const balances: Record<string, number> = {};
  for (const a of DEBIT_ACCOUNTS) balances[a.key] = effectiveBalance(a.key, values, live, true);
  const needsInput = {
    debits,
    rent,
    budgets: { current: budgets, next: nextBudget.data?.budgets ?? {} },
    transactions,
    month,
    today: new Date().getDate(),
    salaryLanded,
    balances,
  };
  const needs = accountNeeds(needsInput);

  const save = (list: DirectDebit[]) => saveDd.mutate(list);
  const update = (id: string, patch: Partial<DirectDebit>) =>
    save(debits.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  const remove = (d: DirectDebit) => {
    setUndo({ debit: d, index: debits.findIndex((x) => x.id === d.id) });
    save(debits.filter((x) => x.id !== d.id));
  };
  const restore = () => {
    if (!undo) return;
    if (!debits.some((x) => x.id === undo.debit.id)) {
      const at = Math.min(Math.max(undo.index, 0), debits.length);
      save([...debits.slice(0, at), undo.debit, ...debits.slice(at)]);
    }
    setUndo(null);
  };
  const add = () => {
    const label = form.label.trim();
    const amount = Math.round(Number(form.amount) * 100) / 100;
    if (!label || (form.source === "fixed" && !(amount > 0))) return;
    const day = Number(form.day);
    const dd: DirectDebit = {
      id: newDebitId(label, new Set(debits.map((d) => d.id))),
      label,
      account: form.account,
      source: parseSource(form.source, amount),
      ...(form.match.trim() && { match: form.match.trim() }),
      ...(Number.isInteger(day) && day >= 1 && day <= 31 && { day }),
    };
    save([...debits, dd]);
    setForm({ label: "", source: "fixed", amount: "", account: form.account, day: "", match: "" });
    setAdding(false);
  };

  // Position: the same numbers as the Budget tab's parity check.
  const covered = result.difference >= -0.5;
  const salaryCause = result.causes.find((c) => c.id === "salary");
  const parityNote =
    result.level === "orange"
      ? `${gbp0(Math.abs(result.unexplained))} of this isn't explained yet — see the Budget tab.`
      : result.level === "green"
        ? "Every pound of the difference has a known cause (Budget tab)."
        : "Remaining matches Total Balance exactly.";
  const opts = sourceOptions(rent);

  return (
    <div className="space-y-5">
      {/* This month's position */}
      <section className={`${SURFACE} p-5 sm:p-6`}>
        <p className={LABEL}>{formatMonthLabel(month)} · do the balances cover it?</p>
        <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
          {[
            ["In your accounts", result.totalBalance + result.leftToPay.total, "Marcus included"],
            ["Bills still to pay", result.leftToPay.total, "Left to Pay"],
            ["Budget left", result.remaining, result.remaining < 0 ? "over budget" : "Remaining"],
          ].map(([label, v, sub]) => (
            <div key={label as string}>
              <p className="text-xs text-gray-500 dark:text-gray-400">{label}</p>
              <p className="text-lg font-bold tabular-nums text-gray-900 dark:text-white">{gbp0(v as number)}</p>
              <p className="text-[11px] text-gray-400">{sub}</p>
            </div>
          ))}
          {/* Only call it spare once the difference is fully explained — an
              unexplained surplus is something to chase, not money to spend. */}
          {result.level === "orange" ? (
            <div>
              <p className="text-xs text-gray-500 dark:text-gray-400">Difference</p>
              <p className="text-lg font-extrabold tabular-nums text-[#8a5a1c] dark:text-[#e8c38f]">
                {result.difference < 0 ? "−" : "+"}
                {gbp0(Math.abs(result.difference))}
              </p>
              <p className="text-[11px] text-gray-400">not yet explained</p>
            </div>
          ) : (
            <div>
              <p className="text-xs text-gray-500 dark:text-gray-400">{covered ? "Covered, with" : "Short by"}</p>
              <p className={`text-lg font-extrabold tabular-nums ${covered ? GOOD : BAD}`}>{gbp0(Math.abs(result.difference))}</p>
              <p className="text-[11px] text-gray-400">{covered ? "to spare" : "move money in"}</p>
            </div>
          )}
        </div>
        <p className="mt-4 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
          {parityNote}
          {salaryCause &&
            ` It includes ${gbp0(salaryCause.amount)} of salary that's ${formatMonthLabel(nextMonth).split(" ")[0]}'s money, so it isn't spare.`}
        </p>
      </section>

      {/* Per account */}
      <section>
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-extrabold tracking-tight text-gray-900 dark:text-white">What each account needs</h2>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Direct debits due before your next payday
            {salaryLanded ? ` — the rest of ${formatMonthLabel(month).split(" ")[0]} and all of ${formatMonthLabel(nextMonth).split(" ")[0]}` : ""}.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {needs.map((a) => (
            <AccountCard key={a.key} a={a} nextMonth={nextMonth} />
          ))}
        </div>
      </section>

      {/* Direct debits editor */}
      <section className={`${SURFACE} overflow-hidden`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-4 py-3 dark:border-gray-800 sm:px-6 sm:py-4">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-gray-400">Direct debits</h2>
            <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
              Change the account whenever you move a debit. Linked amounts follow the Rent tab or your budget.
            </p>
          </div>
          {!adding && (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="rounded-2xl bg-gray-900 px-3 py-1.5 text-xs font-semibold text-white dark:bg-white dark:text-gray-900"
            >
              + Add
            </button>
          )}
        </div>

        {undo && (
          <div className="flex items-center justify-between gap-3 bg-gray-50 px-4 py-2 text-xs dark:bg-gray-800/60 sm:px-6">
            <span className="text-gray-600 dark:text-gray-300">Deleted {undo.debit.label}.</span>
            <span className="flex gap-3">
              <button type="button" className="font-semibold text-gray-900 underline dark:text-white" onClick={restore}>
                Undo
              </button>
              <button type="button" className="text-gray-400" onClick={() => setUndo(null)} aria-label="Dismiss">
                ✕
              </button>
            </span>
          </div>
        )}

        <ul className="divide-y divide-gray-100 dark:divide-gray-800">
          {debits.map((d) => {
            const resolved = resolveDebit(d, month, needsInput);
            return (
              <li key={d.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-2.5 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_9rem_7rem_2rem] sm:px-6">
                <div className="min-w-0">
                  <InlineText value={d.label} ariaLabel="Name" className="-ml-2 w-full font-semibold text-gray-800 dark:text-gray-100" onCommit={(v) => v && update(d.id, { label: v })} />
                </div>
                <div className="flex justify-end sm:order-last">
                  <button
                    type="button"
                    onClick={() => remove(d)}
                    aria-label={`Delete ${d.label}`}
                    className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-[#c9584f] dark:hover:bg-gray-800"
                  >
                    <svg viewBox="0 0 16 16" fill="currentColor" className="h-4 w-4" aria-hidden>
                      <path d="M6.5 1.75a.75.75 0 0 0-.75.75V3H3a.75.75 0 0 0 0 1.5h.3l.7 8.6A1.75 1.75 0 0 0 5.75 14.7h4.5A1.75 1.75 0 0 0 12 13.1l.7-8.6h.3a.75.75 0 0 0 0-1.5h-2.75v-.5a.75.75 0 0 0-.75-.75h-3Zm2.25 1.25h-1.5v-.25h1.5V3Z" />
                    </svg>
                  </button>
                </div>
                <div className="col-span-2 min-w-0 text-xs text-gray-500 dark:text-gray-400 sm:col-span-1">
                  <span>{sourceLabel(d.source, rent)}</span>
                  {d.source.kind !== "rent" && (
                    <span className="ml-1 inline-flex items-center">
                      · shows as
                      <InlineText value={d.match ?? ""} placeholder="bank text" ariaLabel="Shows in the bank as" className="ml-0.5 w-24 text-xs" onCommit={(v) => update(d.id, { match: v || undefined })} />
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 text-sm tabular-nums">
                  {d.source.kind === "fixed" ? (
                    // Pence matter here (£11.99), so not the whole-pound MoneyInput.
                    <InlineText
                      value={d.source.amount.toFixed(2)}
                      ariaLabel={`${d.label} amount`}
                      className="w-24 tabular-nums"
                      onCommit={(v) => {
                        const n = Math.round(Number(v.replace(/[£,\s]/g, "")) * 100) / 100;
                        if (Number.isFinite(n) && n >= 0) update(d.id, { source: { kind: "fixed", amount: n } });
                      }}
                    />
                  ) : (
                    <span className="px-2 text-gray-700 dark:text-gray-200">{gbp(resolved.amount)}</span>
                  )}
                  {resolved.paid && <span className={`text-xs ${GOOD}`}>paid</span>}
                </div>
                <div>
                  <Select
                    value={d.account}
                    ariaLabel={`${d.label} account`}
                    options={
                      // An account saved before the app knows it (e.g. Lloyds) stays selectable.
                      ACCOUNT_OPTIONS.some((o) => o.value === d.account)
                        ? ACCOUNT_OPTIONS
                        : [...ACCOUNT_OPTIONS, { value: d.account, label: debitAccountLabel(d.account) }]
                    }
                    onChange={(v) => update(d.id, { account: v })} className="w-full rounded-lg px-2 py-1 text-sm text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-800" />
                </div>
              </li>
            );
          })}
          {debits.length === 0 && <li className="px-4 py-6 text-center text-sm text-gray-400 sm:px-6">No direct debits yet.</li>}
        </ul>

        {adding && (
          <div className="border-t border-gray-100 bg-gray-50/60 px-4 py-4 dark:border-gray-800 dark:bg-gray-800/30 sm:px-6">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_7rem_9rem]">
              <label className="col-span-2 text-xs text-gray-500 sm:col-span-1">
                Name
                <input
                  autoFocus
                  value={form.label}
                  onChange={(e) => setForm({ ...form, label: e.target.value })}
                  onKeyDown={(e) => e.key === "Enter" && add()}
                  placeholder="e.g. Spotify"
                  className="mt-1 w-full rounded-xl bg-white px-3 py-2 text-sm text-gray-900 ring-1 ring-gray-200 outline-none focus:ring-gray-400 dark:bg-gray-900 dark:text-white dark:ring-gray-700"
                />
              </label>
              <div className="col-span-2 text-xs text-gray-500 sm:col-span-1">
                Amount comes from
                <Select value={form.source} ariaLabel="Amount comes from" options={opts} onChange={(v) => setForm({ ...form, source: v })} className="mt-1 w-full rounded-xl bg-white px-3 py-2 text-sm text-gray-900 ring-1 ring-gray-200 dark:bg-gray-900 dark:text-white dark:ring-gray-700" />
              </div>
              {form.source === "fixed" && (
                <label className="text-xs text-gray-500">
                  Amount
                  <input
                    inputMode="decimal"
                    value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: e.target.value.replace(/[^0-9.]/g, "") })}
                    placeholder="£0.00"
                    className="mt-1 w-full rounded-xl bg-white px-3 py-2 text-sm text-gray-900 ring-1 ring-gray-200 outline-none focus:ring-gray-400 dark:bg-gray-900 dark:text-white dark:ring-gray-700"
                  />
                </label>
              )}
              <div className="text-xs text-gray-500">
                From account
                <Select value={form.account} ariaLabel="From account" options={ACCOUNT_OPTIONS} onChange={(v) => setForm({ ...form, account: v })} className="mt-1 w-full rounded-xl bg-white px-3 py-2 text-sm text-gray-900 ring-1 ring-gray-200 dark:bg-gray-900 dark:text-white dark:ring-gray-700" />
              </div>
              <label className="text-xs text-gray-500">
                Day (optional)
                <input
                  inputMode="numeric"
                  value={form.day}
                  onChange={(e) => setForm({ ...form, day: e.target.value.replace(/\D/g, "").slice(0, 2) })}
                  placeholder="1–31"
                  className="mt-1 w-full rounded-xl bg-white px-3 py-2 text-sm text-gray-900 ring-1 ring-gray-200 outline-none focus:ring-gray-400 dark:bg-gray-900 dark:text-white dark:ring-gray-700"
                />
              </label>
              {!form.source.startsWith("rent:") && (
                <label className="col-span-2 text-xs text-gray-500">
                  Shows in the bank as (optional)
                  <input
                    value={form.match}
                    onChange={(e) => setForm({ ...form, match: e.target.value })}
                    placeholder="e.g. SPOTIFY"
                    className="mt-1 w-full rounded-xl bg-white px-3 py-2 text-sm text-gray-900 ring-1 ring-gray-200 outline-none focus:ring-gray-400 dark:bg-gray-900 dark:text-white dark:ring-gray-700"
                  />
                </label>
              )}
            </div>
            <div className="mt-3 flex justify-end gap-2">
              <button type="button" onClick={() => setAdding(false)} className="rounded-2xl px-3 py-1.5 text-xs font-semibold text-gray-500">
                Cancel
              </button>
              <button
                type="button"
                onClick={add}
                disabled={!form.label.trim() || (form.source === "fixed" && !(Number(form.amount) > 0))}
                className="rounded-2xl bg-gray-900 px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-40 dark:bg-white dark:text-gray-900"
              >
                Add direct debit
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
