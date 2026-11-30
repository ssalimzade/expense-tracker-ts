import { useState } from "react";
import type { DebitSource, DirectDebit } from "../../api/plan";
import { useSaveDirectDebits } from "../../hooks/usePlan";
import { DEBIT_ACCOUNTS, debitAccountLabel, newDebitId, resolveDebit, type NeedsInput } from "../../lib/directDebits";
import { gbp } from "../../lib/format";
import { rentCell } from "../../lib/rent";
import { MAIN_CATEGORIES } from "../../types/categories";
import type { RentData } from "../../types/rent";
import Select from "../Select";

const ACCOUNT_OPTIONS = DEBIT_ACCOUNTS.map((a) => ({ value: a.key, label: a.label }));
const FIELD =
  "mt-1 w-full rounded-xl bg-white px-3 py-2 text-sm text-gray-900 ring-1 ring-gray-200 outline-none focus:ring-gray-400 dark:bg-gray-900 dark:text-white dark:ring-gray-700";

/** 1 → "1st", 12 → "12th", 22 → "22nd". */
const ordinal = (n: number) =>
  `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"}`;

/** Each bank its own muted colour, so which account a debit leaves is clear at a glance. */
const ACCOUNT_TONE: Record<string, string> = {
  lloyds: "bg-[#8fae73]/15 text-[#5d7a45] ring-[#8fae73]/40 dark:text-[#a9c48f]",
  santander: "bg-[#7fb0e0]/15 text-[#3f6f9e] ring-[#7fb0e0]/40 dark:text-[#a9cdf0]",
  monzo: "bg-[#9d88cf]/15 text-[#6a55a0] ring-[#9d88cf]/40 dark:text-[#c3b5ea]",
  chase: "bg-[#5fa8a8]/15 text-[#2f7676] ring-[#5fa8a8]/40 dark:text-[#93cccc]",
};

