import { useId, useState } from "react";
import { useTransactions } from "../../hooks/useTransactions";
import { useBudget } from "../../hooks/useBudget";
import { useRent, useSaveRentMonth } from "../../hooks/useRent";
import { rentCell } from "../../lib/rent";
import type { RentMonthEntry } from "../../types/rent";
import { useBalance, useAccountBalances, useBalanceHistory, useSaveBalance } from "../../hooks/useBalance";
import type { BalanceValues } from "../../api/balance";
import { useDirectDebits, useParitySettings, useUpdateParitySettings } from "../../hooks/usePlan";
import { useSavings } from "../../hooks/useSavings";
import { useProjections } from "../../hooks/useProjections";
import { useRemuneration } from "../../hooks/useRemuneration";
import { useRepayments } from "../../hooks/useRepayments";
import { budgetTotal } from "../../hooks/useParityCheck";
import type { PaydayCapture, PaydayEdits, ParitySettings } from "../../api/plan";
import { ACCOUNT_KEYS, isAutoSource, type AccountKey } from "../../lib/balances";
import { dayMonth, monthName } from "../../lib/parity";
import { livePaydayMonth, paydayPlan, type PaydayStep } from "../../lib/payday";
import { flexSchedule } from "../../lib/repayments";
import { currentNetMonthly } from "../../lib/remuneration";
import { totalSpend } from "../../lib/spend";
import { addMonths } from "../../lib/savingsGoal";
import { gbp, gbp0, londonToday } from "../../lib/format";
import { MAIN_CATEGORIES } from "../../types/categories";
import { ACTION_TONE, QueryState } from "../common";
import MoneyInput from "../MoneyInput";
import { evaluate, isSum, pretty } from "../../lib/formula";
import HelpTip from "../HelpTip";
import DebitsEditor from "./DebitsEditor";

/** Plain-words help for this page's Capture balances, shown on hover, keyboard focus, or the ⓘ on touch screens. */
const CAPTURE_HELP =
  "Takes a snapshot of every balance on this page, and the check beside it, right now. This page then stops following the banks, so your payday plan stays exactly as you left it. It's separate from the Budget tab's capture.";
const CAPTURED_HELP =
  "This page shows a saved snapshot, not live bank figures, so the plan stays as you left it. Recapture takes a fresh snapshot now; Unfreeze goes back to following the banks.";

const SURFACE = "rounded-3xl bg-white ring-1 ring-gray-100 dark:bg-gray-900 dark:ring-gray-800";
/** One account row: name, the last day, the 1st — the same columns at every width. */
const ROW =
  "grid grid-cols-[minmax(0,1fr)_6rem_6rem] items-center gap-x-2 px-4 sm:grid-cols-[minmax(0,1fr)_7.5rem_7.5rem] sm:gap-x-3 sm:px-6 lg:grid-cols-[minmax(7rem,11rem)_7.5rem_7.5rem_minmax(0,1fr)]";
const INPUT = "!w-full !rounded-lg !bg-gray-50 !px-2 !text-right !font-semibold ring-1 dark:!bg-gray-800";
const BAD = "text-[#c9584f] dark:text-[#e8938a]";

/** The pages there are until one is added: November is where planning starts. */
const DEFAULT_MONTHS = ["2026-11", "2026-12", "2027-01"];

const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (m: string) => SHORT[Number(m.slice(5, 7)) - 1];

/** "2026-11" → "2026-11-30". */
const lastDay = (m: string) => {
  const [y, mm] = m.split("-").map(Number);
  return `${m}-${String(new Date(y, mm, 0).getDate()).padStart(2, "0")}`;
};

// Rounded before the sign is read, so a balance of −£0.40 shows as £0, not −£0.
const signed = (n: number) => {
  const r = Math.round(n);
  return `${r < 0 ? "−" : ""}${gbp0(Math.abs(r))}`;
};

/**
 * A money box that takes a sum: "600-15.5+99" shows as £684, the sum on
 * hover (and back in the box to edit). An empty box clears it.
 */
