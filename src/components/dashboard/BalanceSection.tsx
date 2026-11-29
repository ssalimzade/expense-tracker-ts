import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useBalance, useSaveBalance, useAccountBalances } from "../../hooks/useBalance";
import { useRent } from "../../hooks/useRent";
import { useTransactions } from "../../hooks/useTransactions";
import { useBudget } from "../../hooks/useBudget";
import { useArchive } from "../../hooks/useArchive";
import { useParitySettings, useSaveParitySettings } from "../../hooks/usePlan";
import MoneyInput from "../MoneyInput";
import ParityPanel from "./ParityPanel";
import { gbp, gbp0, formatMonthLabel, toMonthKey } from "../../lib/format";
import { STATUS } from "../../lib/chart";
import { diffInBills as diffInBillsFor, leftToPay as leftToPayFor, parity, shortDate, type DiffPart } from "../../lib/parity";
import { totalSpend } from "../../lib/spend";
import { MAIN_CATEGORIES } from "../../types/categories";
import type { Transaction } from "../../types/transaction";
import type { BalanceValues } from "../../api/balance";

// Cards whose default value is the live account balance (updated daily).
const AUTO_SOURCES = ["monzo", "chase", "santander", "nationwide", "amex"] as const;
type AutoSource = (typeof AUTO_SOURCES)[number];
const isAutoSource = (k: string): k is AutoSource =>
  (AUTO_SOURCES as readonly string[]).includes(k);

