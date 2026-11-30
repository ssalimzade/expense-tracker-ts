import { useId, useState } from "react";
import { useTransactions } from "../../hooks/useTransactions";
import { useBudget } from "../../hooks/useBudget";
import { useRent } from "../../hooks/useRent";
import { useBalance, useAccountBalances, useBalanceHistory, useSaveBalance } from "../../hooks/useBalance";
import type { BalanceValues } from "../../api/balance";
import { useDirectDebits, useParitySettings, useUpdateParitySettings } from "../../hooks/usePlan";
import { useSavings } from "../../hooks/useSavings";
import { useProjections } from "../../hooks/useProjections";
import { useRemuneration } from "../../hooks/useRemuneration";
import { useRepayments } from "../../hooks/useRepayments";
import { budgetTotal } from "../../hooks/useParityCheck";
import type { PaydayEdits, ParitySettings } from "../../api/plan";
import { ACCOUNT_KEYS, balanceWarnings, isAutoSource, type AccountKey } from "../../lib/balances";
import { dayMonth, monthName } from "../../lib/parity";
import { paydayPlan, type PaydayStep } from "../../lib/payday";
import { flexDueIn, flexSchedule } from "../../lib/repayments";
import { currentNetMonthly } from "../../lib/remuneration";
import { totalSpend } from "../../lib/spend";
import { addMonths } from "../../lib/savingsGoal";
import { gbp0, londonToday } from "../../lib/format";
import { MAIN_CATEGORIES } from "../../types/categories";
import { QueryState } from "../common";
import MoneyInput from "../MoneyInput";
import { cardStyle } from "../dashboard/BalanceSection";
import DebitsEditor from "./DebitsEditor";

const SURFACE = "rounded-3xl bg-white ring-1 ring-gray-100 dark:bg-gray-900 dark:ring-gray-800";
const LABEL = "text-xs font-bold uppercase tracking-[0.14em] text-gray-400";
const CARD =
  "relative rounded-2xl ring-1 before:absolute before:inset-x-5 before:top-0 before:h-1 before:rounded-b-full px-2 py-2 text-center sm:px-4 sm:py-4";
/** One account row: name, last day, the 1st, change — the same columns at every width. */
const ROW = "grid grid-cols-[minmax(0,1fr)_5.25rem_5.25rem_3.5rem] items-center gap-x-2 px-4 sm:grid-cols-[minmax(0,1fr)_7rem_7rem_5rem] sm:gap-x-3 sm:px-6";
const INPUT = "!w-full !rounded-lg !bg-gray-50 !px-2 !text-right !font-semibold ring-1 dark:!bg-gray-800";
const GOOD = "text-[#5d7a45] dark:text-[#a9c48f]";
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