function SumInput({
  value,
  formula,
  onCommit,
  label,
  className = "",
}: {
  value: number;
  formula?: string;
  onCommit: (value: number | null, formula: string | null) => void;
  label: string;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [bad, setBad] = useState(false);
  const shown = signed(value);
  return (
    <span className="relative block">
      <input
        type="text"
        inputMode="text"
        aria-label={label}
        title={formula ? `${pretty(formula)} = ${gbp(value)}` : undefined}
        value={editing ? text : shown}
        onFocus={() => {
          setEditing(true);
          setBad(false);
          setText(formula ?? (value ? String(value) : ""));
        }}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          setEditing(false);
          const t = text.trim();
          if (t === (formula ?? (value ? String(value) : ""))) return;
          if (!t) return onCommit(null, null);
          const v = evaluate(t);
          if (v == null) return setBad(true);
          onCommit(v, isSum(t) ? t : null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            setText(formula ?? (value ? String(value) : ""));
            (e.target as HTMLInputElement).blur();
          }
        }}
        className={`w-full px-2 py-1 text-sm tabular-nums outline-none ${formula && !editing ? "underline decoration-dotted decoration-gray-400 underline-offset-4" : ""} ${
          bad ? "ring-[#c9584f]" : ""
        } ${className}`}
      />
      {formula && !editing && (
        <span className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 text-[10px] italic text-gray-400" aria-hidden>
          ƒ
        </span>
      )}
    </span>
  );
}

/** A one-line note, saved when you leave the box. */
function NoteInput({ value, onCommit, label, className = "" }: { value: string; onCommit: (t: string) => void; label: string; className?: string }) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  // Take a new saved value, unless it's the one already showing.
  if (value !== seen) {
    setSeen(value);
    setText(value);
  }
  return (
    <input
      type="text"
      value={text}
      maxLength={200}
      placeholder="Note"
      aria-label={label}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text.trim() !== value && onCommit(text.trim())}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      className={`w-full rounded-lg bg-gray-50 px-2.5 py-1 text-sm text-gray-700 ring-1 ring-gray-200 placeholder:text-gray-300 focus:outline-none focus:ring-gray-400 dark:bg-gray-800 dark:text-gray-200 dark:ring-gray-700 dark:placeholder:text-gray-600 ${className}`}
    />
  );
}

