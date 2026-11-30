import { useId, useState } from "react";
import { useTransactions } from "../../hooks/useTransactions";
import { useBudget } from "../../hooks/useBudget";
import { useRent } from "../../hooks/useRent";
import { useBalance, useAccountBalances } from "../../hooks/useBalance";
import { useDirectDebits, useParitySettings, useUpdateParitySettings } from "../../hooks/usePlan";
import { useSavings } from "../../hooks/useSavings";
import { useProjections } from "../../hooks/useProjections";
import { useRemuneration } from "../../hooks/useRemuneration";
import { useRepayments } from "../../hooks/useRepayments";
import { budgetTotal } from "../../hooks/useParityCheck";
import { ACCOUNT_KEYS, balanceWarnings, effectiveBalance } from "../../lib/balances";
import { isFlexPayment, monthName } from "../../lib/parity";
import { paydayPlan, type PaydayStep } from "../../lib/payday";
import { flexSchedule } from "../../lib/repayments";
import { currentNetMonthly } from "../../lib/remuneration";
import { totalSpend } from "../../lib/spend";
import { addMonths } from "../../lib/savingsGoal";
import { gbp0, londonToday } from "../../lib/format";
import { MAIN_CATEGORIES } from "../../types/categories";
import { QueryState } from "../common";
import DebitsEditor from "./DebitsEditor";

const SURFACE = "rounded-3xl bg-white ring-1 ring-gray-100 dark:bg-gray-900 dark:ring-gray-800";
const GOOD = "text-[#5d7a45] dark:text-[#a9c48f]";
const BAD = "text-[#c9584f] dark:text-[#e8938a]";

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
  if (step.auto)
    return <li className="flex items-center gap-3 px-4 py-3 sm:px-6">{body}</li>;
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
 * Projections → Payday: what to do with the salary, step by step, and what's
 * spare once rent, bills, AMEX, the Savings-tab plan and the budget are covered.
 */