const signed = (n: number) => `${n < 0 ? "−" : ""}${gbp0(Math.abs(n))}`;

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
  const current = today.slice(0, 7);
  const settings = useParitySettings();
  const update = useUpdateParitySettings();
  const [picked, setPicked] = useState<string | null>(null);

  // Until the 10th, last month's page is still the live one: its salary landed
  // late last month and its plan is still playing out.
  const live = Number(today.slice(8, 10)) <= 10 ? addMonths(current, -1) : current;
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
  // What was just saved, shown until the refetch lands.
  const [draft, setDraft] = useState<BalanceValues | null>(null);
  const [showAvail, setShowAvail] = useState(false);
  const availId = useId();
  const [showMaths, setShowMaths] = useState(false);
  const [showDebits, setShowDebits] = useState(false);
  const [showFlex, setShowFlex] = useState(false);
  const mathsId = useId();
  const debitsId = useId();
  const flexId = useId();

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
  const typedIn = (k: AccountKey) =>
    isAutoSource(k) && (shared ? !!values[`${k}_manual`] : edits.balances?.[k] != null);
  const shown = (k: AccountKey): number => {
    if (!isAutoSource(k)) return shared ? values.savings ?? 0 : edits.balances?.[k] ?? values.savings ?? 0;
    if (typedIn(k)) return shared ? values[k] ?? 0 : edits.balances![k];
    return bank(k) ?? values[k] ?? 0;
  };
  // Same rule as the Budget tab: typing a figure pins it; clearing it goes
  // back to the bank's.
  const commitBalance = (k: AccountKey, n: number) => {
    if (shared) {
      const next = { ...values, [k]: n } as BalanceValues;
      if (isAutoSource(k)) (next as unknown as Record<string, unknown>)[`${k}_manual`] = n !== 0;
      setDraft(next);
      // Back to the saved row once the save (and its refetch) is done — or failed.
      saveBalance.mutate(next, { onSettled: () => setDraft(null) });
    } else {
      // A bank-fed card cleared goes back to the bank; Marcus has no bank, so
      // only typing its Budget-tab figure back clears the edit.
      const b = isAutoSource(k) ? bank(k) : values.savings;
      const reset = isAutoSource(k) ? n === 0 || (b != null && Math.abs(n - b) < 0.5) : Math.abs(n - (b ?? 0)) < 0.5;
      edit("balances", k, reset ? null : n);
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

  const plan = paydayPlan({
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
  });

  const toggle = (id: string) =>
    update((s) => {
      const forMonth = { ...(s.payday[target] ?? {}) };
      if (forMonth[id]) delete forMonth[id];
      else forMonth[id] = true;
      return { ...s, payday: { ...s.payday, [target]: forMonth } };
    });
  const edit = (kind: keyof PaydayEdits, key: string, value: number | null) =>
    update((s) => {
      const e: PaydayEdits = { ...(s.paydayEdits[target] ?? {}) };
      const map = { ...(e[kind] ?? {}) };
      if (value == null) delete map[key];
      else map[key] = value;
      if (Object.keys(map).length) e[kind] = map;
      else delete e[kind];
      const all = { ...s.paydayEdits };
      if (e.balances || e.targets) all[target] = e;
      else delete all[target];
      return { ...s, paydayEdits: all };
    });

  const name = monthName(month);
  const targetName = monthName(target);
  const steps = plan.steps;
  const alloc = plan.allocation;
  const moves = alloc.moves;
  const ticks = [...steps, ...moves];
  const done = ticks.filter((s) => s.done).length;
  const spare = plan.spare;
  const isShort = spare < -0.5;
  // Moves still to make that take money out of Monzo (AMEX included).
  const outOfMonzo = moves
    .filter((m) => !m.done && (alloc.accounts.find((a) => a.key === m.key)?.change ?? 0) > 0)
    .reduce((s, m) => s + m.amount, 0);
  const planTotal = alloc.accounts.reduce((t, a) => t + a.plan, 0);
  const endLabel = dayMonth(alloc.from);
  const onLabel = dayMonth(alloc.on);
  const warnings = month === current ? balanceWarnings(values, live) : [];

  const flexItems = flexDueIn(reps, target);
  const flexTotal = flex.next.all;
  const salary = steps.find((s) => s.id === "salary")!;

  const balancesNote =
    month === current
      ? "your balances now, same as the Budget tab."
      : past
        ? `the Budget tab's ${name} balances, with the banks' end-of-month figures.`
        : `today's bank balances (${name}'s aren't in yet); changes stay on this page.`;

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
      {/* The answer first: what's spare after everything. */}
      <section className={`${SURFACE} p-5 sm:p-6`}>
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-gray-400">
          End of {name} · planning {targetName}
        </p>
        <p className={`mt-2 text-3xl font-extrabold tabular-nums tracking-tight ${isShort ? BAD : "text-gray-900 dark:text-white"}`}>
          {signed(spare)}
        </p>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">
          {isShort
            ? `short once ${targetName} is covered — trim the budget or the savings plan.`
            : plan.mode === "upcoming"
              ? `should be spare once ${targetName}'s salary is in — for savings or investments.`
              : `spare once ${targetName} is covered — move it to savings or investments.`}
        </p>
        <p className="mt-2 text-xs text-gray-400">
          {targetName}'s salary: {salary.done ? `${gbp0(salary.amount)} — ${salary.detail}` : `not in yet — counted at ${gbp0(salary.amount)}`}
        </p>
        {warnings.length > 0 && (
          <p className="mt-3 rounded-xl bg-[#d9a86a]/10 px-3 py-2 text-xs text-[#8a5a1c] dark:text-[#e8c38f]">
            Check these balances first: {warnings.join("; ")}.
          </p>
        )}
        <div className="mt-3 flex items-center gap-3">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
            <div className="h-full rounded-full bg-[#8fae73] transition-all" style={{ width: `${ticks.length ? (done / ticks.length) * 100 : 0}%` }} />
          </div>
          <span className="shrink-0 text-[11px] tabular-nums text-gray-400">
            {done} of {ticks.length} done
          </span>
        </div>
      </section>

      {/* Every account: where it is on the last day, and where it should be on the 1st. */}
      <section className="grid items-start gap-4 lg:grid-cols-[1fr_22rem]">
        <div className={`${SURFACE} overflow-hidden`}>
          <div className="px-4 pt-4 sm:px-6">
            <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">Accounts</p>
            <p className="text-[11px] leading-snug text-gray-400">
              {endLabel}: {balancesNote} {onLabel}: what each should hold once {targetName}'s payday is done — type to change.
            </p>
          </div>
          <div className={`${ROW} border-b border-gray-100 pb-1.5 pt-3 text-[10px] font-semibold uppercase tracking-wider text-gray-400 dark:border-gray-800`}>
            <span>Account</span>
            <span className="text-right">{endLabel}</span>
            <span className="text-right">{onLabel}</span>
            <span className="text-right">Change</span>
          </div>
          <ul className="divide-y divide-gray-100 dark:divide-gray-800">
            {alloc.accounts.map((a) => {
              const k = a.key as AccountKey;
              const typed = typedIn(k);
              const b = bank(k);
              const below = a.plan < a.minimum - 0.5;
              return (
                <li key={k} className="py-3">
                  <div className={ROW}>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-gray-800 dark:text-gray-100">{a.label}</span>
                      {!isAutoSource(k) ? (
                        <span className="block text-[10px] text-gray-400">typed · no bank feed</span>
                      ) : typed ? (
                        <button
                          type="button"
                          onClick={() => commitBalance(k, 0)}
                          disabled={shared ? saveBalance.isPending : !canEdit}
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
                      allowNegative
                      ariaLabel={`${a.label} on ${endLabel}`}
                      className={`${INPUT} ${typed ? "ring-[#d9a86a]/60" : "ring-gray-200 dark:ring-gray-700"} ${a.now < -0.5 ? BAD : ""}`}
                    />
                    <MoneyInput
                      value={a.plan}
                      // Typing the default back in goes back to it; anything else, £0 included, is kept.
                      onCommit={(v) => edit("targets", k, Math.abs(v - a.auto) < 0.5 ? null : v)}
                      allowNegative
                      ariaLabel={`${a.label} on ${onLabel}`}
                      className={`${INPUT} ${a.chosen ? "ring-[#d9a86a]/60" : "ring-gray-200 dark:ring-gray-700"} ${below || a.plan < -0.5 ? BAD : ""}`}
                    />
                    <span
                      className={`text-right text-sm font-semibold tabular-nums ${
                        a.change === 0 ? "text-gray-300 dark:text-gray-600" : a.change > 0 ? GOOD : "text-gray-700 dark:text-gray-200"
                      }`}
                    >
                      {a.change === 0 ? "—" : `${a.change > 0 ? "+" : "−"}${gbp0(Math.abs(a.change))}`}
                    </span>
                  </div>
                  <p className={`mt-1 px-4 text-[11px] leading-snug sm:px-6 ${below ? BAD : "text-gray-400"}`}>
                    {k === "amex" ? (
                      "Paid off from Monzo — new spending goes elsewhere from December"
                    ) : a.minimum > 0.5 ? (
                      <>
                        {below ? `${gbp0(a.minimum - a.plan)} below the minimum of ` : "Minimum "}
                        <span className="font-semibold">{gbp0(a.minimum)}</span> — {a.why}
                      </>
                    ) : (
                      "Nothing due from it"
                    )}
                    {a.remainder && <> · takes whatever the others don't</>}
                    {a.chosen && (
                      <>
                        {" · "}
                        <button type="button" className="font-semibold underline" onClick={() => edit("targets", k, null)} disabled={!canEdit}>
                          {k === "monzo" ? "back to the rest" : `back to ${gbp0(a.auto)}`}
                        </button>
                      </>
                    )}
                  </p>
                </li>
              );
            })}
          </ul>
          {/* Totals, and why the 1st has less than the last day. */}
          <button
            type="button"
            onClick={() => setShowAvail((v) => !v)}
            aria-expanded={showAvail}
            aria-controls={showAvail ? availId : undefined}
            className={`${ROW} w-full border-t border-gray-100 bg-gray-50/70 py-3 text-left dark:border-gray-800 dark:bg-gray-800/30`}
          >
            <span className="flex items-center gap-1.5 text-sm font-semibold text-gray-800 dark:text-gray-100">
              Total
              <svg viewBox="0 0 16 16" fill="currentColor" className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${showAvail ? "rotate-180" : ""}`} aria-hidden>
                  <path d="M4.2 6.2a.75.75 0 0 1 1.06 0L8 8.94l2.74-2.74a.75.75 0 1 1 1.06 1.06l-3.27 3.27a.75.75 0 0 1-1.06 0L4.2 7.26a.75.75 0 0 1 0-1.06Z" />
                </svg>
            </span>
            <span className="pr-2 text-right text-sm font-bold tabular-nums text-gray-900 dark:text-white">{signed(total)}</span>
            <span className="pr-2 text-right text-sm font-bold tabular-nums text-gray-900 dark:text-white">{signed(planTotal)}</span>
            <span className="text-right text-sm font-semibold tabular-nums text-gray-700 dark:text-gray-200">{signed(Math.round(planTotal - total))}</span>
          </button>
          {showAvail && (
            <ul id={availId} className="space-y-1 border-t border-gray-100 px-4 py-3 text-xs tabular-nums dark:border-gray-800 sm:px-6">
              <li className="pb-1 text-[11px] text-gray-400">
                {endLabel} to {onLabel}: what leaves your accounts on payday. The moves between them don't change the total.
              </li>
              {alloc.lines.map((l) => (
                <li key={l.label} className="flex justify-between gap-3 text-gray-600 dark:text-gray-300">
                  <span className="min-w-0">{l.label}</span>
                  <span className="shrink-0">{signed(l.amount)}</span>
                </li>
              ))}
              <li className="flex justify-between gap-3 border-t border-gray-100 pt-1 font-semibold text-gray-800 dark:border-gray-800 dark:text-gray-100">
                <span>To spread on {onLabel}</span>
                <span>{signed(alloc.available)}</span>
              </li>
            </ul>
          )}
          {Math.abs(alloc.unallocated) > 0.5 && (
            <p className={`border-t border-gray-100 px-4 py-2.5 text-sm font-semibold dark:border-gray-800 sm:px-6 ${BAD}`}>
              {alloc.unallocated > 0
                ? `${gbp0(alloc.unallocated)} not given to any account yet`
                : `${gbp0(-alloc.unallocated)} more than there is to spread`}
            </p>
          )}
        </div>

        <div className={`${SURFACE} overflow-hidden`}>
          <p className="px-4 pt-3 text-sm font-semibold text-gray-800 dark:text-gray-100 sm:px-6">Moves to get there</p>
          {moves.length ? (
            <ul className="divide-y divide-gray-100 dark:divide-gray-800">
              {moves.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={m.done}
                    disabled={!canEdit}
                    onClick={() => toggle(m.id)}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-gray-50 disabled:opacity-60 dark:hover:bg-gray-800/40 sm:px-6"
                  >
                    <Check done={m.done} />
                    <span className={`min-w-0 flex-1 text-sm font-semibold ${m.done ? "text-gray-400" : "text-gray-800 dark:text-gray-100"}`}>{m.title}</span>
                    <span className={`shrink-0 text-sm font-semibold tabular-nums ${m.done ? "text-gray-400" : "text-gray-800 dark:text-gray-100"}`}>{gbp0(m.amount)}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-4 pb-4 pt-1 text-sm text-gray-400 sm:px-6">Nothing to move — every account is where you want it.</p>
          )}
          {outOfMonzo > 0 && (
            <p className="flex justify-between border-t border-gray-100 bg-gray-50/70 px-4 py-2.5 text-sm font-semibold text-gray-800 dark:border-gray-800 dark:bg-gray-800/30 dark:text-gray-100 sm:px-6">
              <span>Still to go out of Monzo</span>
              <span className="tabular-nums">{gbp0(outOfMonzo)}</span>
            </p>
          )}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[22rem_1fr]">
        {/* Next month's Flex, straight off the Repayments tab. */}
        <section className="self-start">
          <p className={`${LABEL} mb-2`}>{targetName} repayments</p>
          {(() => {
            const { text, bg, border } = cardStyle(0, true);
            return (
              <div className={`${CARD} ${border} ${bg} !px-4 !py-4`}>
                <p className="text-[10px] font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400 sm:text-xs">Flex from Monzo</p>
                <p className={`mt-1.5 text-2xl font-bold tabular-nums tracking-tight ${text}`}>{gbp0(flexTotal)}</p>
                <p className="mt-1 text-[11px] text-gray-400">
                  {flexItems.length
                    ? `${flexItems.length} payment${flexItems.length === 1 ? "" : "s"} · ${
                        flexItems[0].date === flexItems[flexItems.length - 1].date
                          ? `all on ${dayMonth(flexItems[0].date)}`
                          : `${dayMonth(flexItems[0].date)} – ${dayMonth(flexItems[flexItems.length - 1].date)}`
                      }`
                    : `Nothing scheduled for ${targetName}`}
                </p>
                {flexItems.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowFlex((v) => !v)}
                      aria-expanded={showFlex}
                      aria-controls={showFlex ? flexId : undefined}
                      className="mt-2 text-xs font-semibold text-gray-500 underline"
                    >
                      {showFlex ? "Hide payments" : "Show payments"}
                    </button>
                    {showFlex && (
                      <ul id={flexId} className="mt-2 max-h-72 space-y-1 overflow-y-auto overscroll-contain border-t border-gray-100 pt-2 text-left text-xs tabular-nums dark:border-gray-800">
                        {flexItems.map((f, i) => (
                          <li key={`${f.date}-${f.description}-${i}`} className="flex gap-2 text-gray-600 dark:text-gray-300">
                            <span className="w-12 shrink-0 text-gray-400">{dayMonth(f.date)}</span>
                            <span className="min-w-0 flex-1 truncate" title={`${f.description} · ${f.category}`}>
                              {f.description}
                            </span>
                            <span className="shrink-0">{gbp0(f.amount)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </div>
            );
          })()}
        </section>

        <section>
          <p className={`${LABEL} mb-2`}>Payday</p>
          <section className={`${SURFACE} overflow-hidden`}>
            <ul className="divide-y divide-gray-100 dark:divide-gray-800">
              {steps.map((s) => (
                <StepRow key={s.id} step={s} onToggle={() => toggle(s.id)} disabled={!canEdit} />
              ))}
              <li className="flex items-center gap-3 bg-gray-50/70 px-4 py-3 dark:bg-gray-800/30 sm:px-6">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center text-gray-400" aria-hidden>
                  →
                </span>
                <span className="min-w-0 flex-1 text-sm font-semibold text-gray-800 dark:text-gray-100">
                  {isShort ? "Short" : "Spare — to savings or investments"}
                </span>
                <span className={`shrink-0 text-sm font-bold tabular-nums ${isShort ? BAD : GOOD}`}>{signed(spare)}</span>
              </li>
            </ul>
            <button
              type="button"
              onClick={() => setShowMaths((v) => !v)}
              aria-expanded={showMaths}
              aria-controls={showMaths ? mathsId : undefined}
              className="flex w-full items-center justify-between gap-3 border-t border-gray-100 px-4 py-2.5 text-left text-sm font-semibold text-gray-500 dark:border-gray-800 dark:text-gray-300 sm:px-6"
            >
              {isShort ? "How the shortfall is worked out" : "How the spare is worked out"}
              <svg viewBox="0 0 16 16" fill="currentColor" className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${showMaths ? "rotate-180" : ""}`} aria-hidden>
                <path d="M4.2 6.2a.75.75 0 0 1 1.06 0L8 8.94l2.74-2.74a.75.75 0 1 1 1.06 1.06l-3.27 3.27a.75.75 0 0 1-1.06 0L4.2 7.26a.75.75 0 0 1 0-1.06Z" />
              </svg>
            </button>
            {showMaths && (
              <ul id={mathsId} className="space-y-1 px-4 pb-4 text-xs tabular-nums sm:px-6">
                {plan.lines.map((l) => (
                  <li key={l.label} className="flex justify-between gap-3 text-gray-600 dark:text-gray-300">
                    <span className="min-w-0">{l.label}</span>
                    <span className="shrink-0">{signed(l.amount)}</span>
                  </li>
                ))}
                <li className="flex justify-between gap-3 border-t border-gray-100 pt-1 font-semibold text-gray-800 dark:border-gray-800 dark:text-gray-100">
                  <span>{isShort ? "Short" : "Spare"}</span>
                  <span>{signed(spare)}</span>
                </li>
                <li className="pt-1 text-[11px] text-gray-400">The moves for the 1st are between your own accounts, so they don't change it.</li>
              </ul>
            )}
          </section>
        </section>
      </div>

      {/* Direct debits, tucked away until needed. */}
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