function Check({ done }: { done: boolean }) {
  return (
    <span
      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ring-1 transition ${
        done ? "bg-[#8fae73] text-white ring-[#8fae73]" : "bg-white ring-gray-300 dark:bg-gray-900 dark:ring-gray-600"
      }`}
    >
      {done && (
        <svg viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5" aria-hidden>
          <path d="M12.7 4.7a.75.75 0 0 1 0 1.06l-5.5 5.5a.75.75 0 0 1-1.06 0l-2.5-2.5a.75.75 0 1 1 1.06-1.06l1.97 1.97 4.97-4.97a.75.75 0 0 1 1.06 0Z" />
        </svg>
      )}
    </span>
  );
}

const sign = (s: PaydayStep) => (s.kind === "in" ? "+" : s.kind === "out" ? "−" : "");

function StepRow({ step, onToggle, disabled }: { step: PaydayStep; onToggle: () => void; disabled: boolean }) {
  const body = (
    <>
      <Check done={step.done} />
      <span className="min-w-0 flex-1">
        <span className={`block text-sm font-semibold ${step.done ? "text-gray-400" : "text-gray-800 dark:text-gray-100"}`}>{step.title}</span>
        {step.detail && <span className="block text-[11px] leading-snug text-gray-400">{step.detail}</span>}
      </span>
      <span className={`shrink-0 text-sm font-semibold tabular-nums ${step.done ? "text-gray-400" : "text-gray-800 dark:text-gray-100"}`}>
        {sign(step)}
        {gbp0(step.amount)}
      </span>
    </>
  );
  // Steps the app can see for itself aren't ticked by hand.
  if (step.auto) return <li className="flex items-center gap-3 px-4 py-3 sm:px-6">{body}</li>;
  return (
    <li>
      <button
        type="button"
        role="checkbox"
        aria-checked={step.done}
        disabled={disabled}
        onClick={onToggle}
        className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-gray-50 disabled:opacity-60 dark:hover:bg-gray-800/40 sm:px-6"
      >
        {body}
      </button>
    </li>
  );
}

/**
 * Projections → Payday: a page per month. At the end of a month the next one
 * is planned — the balances you're starting from, next month's repayments,
 * what to move where, and what's spare once everything is covered.
 */
export default function PaydayPlan() {
  const today = londonToday();
  const settings = useParitySettings();
  const update = useUpdateParitySettings();
  const [picked, setPicked] = useState<string | null>(null);

  // Until the 10th, last month's page is still the live one (`livePaydayMonth`).
  const live = livePaydayMonth(today);
  const saved = settings.data?.paydayMonths ?? [];
  const base = saved.length ? saved : DEFAULT_MONTHS;
  // Once the live month runs past the last page, the pages run on to it, with no gaps.
  const months = [...base];
  for (let m = addMonths(base[base.length - 1], 1); m <= live; m = addMonths(m, 1)) months.push(m);
  const month =
    picked && months.includes(picked) ? picked : months.includes(live) ? live : live < months[0] ? months[0] : months[months.length - 1];
  const last = months[months.length - 1];

  const editMonths = (next: string[]) => update.mutate((s) => ({ ...s, paydayMonths: next }));
  const add = () => {
    const next = addMonths(last, 1);
    editMonths([...months, next]);
    setPicked(next);
  };
  // A removed page takes its ticks and typed figures with it, so adding the
  // month back starts clean.
  const removeLast = () => {
    const gone = addMonths(last, 1); // its salary month, which keys them
    update.mutate((s) => {
      const payday = { ...s.payday };
      const paydayEdits = { ...s.paydayEdits };
      delete payday[gone];
      delete paydayEdits[gone];
      return { ...s, paydayMonths: months.slice(0, -1), payday, paydayEdits };
    });
    if (month === last) setPicked(months[months.length - 2]);
  };

  return (
    <div className="space-y-4">
      <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 [scrollbar-width:none] md:mx-0 md:px-0 [&::-webkit-scrollbar]:hidden">
        {months.map((m) => {
          const active = m === month;
          return (
            <button
              key={m}
              type="button"
              onClick={() => setPicked(m)}
              aria-pressed={active}
              className={`shrink-0 rounded-2xl px-4 py-2 text-left transition ${
                active
                  ? "bg-gray-900 text-white shadow-md dark:bg-white dark:text-gray-900"
                  : "bg-white text-gray-700 ring-1 ring-gray-200 hover:ring-gray-300 dark:bg-gray-900 dark:text-gray-300 dark:ring-gray-800"
              }`}
            >
              <span className="block text-sm font-bold">
                {short(m)} <span className={`text-[11px] font-normal tabular-nums ${active ? "opacity-60" : "text-gray-400"}`}>{m.slice(0, 4)}</span>
              </span>
              <span className={`block text-[11px] ${active ? "opacity-60" : "text-gray-400"}`}>
                {m === live ? "now · " : ""}plans {short(addMonths(m, 1))}
              </span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={add}
          disabled={!settings.isSuccess}
          aria-label={`Add ${monthName(addMonths(last, 1))}`}
          title={`Add ${monthName(addMonths(last, 1))}`}
          className="flex w-10 shrink-0 items-center justify-center rounded-2xl text-lg font-semibold text-gray-400 ring-1 ring-dashed ring-gray-300 hover:text-gray-600 disabled:opacity-50 dark:ring-gray-700"
        >
          +
        </button>
      </div>

      <QueryState isLoading={settings.isLoading} error={settings.error}>
        {settings.data && (
          <PaydayMonth
            key={month}
            month={month}
            today={today}
            settings={settings.data}
            update={update.mutate}
            canEdit={settings.isSuccess}
            onRemove={month === last && months.length > 1 && month > live ? removeLast : undefined}
          />
        )}
      </QueryState>
    </div>
  );
}

function PaydayMonth({
  month,
  today,
  settings,
  update,
  canEdit,
  onRemove,
}: {
  month: string;
  today: string;
  settings: ParitySettings;
  update: (fn: (s: ParitySettings) => ParitySettings) => void;
  canEdit: boolean;
  onRemove?: () => void;
}) {
  const current = today.slice(0, 7);
  const target = addMonths(month, 1);
  const past = month < current;
  // The current month's page, and one that's over, show the Budget tab's own
  // cards for that month: same saved figures, same overrides. A month still to
  // come starts from today's bank balances, with edits kept for its page only.
  const shared = month <= current;
  const from = shared ? month : current;
  const tx = useTransactions(month);
  const budget = useBudget(month);
  const nextBudget = useBudget(target);
  const rent = useRent();
  const balance = useBalance(from);
  const liveQ = useAccountBalances();
  const history = useBalanceHistory(past ? lastDay(month) : null);
  const debits = useDirectDebits();
  const savings = useSavings();
  const projections = useProjections();
  const remuneration = useRemuneration();
  const repayments = useRepayments();
  const saveBalance = useSaveBalance(month);
  const saveRent = useSaveRentMonth();
  // What was just saved, shown until the refetch lands.
  const [draft, setDraft] = useState<BalanceValues | null>(null);
  const [showDebits, setShowDebits] = useState(false);
  const debitsId = useId();

  const queries: { isLoading: boolean; error: Error | null }[] = [tx, budget, nextBudget, rent, balance, liveQ, debits, savings, projections, remuneration, repayments, history];
  const error = queries.find((q) => q.error)?.error ?? null;
  if (queries.some((q) => q.isLoading) || error)
    return (
      <QueryState isLoading={!error} error={error}>
        {null}
      </QueryState>
    );

  const { month: _m, ...stored } = balance.data!;
  void _m;
  const values: BalanceValues = draft ?? stored;
  const live = liveQ.data!;
  const edits: PaydayEdits = settings.paydayEdits[target] ?? {};

  /** The bank's figure: end of a month that's over, otherwise today's. Marcus has no feed. */
  const bank = (k: AccountKey): number | undefined => {
    if (!isAutoSource(k)) return undefined;
    const v = past ? history.data?.balances[k] : live[k];
    return typeof v === "number" ? v : undefined;
  };
  /** Typed over the bank's figure, on the Budget tab's cards or this page's. */
  // This page's own capture, separate from the Budget tab's: its balances and
  // check stay as they were, whatever the Budget tab or the bank do later.
  const pcap = edits.capture;
  const captured = !!pcap;
  // Captured on the Budget tab: that tab's figures for the month are fixed.
  const budgetCaptured = shared && !!values.captured_at;
  const typedIn = (k: AccountKey) =>
    !captured && !budgetCaptured && isAutoSource(k) && (shared ? !!values[`${k}_manual`] : edits.balances?.[k] != null);
  /** What the page would show with no capture of its own: the Budget tab's figures or the bank's. */
  const liveShown = (k: AccountKey): number => {
    if (budgetCaptured) return values[k] ?? 0;
    if (!isAutoSource(k)) return shared ? values.savings ?? 0 : edits.balances?.[k] ?? values.savings ?? 0;
    if (typedIn(k)) return shared ? values[k] ?? 0 : edits.balances![k];
    return bank(k) ?? values[k] ?? 0;
  };
  const shown = (k: AccountKey): number => (pcap ? pcap.balances[k] ?? 0 : liveShown(k));
  // Same rule as the Budget tab: typing a figure pins it, a typed 0 included
  // (an emptied account is a real £0); only an emptied field goes back to the bank's.
  const commitBalance = (k: AccountKey, n: number) => {
    if (pcap) {
      // Captured here: a change goes into this page's frozen copy only.
      setCapture({ ...pcap, balances: { ...pcap.balances, [k]: Math.round(n * 100) / 100 } });
    } else if (shared) {
      const next = { ...values, [k]: n } as BalanceValues;
      if (isAutoSource(k)) (next as unknown as Record<string, unknown>)[`${k}_manual`] = true;
      setDraft(next);
      // Back to the saved row once the save (and its refetch) is done — or failed.
      saveBalance.mutate(next, { onSettled: () => setDraft(null) });
    } else {
      // Typing the bank's own figure (or, for Marcus, the Budget tab's) back
      // is the same as no edit.
      const b = isAutoSource(k) ? bank(k) : values.savings ?? 0;
      edit("balances", k, b != null && Math.abs(n - b) < 0.5 ? null : n);
    }
  };
  /** An emptied bank card (or its "typed" link): follow the bank's figure again. */
  const clearBalance = (k: AccountKey) => {
    if (!isAutoSource(k)) return;
    const b = bank(k);
    if (pcap) {
      // Captured here: the frozen copy takes the figure it would show uncaptured.
      setCapture({ ...pcap, balances: { ...pcap.balances, [k]: Math.round(liveShown(k) * 100) / 100 } });
    } else if (shared) {
      const next = { ...values, [`${k}_manual`]: false } as BalanceValues;
      // With no bank figure to show, the saved one would come straight back,
      // so it goes to £0. Captured on the Budget tab, the saved figure is what
      // shows, so the bank's goes in as one.
      if (b == null) next[k] = 0;
      else if (budgetCaptured) next[k] = b;
      setDraft(next);
      saveBalance.mutate(next, { onSettled: () => setDraft(null) });
    } else {
      edit("balances", k, null);
    }
  };
  const balances: Record<string, number> = {};
  for (const k of ACCOUNT_KEYS) balances[k] = shown(k);
  const total = ACCOUNT_KEYS.reduce((s, k) => s + balances[k], 0);

  const transactions = tx.data!;
  const budgets = { current: budget.data?.budgets ?? {}, next: nextBudget.data?.budgets ?? {} };
  const savingsRow = (m: string) => (savings.data ?? []).find((r) => r.start_date.slice(0, 7) === m);
  const projected = (projections.data ?? []).find((p) => p.month === target)?.salary ?? 0;
  const reps = repayments.data ?? [];
  // How far into the month the balances are: today, its end, or not started.
  const day = month === current ? Number(today.slice(8, 10)) : past ? 31 : 0;
  const flex = { next: flexSchedule(reps, target, MAIN_CATEGORIES) };

  const planWith = (balances: Record<string, number>) => paydayPlan({
    month,
    day,
    transactions,
    rent: rent.data!,
    debits: debits.data!,
    budgets,
    // A month that's over has nothing left to spend; what it didn't is in the balances.
    remainingThisMonth: past ? 0 : budgetTotal(budgets.current) - totalSpend(transactions),
    balances,
    targets: edits.targets,
    planFor: (m) => {
      const r = savingsRow(m);
      return { home: r?.home_contributions ?? 0, savings: r?.savings ?? 0, investments: r?.investments ?? 0 };
    },
    expectedSalary: projected > 0 ? projected : currentNetMonthly(remuneration.data ?? []),
    flex,
    ticksFor: (m) => settings.payday[m] ?? {},
    countUnticked: month === livePaydayMonth(today),
  });
  const plan = planWith(balances);
  // Recapture reads the live figures, not the frozen ones.
  const liveBalances: Record<string, number> = {};
  for (const k of ACCOUNT_KEYS) liveBalances[k] = liveShown(k);
  const livePlan = () => (pcap ? planWith(liveBalances) : plan);

  const toggle = (id: string) =>
    update((s) => {
      const forMonth = { ...(s.payday[target] ?? {}) };
      if (forMonth[id]) delete forMonth[id];
      else forMonth[id] = true;
      return { ...s, payday: { ...s.payday, [target]: forMonth } };
    });
  type MapKind = Exclude<keyof PaydayEdits, "capture">;
  const edit = <K extends MapKind>(kind: K, key: string, value: NonNullable<PaydayEdits[K]>[string] | null) =>
    update((s) => {
      const e: PaydayEdits = { ...(s.paydayEdits[target] ?? {}) };
      const map: Record<string, unknown> = { ...(e[kind] ?? {}) };
      if (value == null) delete map[key];
      else map[key] = value;
      if (Object.keys(map).length) e[kind] = map as PaydayEdits[K];
      else delete e[kind];
      const all = { ...s.paydayEdits };
      if (Object.keys(e).length) all[target] = e;
      else delete all[target];
      return { ...s, paydayEdits: all };
    });
  /** Save (or, with null, drop) this page's capture. */
  const setCapture = (capture: PaydayCapture | null) =>
    update((s) => {
      const e: PaydayEdits = { ...(s.paydayEdits[target] ?? {}) };
      if (capture) e.capture = capture;
      else delete e.capture;
      const all = { ...s.paydayEdits };
      if (Object.keys(e).length) all[target] = e;
      else delete all[target];
      return { ...s, paydayEdits: all };
    });

  /**
   * Tick or untick a Rent-tab item for the salary's month, in the Rent tab
   * itself — so the two never disagree. Like ticking it there: paid in full
   * (no different figure), and a pot item goes to its pot.
   */
  const tickRent = (key: string, paid: boolean, amount: number, toPot: boolean) => {
    const r = rent.data!;
    const entry: RentMonthEntry = {};
    for (const it of r.items) entry[it.key] = { ...rentCell(r, target, it.key) };
    const cell = entry[key];
    entry[key] = paid
      ? { ...cell, amount: cell.amount || amount, paid: true, paid_amount: null, ...(toPot && { to_pot: true }) }
      : { ...cell, paid: false, paid_amount: null };
    saveRent.mutate({ month: target, entry });
  };

  /** The balance for the 1st, and the sum it was typed as, saved together. */
  const setPlan = (k: string, v: number | null, f: string | null) =>
    update((s) => {
      const e: PaydayEdits = { ...(s.paydayEdits[target] ?? {}) };
      const targets = { ...(e.targets ?? {}) };
      const formulas = { ...(e.formulas ?? {}) };
      if (v == null) delete targets[k];
      else targets[k] = v;
      if (f == null) delete formulas[k];
      else formulas[k] = f;
      e.targets = Object.keys(targets).length ? targets : undefined;
      e.formulas = Object.keys(formulas).length ? formulas : undefined;
      if (!e.targets) delete e.targets;
      if (!e.formulas) delete e.formulas;
      const all = { ...s.paydayEdits };
      if (Object.keys(e).length) all[target] = e;
      else delete all[target];
      return { ...s, paydayEdits: all };
    });

  /**
   * This page's Capture balances: every balance as the page shows it now, and
   * the check on the right, saved with the time. The Budget tab's capture is
   * its own and isn't touched. Recapture reads the live figures again.
   */
  const captureBalances = () => {
    const balances: Record<string, number> = {};
    for (const k of ACCOUNT_KEYS) balances[k] = Math.round(liveShown(k) * 100) / 100;
    const n = livePlan().allocation.needed;
    setCapture({
      at: new Date().toISOString(),
      balances,
      // Without the unticked steps: those follow the ticks, captured or not.
      check: { budget: n.budget, flex: n.flex, bills: n.bills, billsWhy: n.billsWhy, total: n.total - n.toGo },
    });
  };

  const name = monthName(month);
  const targetName = monthName(target);
  const steps = plan.steps;
  const alloc = plan.allocation;
  const planTotal = alloc.accounts.reduce((t, a) => t + a.plan, 0);
  const endLabel = dayMonth(alloc.from);
  const onLabel = dayMonth(alloc.on);


  const balancesNote =
    month === current
      ? "your balances, same as the Budget tab"
      : past
        ? `the Budget tab's ${name} balances, with the banks' end-of-month figures`
        : `today's bank balances (${name}'s aren't in yet)`;

  const needsInput = {
    debits: debits.data!,
    rent: rent.data!,
    budgets,
    transactions,
    month,
    today: day,
    salaryLanded: true,
    balances,
  };

  return (
    <div className="space-y-4">
      {/* Accounts and payday side by side, always the same height. */}
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
          {/* Every account: how the month ended, and what it should hold on the 1st. */}
          <section className={`${SURFACE} flex flex-col overflow-hidden`}>
            <div className="flex items-start justify-between gap-3 px-4 pt-4 sm:px-6">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">Accounts</p>
                <p className="text-[11px] leading-snug text-gray-400">
                  {endLabel}: {balancesNote}. {onLabel}: what you want in each, with steps not ticked yet still counted.
                </p>
              </div>
              {/* This page's own Capture balances, separate from the Budget tab's:
                  one press freezes the balances here and the check on the right. */}
              {pcap ? (
                <HelpTip key="captured" text={CAPTURED_HELP} className="shrink-0">
                <span role="group" className="flex shrink-0 flex-wrap items-center justify-end gap-1 rounded-full bg-[#8fae73]/10 py-1 pl-2.5 pr-1 text-xs font-semibold text-[#5d7a45] ring-1 ring-[#8fae73]/40 dark:text-[#a9c48f]">
                  ✓ Captured {new Date(pcap.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" })}
                  {month === current && (
                    <button type="button" onClick={captureBalances} disabled={!canEdit} className="rounded-full px-2 py-0.5 text-gray-500 hover:bg-black/5 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-white/10 dark:hover:text-gray-100">
                      Recapture
                    </button>
                  )}
                  <button type="button" onClick={() => setCapture(null)} disabled={!canEdit} className="rounded-full px-2 py-0.5 text-gray-500 hover:bg-black/5 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-white/10 dark:hover:text-gray-100">
                    Unfreeze
                  </button>
                </span>
                </HelpTip>
              ) : (
                month === current && (
                  <HelpTip key="capture" text={CAPTURE_HELP} className="shrink-0">
                  <button
                    type="button"
                    onClick={captureBalances}
                    disabled={!canEdit}
                    className={`flex shrink-0 items-center gap-1.5 rounded-full active:translate-y-0 disabled:opacity-50 ${ACTION_TONE.projections}`}
                  >
                    <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5" aria-hidden>
                      <path fillRule="evenodd" d="M1 8a2 2 0 0 1 2-2h.93a2 2 0 0 0 1.66-.89l.82-1.22A2 2 0 0 1 8.07 3h3.86a2 2 0 0 1 1.66.89l.82 1.22a2 2 0 0 0 1.66.89H17a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8Zm9 7a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z" clipRule="evenodd" />
                    </svg>
                    Capture balances
                  </button>
                  </HelpTip>
                )
              )}
            </div>
            <div className={`${ROW} border-b border-gray-100 pb-1.5 pt-3 text-[10px] font-semibold uppercase tracking-wider text-gray-400 dark:border-gray-800`}>
              <span>Account</span>
              <span className="text-right">{endLabel}</span>
              <span className="text-right">{onLabel}</span>
              <span className="hidden lg:block">Notes</span>
            </div>
            {/* Rows share out any spare height, so Total sits level with the payday card's foot. */}
            <ul className="flex flex-1 flex-col divide-y divide-gray-100 dark:divide-gray-800">
              {alloc.accounts.map((a) => {
                const k = a.key as AccountKey;
                const typed = typedIn(k);
                const b = bank(k);
                const short = a.plan > 0.5 && a.plan < a.minimum - 0.5;
                return (
                  <li key={k} className="flex flex-1 flex-col justify-center py-3">
                    <div className={ROW}>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-gray-800 dark:text-gray-100">{a.label}</span>
                        {captured || budgetCaptured ? (
                          <span className="block text-[10px] text-[#5d7a45] dark:text-[#a9c48f]">{captured ? "captured" : "captured on Budget"}</span>
                        ) : !isAutoSource(k) ? (
                          <span className="block text-[10px] text-gray-400">typed · no bank feed</span>
                        ) : typed ? (
                          <button
                            type="button"
                            onClick={() => clearBalance(k)}
                            // Not disabled mid-save: a tap from a field being edited saves
                            // that edit first, and the tap must still land after it.
                            disabled={!shared && !canEdit}
                            title={b != null ? `Typed in — use the bank's ${signed(b)}` : "Typed in — use the bank's figure"}
                            className="block whitespace-nowrap text-left text-[10px] font-semibold text-[#b07a35] underline decoration-dotted underline-offset-2 hover:text-[#8a5a1c] dark:text-[#e8c38f]"
                          >
                            {b != null ? `typed · bank ${signed(b)}` : "typed · use bank"}
                          </button>
                        ) : (
                          <span className="block text-[10px] text-gray-400">from the bank</span>
                        )}
                      </span>
                      <MoneyInput
                        value={a.now}
                        onCommit={(n) => commitBalance(k, n)}
                        onClear={isAutoSource(k) ? () => clearBalance(k) : undefined}
                        allowNegative
                        ariaLabel={`${a.label} on ${endLabel}`}
                        className={`${INPUT} ${typed ? "ring-[#d9a86a]/60" : "ring-gray-200 dark:ring-gray-700"} ${a.now < -0.5 ? BAD : ""}`}
                      />
                      <SumInput
                        value={a.plan}
                        formula={edits.formulas?.[k]}
                        // £0 is the default, so clearing the box is the same as never typing one.
                        onCommit={(v, f) => setPlan(k, v === 0 ? null : v, v === 0 ? null : f)}
                        label={`${a.label} on ${onLabel}`}
                        className={`${INPUT} ring-gray-200 dark:ring-gray-700 ${short ? BAD : "text-gray-900 dark:text-white"}`}
                      />
                      <NoteInput
                        value={edits.notes?.[k] ?? ""}
                        onCommit={(t) => edit("notes", k, t || null)}
                        label={`${a.label} note`}
                        className="hidden lg:block"
                      />
                    </div>
                    <div className="mt-1.5 px-4 sm:px-6 lg:hidden">
                      <NoteInput value={edits.notes?.[k] ?? ""} onCommit={(t) => edit("notes", k, t || null)} label={`${a.label} note`} />
                    </div>
                    {a.minimum > 0.5 && (
                      <p className={`mt-1 px-4 text-[11px] leading-snug sm:px-6 ${short ? BAD : "text-gray-400"}`}>
                        Minimum <span className="font-semibold">{gbp0(a.minimum)}</span> — {a.why}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className={`${ROW} border-t border-gray-100 bg-gray-50/70 py-3 dark:border-gray-800 dark:bg-gray-800/30`}>
              <span className="text-sm font-semibold text-gray-800 dark:text-gray-100">Total</span>
              <span className="pr-2 text-right text-sm font-bold tabular-nums text-gray-900 dark:text-white">{signed(total)}</span>
              <span className="pr-2 text-right text-sm font-bold tabular-nums text-gray-900 dark:text-white">{signed(planTotal)}</span>
            </div>
          </section>

        {/* Payday, and what the accounts should hold on the 1st: once it's done, plus any step not ticked yet. */}
        <section className={`${SURFACE} flex flex-col overflow-hidden`}>
          <p className="px-4 pt-3 text-sm font-semibold text-gray-800 dark:text-gray-100 sm:px-6">{targetName}'s payday</p>
          <ul className="divide-y divide-gray-100 dark:divide-gray-800">
            {steps.map((s) => (
              <StepRow
                key={s.id}
                step={s}
                onToggle={() => (s.rentKey ? tickRent(s.rentKey, !s.done, s.amount, s.id.startsWith("pot:")) : toggle(s.id))}
                disabled={s.rentKey ? saveRent.isPending : !canEdit}
              />
            ))}
          </ul>
          {/* What the accounts should hold on the 1st, against what you've planned. */}
          {(() => {
            // Captured on this page: the check stays as it was then; later
            // changes to the budget, Flex or bills don't move it.
            // Steps not ticked yet always follow the checklist: ticking one
            // takes it off, captured or not.
            const frozen = pcap?.check ?? null;
            const { toGo, toGoWhy } = alloc.needed;
            const n = frozen ? { ...frozen, toGo, toGoWhy, total: frozen.total + toGo } : alloc.needed;
            const diff = Math.round(planTotal - n.total);
            const ok = diff === 0;
            const row = "flex items-baseline justify-between gap-3";
            const op = "inline-block w-4 text-gray-400";
            // No budget for the month yet: there's nothing to check against.
            if (n.budget < 0.5)
              return (
                <div className="m-3 mt-auto rounded-2xl bg-gray-50 p-4 ring-1 ring-gray-100 dark:bg-gray-800/40 dark:ring-gray-800">
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-gray-400">On {onLabel}</p>
                  <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
                    {targetName}'s budget isn't set yet. Plan it on the Planner tab and the check appears here.
                  </p>
                </div>
              );
            return (
              <div className="m-3 mt-auto rounded-2xl bg-gray-50 p-4 ring-1 ring-gray-100 dark:bg-gray-800/40 dark:ring-gray-800">
                <p className="flex items-center justify-between text-[10px] font-bold uppercase tracking-[0.14em] text-gray-400">
                  On {onLabel}
                  {frozen && <span className="normal-case tracking-normal text-[#5d7a45] dark:text-[#a9c48f]">✓ Captured</span>}
                </p>
                <div className="mt-2 space-y-1 text-sm tabular-nums text-gray-600 dark:text-gray-300">
                  <p className={row}>
                    <span>
                      <span className={op} />
                      {targetName} budget
                    </span>
                    <span>{gbp0(n.budget)}</span>
                  </p>
                  {n.flex > 0.5 && (
                    <p className={row}>
                      <span>
                        <span className={op}>−</span>Flex in the budget
                      </span>
                      <span>{gbp0(n.flex)}</span>
                    </p>
                  )}
                  {n.bills > 0.5 && (
                    <p className={row} title={n.billsWhy}>
                      <span>
                        <span className={op}>+</span>
                        <span className="underline decoration-dotted decoration-gray-400 underline-offset-4">Bills by direct debit</span>
                      </span>
                      <span>{gbp0(n.bills)}</span>
                    </p>
                  )}
                  {n.toGo > 0.5 && (
                    <div>
                      <p className={row}>
                        <span>
                          <span className={op}>+</span>Steps not ticked yet
                        </span>
                        <span>{gbp0(n.toGo)}</span>
                      </p>
                      {/* Which ones, in plain sight: a hover tip can't be read on a phone. */}
                      <p className="pl-4 text-[11px] leading-snug text-gray-400">{n.toGoWhy}</p>
                    </div>
                  )}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <div className="rounded-xl bg-white px-3 py-2 ring-1 ring-gray-100 dark:bg-gray-900 dark:ring-gray-800">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">Should be</p>
                    <p className="text-lg font-extrabold tabular-nums text-gray-900 dark:text-white">{signed(n.total)}</p>
                  </div>
                  <div
                    className={`rounded-xl px-3 py-2 ring-1 ${
                      ok ? "bg-[#8fae73]/10 ring-[#8fae73]/40" : "bg-[#d9a86a]/10 ring-[#d9a86a]/40"
                    }`}
                  >
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">Your total</p>
                    <p className={`text-lg font-extrabold tabular-nums ${ok ? "text-[#5d7a45] dark:text-[#a9c48f]" : "text-[#8a5a1c] dark:text-[#e8c38f]"}`}>
                      {signed(planTotal)}
                    </p>
                  </div>
                </div>
                <p
                  className={`mt-2 rounded-xl px-3 py-1.5 text-center text-xs font-semibold ${
                    ok ? "bg-[#8fae73]/15 text-[#5d7a45] dark:text-[#a9c48f]" : "bg-[#d9a86a]/15 text-[#8a5a1c] dark:text-[#e8c38f]"
                  }`}
                >
                  {ok ? "✓ They match" : `⚠ ${gbp0(Math.abs(diff))} ${diff > 0 ? "more" : "less"} than it should be`}
                </p>
              </div>
            );
          })()}
        </section>
      </div>

      <section className={`${SURFACE} overflow-hidden`}>
        <button
          type="button"
          onClick={() => setShowDebits((v) => !v)}
          aria-expanded={showDebits}
          aria-controls={showDebits ? debitsId : undefined}
          className="flex w-full items-center gap-3 px-4 py-3 text-left sm:px-6"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-gray-800 dark:text-gray-100">Direct debits</span>
            <span className="block text-[11px] text-gray-400">
              {debits.data!.length} set up · which account each comes out of decides the top-ups
            </span>
          </span>
          <svg viewBox="0 0 16 16" fill="currentColor" className={`h-4 w-4 text-gray-400 transition-transform ${showDebits ? "rotate-180" : ""}`} aria-hidden>
            <path d="M4.2 6.2a.75.75 0 0 1 1.06 0L8 8.94l2.74-2.74a.75.75 0 1 1 1.06 1.06l-3.27 3.27a.75.75 0 0 1-1.06 0L4.2 7.26a.75.75 0 0 1 0-1.06Z" />
          </svg>
        </button>
        {showDebits && (
          <div id={debitsId} className="border-t border-gray-100 dark:border-gray-800">
            <DebitsEditor debits={debits.data!} rent={rent.data!} needsInput={needsInput} month={target} />
          </div>
        )}
      </section>

      {onRemove && (
        <p className="text-center">
          <button type="button" onClick={onRemove} disabled={!canEdit} className="text-xs font-semibold text-gray-400 underline hover:text-gray-600">
            Remove the {name} page
          </button>
        </p>
      )}
    </div>
  );
}