export default function PaydayPlan() {
  // One London date for everything, so the month and the day never disagree.
  const today = londonToday();
  const month = today.slice(0, 7);
  const next = addMonths(month, 1);
  const tx = useTransactions(month);
  const budget = useBudget(month);
  const nextBudget = useBudget(next);
  const rent = useRent();
  const balance = useBalance(month);
  const live = useAccountBalances();
  const debits = useDirectDebits();
  const savings = useSavings();
  const projections = useProjections();
  const remuneration = useRemuneration();
  const repayments = useRepayments();
  const settings = useParitySettings();
  const update = useUpdateParitySettings();
  const [showMaths, setShowMaths] = useState(false);
  const [showDebits, setShowDebits] = useState(false);
  const mathsId = useId();
  const debitsId = useId();

  const queries = [tx, budget, nextBudget, rent, balance, live, debits, savings, projections, remuneration, repayments, settings];
  const error = queries.find((q) => q.error)?.error ?? null;
  if (queries.some((q) => q.isLoading) || error)
    return (
      <QueryState isLoading={!error} error={error}>
        {null}
      </QueryState>
    );

  const { month: _m, ...values } = balance.data!;
  void _m;
  const balances: Record<string, number> = {};
  for (const k of ACCOUNT_KEYS) balances[k] = effectiveBalance(k, values, live.data!, true);
  const transactions = tx.data!;
  const budgets = { current: budget.data?.budgets ?? {}, next: nextBudget.data?.budgets ?? {} };
  const savingsRow = (m: string) => (savings.data ?? []).find((r) => r.start_date.slice(0, 7) === m);
  const projected = (projections.data ?? []).find((p) => p.month === next)?.salary ?? 0;
  const reps = repayments.data ?? [];

  const plan = paydayPlan({
    month,
    today,
    transactions,
    rent: rent.data!,
    debits: debits.data!,
    budgets,
    remainingThisMonth: budgetTotal(budgets.current) - totalSpend(transactions),
    balances,
    planFor: (m) => {
      const r = savingsRow(m);
      return { home: r?.home_contributions ?? 0, savings: r?.savings ?? 0, investments: r?.investments ?? 0 };
    },
    expectedSalary: projected > 0 ? projected : currentNetMonthly(remuneration.data ?? []),
    flex: {
      paidThisMonth: -transactions.filter(isFlexPayment).reduce((s, t) => s + t.amount, 0),
      scheduledThisMonth: flexSchedule(reps, month, MAIN_CATEGORIES).all,
      next: flexSchedule(reps, next, MAIN_CATEGORIES),
    },
    // Ticks belong to the month the salary is for.
    ticksFor: (m) => settings.data?.payday[m] ?? {},
  });
  const steps = plan.steps;
  const toggle = (id: string) =>
    update.mutate((s) => {
      const forMonth = { ...(s.payday[plan.target] ?? {}) };
      if (forMonth[id]) delete forMonth[id];
      else forMonth[id] = true;
      return { ...s, payday: { ...s.payday, [plan.target]: forMonth } };
    });

  const warnings = balanceWarnings(values, live.data!);
  const done = steps.filter((s) => s.done).length;
  const spare = plan.spare;
  const short = spare < -0.5;
  const targetName = monthName(plan.target);
  const needsInput = {
    debits: debits.data!,
    rent: rent.data!,
    budgets,
    transactions,
    month,
    today: Number(today.slice(8, 10)),
    salaryLanded: plan.target !== month,
    balances,
  };

  return (
    <div className="space-y-4">
      {/* The answer first: what's spare after everything. */}
      <section className={`${SURFACE} p-5 sm:p-6`}>
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-gray-400">
          {targetName} payday · {done} of {steps.length} done
        </p>
        <p className={`mt-2 text-3xl font-extrabold tabular-nums tracking-tight ${short ? BAD : "text-gray-900 dark:text-white"}`}>
          {gbp0(Math.abs(spare))}
        </p>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">
          {short
            ? `short once ${targetName}'s plan is covered — trim the budget or the savings plan.`
            : plan.mode === "upcoming"
              ? `should be spare after payday — for savings or investments.`
              : `spare after everything — move it to savings or investments.`}
        </p>
        {warnings.length > 0 && (
          <p className="mt-3 rounded-xl bg-[#d9a86a]/10 px-3 py-2 text-xs text-[#8a5a1c] dark:text-[#e8c38f]">
            Worked out from your balance cards — check these first: {warnings.join("; ")}.
          </p>
        )}
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
          <div className="h-full rounded-full bg-[#8fae73] transition-all" style={{ width: `${steps.length ? (done / steps.length) * 100 : 0}%` }} />
        </div>
      </section>

      {/* The checklist */}
      <section className={`${SURFACE} overflow-hidden`}>
        <ul className="divide-y divide-gray-100 dark:divide-gray-800">
          {steps.map((s) => (
            <StepRow key={s.id} step={s} onToggle={() => toggle(s.id)} disabled={!settings.isSuccess} />
          ))}
          <li className="flex items-center gap-3 bg-gray-50/70 px-4 py-3 dark:bg-gray-800/30 sm:px-6">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center text-gray-400" aria-hidden>
              →
            </span>
            <span className="min-w-0 flex-1 text-sm font-semibold text-gray-800 dark:text-gray-100">
              {short ? "Short" : "Spare — to savings or investments"}
            </span>
            <span className={`shrink-0 text-sm font-bold tabular-nums ${short ? BAD : GOOD}`}>
              {short ? "−" : ""}
              {gbp0(Math.abs(spare))}
            </span>
          </li>
        </ul>
        <button
          type="button"
          onClick={() => setShowMaths((v) => !v)}
          aria-expanded={showMaths}
          aria-controls={showMaths ? mathsId : undefined}
          className="w-full border-t border-gray-100 px-4 py-2.5 text-left text-xs font-semibold text-gray-500 dark:border-gray-800 sm:px-6"
        >
          {showMaths ? "Hide" : "How it's worked out"}
        </button>
        {showMaths && (
          <ul id={mathsId} className="space-y-1 px-4 pb-4 text-xs tabular-nums sm:px-6">
            {plan.lines.map((l) => (
              <li key={l.label} className="flex justify-between gap-3 text-gray-600 dark:text-gray-300">
                <span className="min-w-0">{l.label}</span>
                <span className="shrink-0">
                  {l.amount < 0 ? "−" : ""}
                  {gbp0(Math.abs(l.amount))}
                </span>
              </li>
            ))}
            <li className="flex justify-between gap-3 border-t border-gray-100 pt-1 font-semibold text-gray-800 dark:border-gray-800 dark:text-gray-100">
              <span>{short ? "Short" : "Spare"}</span>
              <span>
                {short ? "−" : ""}
                {gbp0(Math.abs(spare))}
              </span>
            </li>
          </ul>
        )}
      </section>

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
            <DebitsEditor debits={debits.data!} rent={rent.data!} needsInput={needsInput} month={plan.target} />
          </div>
        )}
      </section>
    </div>
  );
}