function AccountPill({ account }: { account: string }) {
  const tone = ACCOUNT_TONE[account] ?? "bg-gray-100 text-gray-600 ring-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:ring-gray-700";
  return (
    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ring-1 ${tone}`}>
      {debitAccountLabel(account)}
    </span>
  );
}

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

const sourceValue = (s: DebitSource) =>
  s.kind === "rent" ? `rent:${s.key}` : s.kind === "category" ? `category:${s.name}` : "fixed";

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

interface Draft {
  label: string;
  source: string;
  amount: string;
  account: string;
  day: string;
  match: string;
}

const draftOf = (d?: DirectDebit): Draft => ({
  label: d?.label ?? "",
  source: d ? sourceValue(d.source) : "fixed",
  amount: d?.source.kind === "fixed" ? String(d.source.amount) : "",
  account: d?.account ?? "monzo",
  day: d?.day ? String(d.day) : "",
  match: d?.match ?? "",
});

/** Add or edit one debit. Everything about it lives in this one form. */
function DebitForm({
  initial,
  rent,
  onSave,
  onCancel,
  onDelete,
}: {
  initial?: DirectDebit;
  rent: RentData;
  onSave: (d: Omit<DirectDebit, "id">) => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const [f, setF] = useState<Draft>(() => draftOf(initial));
  const amount = Math.round(Number(f.amount) * 100) / 100;
  const valid = !!f.label.trim() && (f.source !== "fixed" || amount > 0);
  const accountOptions = ACCOUNT_OPTIONS.some((o) => o.value === f.account)
    ? ACCOUNT_OPTIONS
    : [...ACCOUNT_OPTIONS, { value: f.account, label: debitAccountLabel(f.account) }];
  const submit = () => {
    if (!valid) return;
    const day = Number(f.day);
    onSave({
      label: f.label.trim(),
      account: f.account,
      source: parseSource(f.source, amount),
      ...(f.match.trim() && !f.source.startsWith("rent:") && { match: f.match.trim() }),
      ...(Number.isInteger(day) && day >= 1 && day <= 31 && { day }),
    });
  };
  return (
    <div className="bg-gray-50/70 px-4 py-4 dark:bg-gray-800/30 sm:px-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className="col-span-2 text-xs text-gray-500">
          Name
          <input
            autoFocus
            value={f.label}
            onChange={(e) => setF({ ...f, label: e.target.value })}
            onKeyDown={(e) => e.key === "Enter" && submit()}
            placeholder="e.g. Spotify"
            className={FIELD}
          />
        </label>
        <div className="col-span-2 text-xs text-gray-500">
          From account
          <Select value={f.account} ariaLabel="From account" options={accountOptions} onChange={(v) => setF({ ...f, account: v })} className={FIELD} />
        </div>
        <div className="col-span-2 text-xs text-gray-500">
          Amount comes from
          <Select value={f.source} ariaLabel="Amount comes from" options={sourceOptions(rent)} onChange={(v) => setF({ ...f, source: v })} className={FIELD} />
        </div>
        {f.source === "fixed" && (
          <label className="text-xs text-gray-500">
            Amount
            <input
              inputMode="decimal"
              value={f.amount}
              onChange={(e) => setF({ ...f, amount: e.target.value.replace(/[^0-9.]/g, "") })}
              placeholder="£0.00"
              className={FIELD}
            />
          </label>
        )}
        <label className="text-xs text-gray-500">
          Day of month
          <input
            inputMode="numeric"
            value={f.day}
            onChange={(e) => setF({ ...f, day: e.target.value.replace(/\D/g, "").slice(0, 2) })}
            placeholder="optional"
            className={FIELD}
          />
        </label>
        {!f.source.startsWith("rent:") && (
          <label className="col-span-2 text-xs text-gray-500">
            Shows in the bank as
            <input
              value={f.match}
              onChange={(e) => setF({ ...f, match: e.target.value })}
              placeholder="optional, e.g. SPOTIFY — marks it paid"
              className={FIELD}
            />
          </label>
        )}
      </div>
      <div className="mt-4 flex items-center gap-2">
        {onDelete && (
          <button type="button" onClick={onDelete} className="rounded-2xl px-3 py-1.5 text-xs font-semibold text-[#c9584f] hover:bg-[#c9584f]/10">
            Delete
          </button>
        )}
        <span className="flex-1" />
        <button type="button" onClick={onCancel} className="rounded-2xl px-3 py-1.5 text-xs font-semibold text-gray-500">
          Cancel
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={!valid}
          className="rounded-2xl bg-gray-900 px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-40 dark:bg-white dark:text-gray-900"
        >
          {initial ? "Save" : "Add"}
        </button>
      </div>
    </div>
  );
}

/**
 * The direct debits behind the top-up steps: one line each, tap to change it.
 * Linked amounts follow the Rent tab or the budget on their own.
 */
export default function DebitsEditor({
  debits,
  rent,
  needsInput,
  month,
}: {
  debits: DirectDebit[];
  rent: RentData;
  needsInput: NeedsInput;
  /** The month whose amounts to show — the coming one once the salary is in. */
  month: string;
}) {
  // What the debit comes to, before anything's paid: a paid bill would show
  // what went out (£0 for one ticked without a figure), not what it costs.
  const amountOf = (d: DirectDebit) => {
    if (d.source.kind !== "rent") return resolveDebit(d, month, needsInput).amount;
    return rentCell(rent, month, d.source.key).amount || rentCell(rent, needsInput.month, d.source.key).amount || 0;
  };
  const save = useSaveDirectDebits();
  const [editing, setEditing] = useState<string | null>(null); // id, or "new"
  // Only the deleted debit and where it sat — Undo puts it back into whatever
  // the list is by then, so edits made since aren't rolled back.
  const [undo, setUndo] = useState<{ debit: DirectDebit; index: number } | null>(null);

  const remove = (d: DirectDebit) => {
    setUndo({ debit: d, index: debits.findIndex((x) => x.id === d.id) });
    save.mutate(debits.filter((x) => x.id !== d.id));
    setEditing(null);
  };
  const restore = () => {
    if (undo && !debits.some((x) => x.id === undo.debit.id)) {
      const at = Math.min(Math.max(undo.index, 0), debits.length);
      save.mutate([...debits.slice(0, at), undo.debit, ...debits.slice(at)]);
    }
    setUndo(null);
  };

  return (
    <div>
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
        {/* In the order they're taken: 1st, then 14th, then 28th; no day last. */}
        {[...debits].sort((a, b) => (a.day ?? 99) - (b.day ?? 99)).map((d) =>
          editing === d.id ? (
            <li key={d.id}>
              <DebitForm
                initial={d}
                rent={rent}
                onCancel={() => setEditing(null)}
                onDelete={() => remove(d)}
                onSave={(v) => {
                  save.mutate(debits.map((x) => (x.id === d.id ? { id: d.id, ...v } : x)));
                  setEditing(null);
                }}
              />
            </li>
          ) : (
            <li key={d.id} className="flex items-center gap-2 pr-4 hover:bg-gray-50 dark:hover:bg-gray-800/40 sm:gap-3 sm:pr-6">
              <button type="button" onClick={() => setEditing(d.id)} className="min-w-0 flex-1 py-3.5 pl-4 text-left sm:pl-6">
                {/* The bank pill sits by the name; on phones it drops to the line below so the name has room. */}
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-sm font-semibold text-gray-800 dark:text-gray-100">{d.label}</span>
                  <span className="max-sm:hidden">
                    <AccountPill account={d.account} />
                  </span>
                </span>
                <span className="mt-1 flex min-w-0 items-center gap-2 text-[11px] text-gray-400">
                  <span className="sm:hidden">
                    <AccountPill account={d.account} />
                  </span>
                  <span className="truncate max-sm:hidden">{sourceLabel(d.source, rent)}</span>
                </span>
              </button>
              {/* When it's usually taken — changed right here. */}
              <label className="shrink-0">
                <span className="sr-only">{d.label} is taken on</span>
                <select
                  value={d.day ?? ""}
                  onChange={(e) => {
                    const day = e.target.value ? Number(e.target.value) : undefined;
                    save.mutate(debits.map((x) => (x.id === d.id ? { ...x, day } : x)));
                  }}
                  // One width for every day, so the pickers line up down the list.
                  className="w-36 cursor-pointer appearance-none rounded-lg bg-gray-100 px-2 py-1 text-center text-xs font-semibold text-gray-600 outline-none ring-1 ring-transparent hover:ring-gray-300 focus:ring-gray-400 dark:bg-gray-800 dark:text-gray-300 dark:hover:ring-gray-600"
                >
                  <option value="">Day not set</option>
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {ordinal(n)} of each month
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                onClick={() => setEditing(d.id)}
                className="flex shrink-0 items-center gap-2 py-3.5 text-sm tabular-nums text-gray-700 dark:text-gray-200"
                aria-label={`Edit ${d.label}`}
              >
                {/* A fixed column, so £13.00 and £132.00 leave the day pickers level. */}
                <span className="w-[4.5rem] text-right">{gbp(amountOf(d))}</span>
                <svg viewBox="0 0 16 16" fill="currentColor" className="h-4 w-4 shrink-0 text-gray-300" aria-hidden>
                  <path d="M6.2 4.2a.75.75 0 0 1 1.06 0l3.27 3.27a.75.75 0 0 1 0 1.06L7.26 11.8a.75.75 0 1 1-1.06-1.06L8.94 8 6.2 5.26a.75.75 0 0 1 0-1.06Z" />
                </svg>
              </button>
            </li>
          ),
        )}
        {debits.length === 0 && editing !== "new" && <li className="px-4 py-6 text-center text-sm text-gray-400 sm:px-6">No direct debits yet.</li>}
      </ul>
      {editing === "new" ? (
        <div className="border-t border-gray-100 dark:border-gray-800">
          <DebitForm
            rent={rent}
            onCancel={() => setEditing(null)}
            onSave={(v) => {
              save.mutate([...debits, { id: newDebitId(v.label, new Set(debits.map((d) => d.id))), ...v }]);
              setEditing(null);
            }}
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setEditing("new")}
          className="w-full border-t border-gray-100 px-4 py-3 text-left text-sm font-semibold text-gray-600 hover:bg-gray-50 dark:border-gray-800 dark:text-gray-300 dark:hover:bg-gray-800/40 sm:px-6"
        >
          + Add a direct debit
        </button>
      )}
    </div>
  );
}