/** "2026-07" → "2026-06". */
function prevMonthKey(m: string): string {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(y, mo - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/**
 * Last month's closing Remaining and its transactions — the opening figure of
 * the parity check needs both. Past months read their frozen archive when one
 * exists, exactly as the Budget tab does. Only fetched for the current month.
 */
function usePreviousMonth(month: string | null) {
  const prev = month ? prevMonthKey(month) : "";
  const tx = useTransactions(prev);
  const budget = useBudget(prev);
  const archive = useArchive(prev || null);
  if (!month || tx.isLoading || budget.isLoading || archive.isLoading || !tx.data) return undefined;
  const rows = archive.isSuccess ? archive.data ?? [] : [];
  const spent = rows.length ? rows.reduce((s, r) => s + r["Spent (£)"], 0) : totalSpend(tx.data);
  const budgets = budget.data?.budgets ?? {};
  const total = MAIN_CATEGORIES.reduce((a, c) => a + (budgets[c] ?? 0), 0);
  return { remaining: total - spent, transactions: tx.data };
}

/** Gap kept between the Diff-in-bills panel and the edges of the viewport. */
const PANEL_MARGIN = 8;

/** Where the panel sits, and how big it may get — all in viewport pixels. */
type Box = { top: number; left: number; maxW: number; maxH: number };

/** Hover/tap "ⓘ" that reveals how the auto Diff in bills was calculated. */
function DiffBreakdown({
  parts,
  total,
  month,
}: {
  parts: DiffPart[];
  total: number;
  month: string;
}) {
  const [open, setOpen] = useState(false);
  const [box, setBox] = useState<Box | null>(null);
  const panelId = useId();
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const timer = useRef<number | null>(null);
  const cancel = () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  };
  const openNow = () => {
    cancel();
    setOpen(true);
  };
  const close = () => {
    cancel();
    setOpen(false);
  };
  const closeSoon = () => {
    cancel();
    timer.current = window.setTimeout(() => setOpen(false), 160);
  };
  // Hover is a mouse affordance only. A tap also emits pointerenter, and the
  // open it triggered would make the click that follows read as "already open"
  // and shut the panel again — so on touch the click alone does the toggling.
  const hoverOpen = (e: { pointerType: string }) => e.pointerType === "mouse" && openNow();
  const hoverClose = (e: { pointerType: string }) => e.pointerType === "mouse" && closeSoon();

  // The panel is rendered in a portal with fixed coordinates, measured from the
  // "ⓘ" button and clamped to the viewport. The card is only a third of a phone
  // screen wide, so anchoring the panel to the card's own edges pushed it off
  // the left of the screen; clamping here keeps it fully visible at any width
  // and stops the card's rounded overflow from clipping it.
  // `closeIfAdrift` is set only when the viewport itself moved. A re-measure
  // after the panel's own content changed must never close it: data landing
  // above the card can shove it past the fold for a frame, and a panel that
  // vanished the instant it was clicked would read as a dead button.
  const place = useCallback((closeIfAdrift = false) => {
    const btn = btnRef.current;
    const panel = panelRef.current;
    if (!btn || !panel) return;
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    const maxW = Math.max(0, vw - PANEL_MARGIN * 2);
    const maxH = Math.max(0, vh - PANEL_MARGIN * 2);

    // Cap the panel against the live layout viewport *before* measuring it. A
    // `100vh` cap would track the large viewport instead — on a phone that is
    // the height with the URL bar hidden, so the panel could end up taller than
    // the screen with no scrollbar of its own and its last rows out of reach.
    panel.style.maxWidth = `${maxW}px`;
    panel.style.maxHeight = `${maxH}px`;

    const b = btn.getBoundingClientRect();
    // Scrolled clear of the card there is nothing left to point at, and a
    // clamped panel would just hang detached at the edge, so close instead.
    if (closeIfAdrift && (b.bottom <= 0 || b.top >= vh || b.right <= 0 || b.left >= vw)) {
      setOpen(false);
      return;
    }
    const p = panel.getBoundingClientRect();

    // Centre on the button, then pull back inside whichever edge it crosses.
    let left = b.left + b.width / 2 - p.width / 2;
    left = Math.max(PANEL_MARGIN, Math.min(left, vw - PANEL_MARGIN - p.width));

    // Below the button by default; flip above when it would run off the bottom.
    let top = b.bottom + 6;
    if (top + p.height > vh - PANEL_MARGIN) {
      const above = b.top - 6 - p.height;
      top = above >= PANEL_MARGIN ? above : vh - PANEL_MARGIN - p.height;
    }
    // The card can scroll up past the top of the screen under an open panel.
    top = Math.max(PANEL_MARGIN, top);

    setBox((prev) =>
      prev && prev.top === top && prev.left === left && prev.maxW === maxW && prev.maxH === maxH
        ? prev
        : { top, left, maxW, maxH },
    );
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setBox(null);
      return;
    }
    place();
  }, [open, place, parts, total, month]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const onMove = () => place(true);
    // Dismiss on a press outside. A full-screen catcher element would do this
    // too, but it lies over the "ⓘ" itself and steals its hover, which had the
    // panel flickering open and shut under a stationary pointer on any window
    // narrower than the catcher's breakpoint.
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (btnRef.current?.contains(t ?? null) || panelRef.current?.contains(t ?? null)) return;
      close();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown, true);
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open, place]);
  useEffect(() => cancel, []);

  const neg = STATUS.over;
  const pos = STATUS.under;

  // The wrapper spans the card (pointer-events-none) so the button can sit at
  // the top-left corner without covering the value underneath.
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0">
      <button
        ref={btnRef}
        type="button"
        onPointerEnter={hoverOpen}
        onPointerLeave={hoverClose}
        onClick={() => (open ? close() : openNow())}
        title="How this is calculated"
        aria-label="How this is calculated"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-describedby={open ? panelId : undefined}
        className="pointer-events-auto absolute left-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-black/5 hover:text-gray-600 dark:hover:bg-white/10 dark:hover:text-gray-200"
      >
        <svg viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5">
          <path d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1Zm0 3.25a.9.9 0 1 1 0 1.8.9.9 0 0 1 0-1.8ZM7.1 7.2h1.4a.4.4 0 0 1 .4.4v3.4h.5a.4.4 0 0 1 0 .8H6.6a.4.4 0 0 1 0-.8h.5V8H7.1a.4.4 0 0 1 0-.8Z" />
        </svg>
      </button>
      {open &&
        createPortal(
          <div
              ref={panelRef}
              id={panelId}
              role="tooltip"
              onPointerEnter={(e) => e.pointerType === "mouse" && cancel()}
              onPointerLeave={hoverClose}
              style={{
                position: "fixed",
                top: box?.top ?? 0,
                left: box?.left ?? 0,
                // Set from the measured viewport in `place()`; mirrored here so
                // React's own styles stay in step with what it wrote.
                maxWidth: box?.maxW,
                maxHeight: box?.maxH,
                visibility: box ? "visible" : "hidden",
              }}
              className="z-[9999] w-max min-w-[13rem] cursor-default overflow-auto rounded-xl border border-gray-200 bg-white p-3 text-left shadow-2xl [scrollbar-gutter:stable] dark:border-gray-700 dark:bg-gray-800"
            >
              <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                Bills paid in {formatMonthLabel(month)}
              </p>
              {parts.length === 0 ? (
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  No bill differences this month.
                </p>
              ) : (
                <table className="w-full border-collapse text-xs tabular-nums">
                  <thead>
                    <tr className="text-[10px] uppercase tracking-wide text-gray-400">
                      <th className="pb-1.5 pr-4 text-left font-medium">Bill</th>
                      <th className="px-2 pb-1.5 text-right font-medium">Allocated</th>
                      <th className="px-2 pb-1.5 text-right font-medium">Paid</th>
                      <th className="pl-3 pb-1.5 text-right font-medium">Diff</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parts.map((p) => (
                      <tr key={p.label}>
                        <td className="py-[3px] pr-4 text-left font-medium text-gray-700 dark:text-gray-200">{p.label}</td>
                        <td className="px-2 py-[3px] text-right text-gray-500 dark:text-gray-400">{gbp(p.allocated)}</td>
                        <td className="px-2 py-[3px] text-right text-gray-500 dark:text-gray-400">{gbp(p.paid)}</td>
                        <td className={`py-[3px] pl-3 text-right font-semibold ${p.diff < 0 ? neg : pos}`}>{gbp(p.diff)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={3} className="border-t border-gray-200 pt-2 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:border-gray-600 dark:text-gray-300">
                        Total
                      </td>
                      <td className={`border-t border-gray-200 pl-3 pt-2 text-right text-sm font-bold dark:border-gray-600 ${total < 0 ? neg : pos}`}>
                        {gbp0(total)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              )}
              <p className="mt-2 border-t border-gray-100 pt-2 text-[11px] leading-snug text-gray-500 dark:border-gray-700/60 dark:text-gray-400">
                Reported only — already reflected in Total Balance through Left to Pay.
              </p>
          </div>,
          document.body,
        )}
    </div>
  );
}

type BalanceCardKey =
  | "savings"
  | "monzo"
  | "chase"
  | "santander"
  | "nationwide"
  | "amex"
  | "diff_in_bills";

const ITEMS: { key: BalanceCardKey; label: string }[] = [
  // The Marcus interest account — an account like the rest, not the Savings
  // tab's monthly ledger. Stored under `savings` for past months' data.
  { key: "savings", label: "Marcus" },
  { key: "monzo", label: "Monzo" },
  { key: "chase", label: "Chase" },
  { key: "santander", label: "Santander" },
  { key: "nationwide", label: "Nationwide" },
  { key: "amex", label: "AMEX" },
  { key: "diff_in_bills", label: "Diff in bills" },
];

const DEFAULTS: BalanceValues = {
  savings: 0,
  monzo: 0,
  chase: 0,
  amex: 0,
  santander: 0,
  nationwide: 0,
  diff_in_bills: 0,
  diff_in_bills_manual: false,
  monzo_manual: false,
  chase_manual: false,
  santander_manual: false,
  nationwide_manual: false,
  amex_manual: false,
};

// The accent bar along the top of a card. Solid on the balances that make up
// Total Balance, dashed on a card that only reports — the same "solid is what
// happened, dashed is not the real thing" the charts use. The colour still
// carries over/under either way, so the signal survives the distinction.
//
// Every class is spelled out rather than built from a colour: Tailwind scans
// this file as text, and a class assembled at runtime is one it never emits.
const ACCENT = {
  under: {
    solid: "before:bg-[#8fae73]",
    dashed: "before:bg-[repeating-linear-gradient(90deg,#8fae73_0_5px,transparent_5px_9px)]",
  },
  over: {
    solid: "before:bg-[#e0786f]",
    dashed: "before:bg-[repeating-linear-gradient(90deg,#e0786f_0_5px,transparent_5px_9px)]",
  },
  flat: {
    solid: "before:bg-gray-300 dark:before:bg-gray-600",
    dashed:
      "before:bg-[repeating-linear-gradient(90deg,#d1d5db_0_5px,transparent_5px_9px)] " +
      "dark:before:bg-[repeating-linear-gradient(90deg,#4b5563_0_5px,transparent_5px_9px)]",
  },
};

function cardStyle(v: number, dashed = false) {
  const bar = dashed ? "dashed" : "solid";
  if (v > 0)
    return {
      text: STATUS.under,
      bg: `bg-white dark:bg-gray-900 ${ACCENT.under[bar]}`,
      border: "ring-gray-100 dark:ring-gray-800",
    };
  if (v < 0)
    return {
      text: STATUS.over,
      bg: `bg-white dark:bg-gray-900 ${ACCENT.over[bar]}`,
      border: "ring-gray-100 dark:ring-gray-800",
    };
  return {
    text: "text-gray-900 dark:text-white",
    bg: `bg-white dark:bg-gray-900 ${ACCENT.flat[bar]}`,
    border: "ring-gray-100 dark:ring-gray-800",
  };
}

/** What the Budget tab already knows about the month, for the parity check. */
export interface BudgetFigures {
  budget: number;
  spent: number;
  transactions: Transaction[];
  /** Synthetic Flex rows counted as spend this month (Σ |amount|). */
  flexSpend: number;
}

export default function BalanceSection({ month, figures }: { month: string; figures: BudgetFigures }) {
  const query = useBalance(month);
  const rentQuery = useRent();
  const accountsQuery = useAccountBalances();
  const save = useSaveBalance(month);
  const paritySettings = useParitySettings();
  const saveParity = useSaveParitySettings();
  const [draft, setDraft] = useState<BalanceValues>(DEFAULTS);

  useEffect(() => {
    if (query.data) {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { month: _m, ...vals } = query.data;
      setDraft({ ...DEFAULTS, ...vals });
    }
  }, [query.data]);

  // Live balances only make sense for the month that is actually current — a
  // past month keeps whatever was recorded for it.
  const isCurrentMonth = month === toMonthKey(new Date());
  const previous = usePreviousMonth(isCurrentMonth ? month : null);
  const live = accountsQuery.data ?? {};
  const autoValueFor = (key: AutoSource): number | undefined => {
    if (!isCurrentMonth) return undefined;
    const v = live[key];
    return typeof v === "number" ? v : undefined;
  };

  // Auto "diff in bills" = for every bill actually PAID this month, the gap
  // between what was allocated in the rent tab and what was really paid
  // (`lib/parity.ts`, shared with the parity check).
  const autoDiff = useMemo(() => diffInBillsFor(rentQuery.data, month), [rentQuery.data, month]);
  const autoDiffInBills = autoDiff.total;

  // Reported, never summed — see the Total Balance card below. With nothing
  // consuming the figure a manual override would change nothing on screen, so
  // the card is read-only and the saved `diff_in_bills*` keys are left to lie
  // where past months wrote them.
  const diffInBills = autoDiffInBills;

  // "Left to pay" = rent & utilities still outstanding for this month plus any
  // still owed from last month (mirrors the rent table's Total column "… left").
  // Shown as a negative because it reduces the money you actually have.
  const leftToPay = useMemo(() => leftToPayFor(rentQuery.data, month), [rentQuery.data, month]);
  const leftToPayValue = -leftToPay.total; // negative in the card

  // The AMEX balance counts charges the issuer has not posted yet, so the card
  // deliberately reads lower than the AMEX app does. Say so, rather than leave
  // the two looking like one of them is wrong.
  const amexPending = isCurrentMonth && !draft.amex_manual ? Number(live.amex_pending ?? 0) : 0;
  const amexTip = amexPending
    ? `Includes ${gbp(-amexPending)} of pending charges. AMEX shows ` +
      `${gbp((live.amex ?? 0) - amexPending)} until they post.`
    : undefined;

  // The value a card actually shows: manual override → saved amount; otherwise
  // the live account balance (current month) falling back to the saved amount.
  const effectiveValue = (key: BalanceCardKey): number => {
    if (key === "diff_in_bills") return diffInBills;
    if (isAutoSource(key)) {
      const manual = draft[`${key}_manual`] as boolean;
      if (!manual) {
        const auto = autoValueFor(key);
        if (auto !== undefined) return auto;
      }
      return draft[key];
    }
    return draft[key];
  };

  function commit(key: keyof BalanceValues, value: number) {
    const next: BalanceValues = { ...draft, [key]: value };
    if (isAutoSource(key)) {
      if (value === 0) {
        // Cleared the field → fall back to the live account balance.
        (next as Record<string, unknown>)[`${key}_manual`] = false;
      } else {
        // Editing an auto card pins it as a manual override that persists.
        (next as Record<string, unknown>)[`${key}_manual`] = true;
      }
    }
    setDraft(next);
    save.mutate(next);
  }

  // Diff in bills is deliberately left out. Paying a bill already settles the
  // whole allocated row out of "Left to pay" while only the amount actually
  // paid leaves the account — a £55 allocation settled by a £48.49 bill drops
  // the liability £55 against £48.49 of cash, so the £6.51 underspend is in
  // this total the moment it happens. Adding the card on top counted it twice,
  // in both directions: a £10 overspend read as £20.
  const accountsTotal = ITEMS.reduce(
    (sum, { key }) => (key === "diff_in_bills" ? sum : sum + effectiveValue(key)),
    0,
  );
  const totalBalance = accountsTotal + leftToPayValue;
  const totalStyle = cardStyle(totalBalance);

  // Remaining should equal Total Balance (BUSINESS_RULES.md). Only the current
  // month has live balances, so only it can be checked.
  const carryInMoved = !!paritySettings.data?.carry_in_moved[month];
  const parityResult =
    isCurrentMonth && rentQuery.data && query.data
      ? parity({
          month,
          rent: rentQuery.data,
          accountsTotal,
          budget: figures.budget,
          spent: figures.spent,
          transactions: figures.transactions,
          flexSpend: figures.flexSpend,
          prev: previous,
          carryInMoved,
        })
      : undefined;
  const toggleCarryIn = (moved: boolean) => {
    const current = paritySettings.data?.carry_in_moved ?? {};
    const { [month]: _drop, ...rest } = current;
    saveParity.mutate({ carry_in_moved: moved ? { ...rest, [month]: true } : rest });
  };
  // A live figure more than two days old is called out — Nationwide stopped
  // updating mid-migration, and a frozen balance skews the check silently.
  const staleCutoff = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
  const stale: string[] = [];
  for (const k of AUTO_SOURCES) {
    const asOf = live.as_of?.[k];
    if (draft[`${k}_manual`] || !asOf || asOf >= staleCutoff) continue;
    stale.push(`${ITEMS.find((i) => i.key === k)?.label ?? k} ${shortDate(asOf)}`);
  }

  const renderCard = ({ key, label }: (typeof ITEMS)[number]) => {
    const val = effectiveValue(key);
    const reports = key === "diff_in_bills"; // reported, not summed
    const { text, bg, border } = cardStyle(val, reports);
    return (
      <div
        key={key}
        title={
          key === "amex"
            ? amexTip
            : reports
              ? "How your bills landed against what you allocated. Reported only — it is not part of Total Balance."
              : undefined
        }
        className={`relative rounded-2xl ring-1 ${border} ${bg} before:absolute before:inset-x-5 before:top-0 before:h-1 before:rounded-b-full px-2 py-2 text-center sm:px-4 sm:py-4 ${reports ? "lg:col-span-2" : ""}`}
      >
        {reports && (
          <DiffBreakdown parts={autoDiff.parts} total={autoDiffInBills} month={month} />
        )}
        <p className="text-[10px] font-medium uppercase leading-tight tracking-wider text-gray-500 dark:text-gray-400 sm:text-xs">
          {label}
        </p>
        <div className="mt-1.5 flex justify-center">
          <div className="relative w-full">
            <MoneyInput
              value={val}
              onCommit={(v) => commit(key, v)}
              readOnly={reports}
              allowNegative
              pound
              // Accounts go one size down while six share a row at laptop
              // widths, so a six-figure balance still fits its card.
              className={`!w-full !text-base !font-bold !tracking-tight sm:!text-2xl ${reports ? "" : "lg:!text-xl xl:!text-2xl"} ${text}`}
            />
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-2">
      <p className="text-xs font-bold uppercase tracking-[0.14em] text-gray-400">Balances</p>
      {/* Three across until the six accounts fit on one row; the summary row —
          Left to Pay, Diff in bills, Total Balance — always sits beneath them. */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3 lg:grid-cols-6">
        {ITEMS.filter(({ key }) => key !== "diff_in_bills").map(renderCard)}

        {/* Derived: rent & utilities still outstanding (this month + last month). */}
        {(() => {
          const { text, bg, border } = cardStyle(leftToPayValue);
          const tip =
            `Rent & utilities still to pay — ${formatMonthLabel(month)}: ${gbp0(leftToPay.current)}` +
            (leftToPay.previous ? ` · ${formatMonthLabel(prevMonthKey(month))}: ${gbp0(leftToPay.previous)}` : "");
          return (
            <div
              title={tip}
              className={`relative rounded-2xl ring-1 ${border} ${bg} before:absolute before:inset-x-5 before:top-0 before:h-1 before:rounded-b-full px-2 py-2 text-center sm:px-4 sm:py-4 lg:col-span-2`}
            >
              <p className="text-[10px] font-medium uppercase leading-tight tracking-wider text-gray-500 dark:text-gray-400 sm:text-xs">
                Left to Pay
              </p>
              <div className="mt-1.5 flex justify-center">
                <MoneyInput
                  value={leftToPayValue}
                  onCommit={() => {}}
                  readOnly
                  allowNegative
                  pound
                  className={`!w-full !text-base !font-bold !tracking-tight sm:!text-2xl ${text}`}
                />
              </div>
            </div>
          );
        })()}

        {/* Reported only — sits beside the total it is not part of. */}
        {ITEMS.filter(({ key }) => key === "diff_in_bills").map(renderCard)}

        {/* Read-only sum of all balances above */}
        <div className={`relative rounded-2xl ring-1 ${totalStyle.border} ${totalStyle.bg} before:absolute before:inset-x-5 before:top-0 before:h-1 before:rounded-b-full px-2 py-2 text-center sm:px-4 sm:py-4 lg:col-span-2`}>
          <p className="text-[10px] font-medium uppercase leading-tight tracking-wider text-gray-500 dark:text-gray-400 sm:text-xs">
            Total Balance
          </p>
          <p className={`mt-1.5 truncate py-1 text-base font-bold tracking-tight sm:text-2xl ${totalStyle.text}`}>
            {gbp0(totalBalance)}
          </p>
        </div>
      </div>
      {parityResult && (
        <ParityPanel
          result={parityResult}
          carryInMoved={carryInMoved}
          onToggleCarryIn={toggleCarryIn}
          stale={stale}
        />
      )}
    </div>
  );
}
