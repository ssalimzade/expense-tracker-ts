import { useId, useState } from "react";
import { gbp0 } from "../../lib/format";
import {
  PARITY_TOLERANCE,
  SOURCE_LABEL,
  dayMonth,
  signed,
  type ParityGroup,
  type ParityLabel,
  type ParityResult,
  type SortRow,
} from "../../lib/parity";
import { SUBCATEGORIES } from "../../types/categories";
import Select from "../Select";

/** Muted, per STYLING_GUIDELINES — moss for explained, sand for "look here". */
const TONE = {
  ok: {
    ring: "ring-gray-100 dark:ring-gray-800",
    chip: "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300",
  },
  green: {
    ring: "ring-[#8fae73]/40 dark:ring-[#8fae73]/30",
    chip: "bg-[#8fae73]/15 text-[#4f6b3a] dark:bg-[#8fae73]/15 dark:text-[#b9d39f]",
  },
  orange: {
    ring: "ring-[#d9a86a]/60 dark:ring-[#d9a86a]/40",
    chip: "bg-[#d9a86a]/20 text-[#8a5a1c] dark:bg-[#d9a86a]/15 dark:text-[#e8c38f]",
  },
} as const;

const SAND_TEXT = "text-[#8a5a1c] dark:text-[#e8c38f]";
const amountTone = (n: number) =>
  n < 0 ? "text-[#c9584f] dark:text-[#e8938a]" : "text-[#5d7a45] dark:text-[#a9c48f]";
const CATEGORY_OPTIONS = SUBCATEGORIES.map((c) => ({ value: c, label: c }));
const SHOWN = 6;

function Chevron({ open, className = "" }: { open: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="currentColor"
      className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${open ? "rotate-180" : ""} ${className}`}
      aria-hidden
    >
      <path d="M4.2 6.2a.75.75 0 0 1 1.06 0L8 8.94l2.74-2.74a.75.75 0 1 1 1.06 1.06l-3.27 3.27a.75.75 0 0 1-1.06 0L4.2 7.26a.75.75 0 0 1 0-1.06Z" />
    </svg>
  );
}

/**
 * What each answer means and what it does to the numbers — shown in the
 * "What do these mean?" box and as each button's tooltip.
 */
const HELP = {
  in: [
    {
      chip: "Refund",
      what: "Money back for something you paid for — a return, or a friend paying you back for dinner.",
      effect: "Pick the category it belongs to. That category's spending goes down by this amount, so Remaining goes up and the gap closes.",
    },
    {
      chip: "Extra money",
      what: "Money that isn't a refund or your salary — a switching bonus, a gift, money taken back out of a pot.",
      effect: "Your budget stays as it is; the check counts it as explained. It's spare, so it's worth moving to savings.",
    },
    {
      chip: "My own account",
      what: "You moved it in from another of your accounts on the Budget tab, such as Marcus.",
      effect: "Nothing changed overall, so it's left out of every sum. If it came from Marcus, lower the Marcus card to match.",
    },
  ],
  out: [
    {
      chip: "Spending",
      what: "Something you bought that never got a category.",
      effect: "Pick the category. It's added to that category's spending, so Remaining goes down and the gap closes.",
    },
    {
      chip: "Saved / pot",
      what: "Money you put aside on purpose — savings, investments, a Monzo pot, your home contribution.",
      effect: "Your budget stays as it is; the check counts it as explained.",
    },
    {
      chip: "My own account",
      what: "You moved it to another of your accounts on the Budget tab, such as Marcus.",
      effect: "Nothing changed overall, so it's left out of every sum. If it went to Marcus, raise the Marcus card to match.",
    },
  ],
} as const;

const tip = (side: "in" | "out", i: number) => `${HELP[side][i].what} ${HELP[side][i].effect}`;

/** The legend for the three answers, only for the directions on screen. */
function SortHelp({ hasIn, hasOut, id }: { hasIn: boolean; hasOut: boolean; id: string }) {
  const block = (title: string, items: (typeof HELP)["in" | "out"]) => (
    <div>
      <p className="text-[11px] font-semibold text-gray-700 dark:text-gray-200">{title}</p>
      <dl className="mt-1 space-y-1.5">
        {items.map((h) => (
          <div key={h.chip} className="text-[11px] leading-snug">
            <dt className="inline text-[11px] font-semibold text-gray-800 dark:text-gray-100">{h.chip} — </dt>
            <dd className="inline text-gray-600 dark:text-gray-300">
              {h.what} <span className="text-gray-500 dark:text-gray-400">{h.effect}</span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
  return (
    <div id={id} className="mt-2 space-y-3 rounded-xl bg-gray-50 px-3 py-2.5 dark:bg-gray-800/60">
      {hasIn && block("Money in (+)", HELP.in)}
      {hasOut && block("Money out (−)", HELP.out)}
      <p className="text-[11px] text-gray-500 dark:text-gray-400">
        Changed your mind? Labels can be undone under Already explained; a category can be changed in Transactions.
      </p>
    </div>
  );
}

const HELP_KEY = "parity-sort-help";
/** Open until it's been closed once; remembered per browser, never required. */
const readHelpOpen = () => {
  try {
    return localStorage.getItem(HELP_KEY) !== "closed";
  } catch {
    return true;
  }
};
const writeHelpOpen = (open: boolean) => {
  try {
    localStorage.setItem(HELP_KEY, open ? "open" : "closed");
  } catch {
    /* private mode — just don't remember */
  }
};

const chip =
  "rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-40 dark:ring-gray-700 dark:text-gray-300 dark:hover:bg-gray-800";

/** One transaction to sort, with the three ways it can go. */
function SortItem({
  row,
  onLabel,
  onCategorise,
  disabled,
}: {
  row: SortRow;
  onLabel: (flagId: string, label: ParityLabel | null) => void;
  onCategorise: (row: SortRow, subcategory: string) => void;
  disabled: boolean;
}) {
  const [picking, setPicking] = useState(false);
  const isIn = row.amount > 0;
  const side = isIn ? "in" : "out";
  return (
    <li className="py-2.5">
      <div className="flex items-baseline gap-3">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-gray-800 dark:text-gray-100">{row.description}</span>
          <span className="text-[11px] text-gray-400">
            {dayMonth(row.created)} · {SOURCE_LABEL[row.source] ?? row.source}
            {row.why === "unlinked_bill" ? " · bill not linked in the Rent tab" : ""}
          </span>
        </span>
        <span className={`shrink-0 text-sm font-semibold tabular-nums ${amountTone(row.amount)}`}>{signed(row.amount)}</span>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        {picking ? (
          <>
            <Select
              value=""
              placeholder={isIn ? "Refund for…" : "Spent on…"}
              ariaLabel={`${isIn ? "Refund" : "Spending"} category for ${row.description}`}
              options={CATEGORY_OPTIONS}
              onChange={(v) => {
                setPicking(false);
                onCategorise(row, v);
              }}
              className="min-w-[10rem] rounded-full px-3 py-1 text-[11px] font-semibold ring-1 ring-gray-300 dark:ring-gray-600"
            />
            <button type="button" className="px-1 text-[11px] text-gray-400" onClick={() => setPicking(false)}>
              Cancel
            </button>
            <p className="basis-full text-[11px] leading-snug text-gray-500 dark:text-gray-400">
              {isIn
                ? `Pick what it was a refund for — that category's spending drops by ${gbp0(row.amount)}.`
                : `Pick what it was spent on — that category's spending goes up by ${gbp0(-row.amount)}.`}
            </p>
          </>
        ) : (
          <>
            <button type="button" disabled={disabled} className={chip} title={tip(side, 0)} onClick={() => setPicking(true)}>
              {HELP[side][0].chip}
            </button>
            <button type="button" disabled={disabled} className={chip} title={tip(side, 1)} onClick={() => onLabel(row.flagId, isIn ? "extra" : "saved")}>
              {HELP[side][1].chip}
            </button>
            <button type="button" disabled={disabled} className={chip} title={tip(side, 2)} onClick={() => onLabel(row.flagId, "own")}>
              {HELP[side][2].chip}
            </button>
          </>
        )}
      </div>
    </li>
  );
}

function GroupRow({
  group,
  onUndo,
  disabled,
}: {
  group: ParityGroup;
  onUndo: (flagId: string) => void;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <li className="py-2.5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        className="flex w-full items-baseline gap-3 text-left"
      >
        <span className="min-w-0 flex-1 text-sm font-semibold text-gray-800 dark:text-gray-100">{group.title}</span>
        <span className={`shrink-0 text-sm font-bold tabular-nums ${amountTone(group.amount)}`}>{signed(group.amount)}</span>
        <Chevron open={open} className="self-center" />
      </button>
      <p className="mt-0.5 pr-7 text-xs leading-snug text-gray-500 dark:text-gray-400">{group.note}</p>
      {open && (
        <ul id={id} className="mt-2 space-y-1 border-l-2 border-gray-100 pl-3 dark:border-gray-800">
          {group.rows.map((r, i) => (
            <li key={i} className="flex items-baseline gap-3 text-xs tabular-nums">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-gray-700 dark:text-gray-200">{r.label}</span>
                {r.sub && <span className="text-[11px] text-gray-400">{r.sub}</span>}
              </span>
              {r.flagId && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onUndo(r.flagId!)}
                  className="shrink-0 text-[11px] font-semibold text-gray-400 underline disabled:opacity-40"
                >
                  Undo
                </button>
              )}
              <span className="shrink-0 text-gray-600 dark:text-gray-300">{signed(r.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

interface Props {
  result: ParityResult;
  /** Balances not to trust, e.g. "Lloyds from 26 Nov" (`balanceWarnings`). */
  stale: string[];
  onLabel: (flagId: string, label: ParityLabel | null) => void;
  onCategorise: (row: SortRow, subcategory: string) => void;
  /** False until the saved labels have loaded — saving earlier would wipe them. */
  canEdit: boolean;
}

/**
 * Remaining should equal Total Balance (BUSINESS_RULES.md). The panel says by
 * how much they differ, lists the transactions the budget doesn't know about
 * so each can be sorted in a tap, and keeps what's already explained below.
 */
export default function ParityPanel({ result, stale, onLabel, onCategorise, canEdit }: Props) {
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [showOwn, setShowOwn] = useState(false);
  const [helpOpen, setHelpOpen] = useState(readHelpOpen);
  const panelId = useId();
  const helpId = useId();
  const { level, difference, unexplained, groups, toSort, own, untraced } = result;
  const tone = TONE[level];
  const even = Math.abs(difference) < PARITY_TOLERANCE;

  const headline = even
    ? "Your accounts match your budget"
    : `Your accounts hold ${gbp0(Math.abs(difference))} ${difference > 0 ? "more" : "less"} than your budget says`;
  const status =
    level === "ok" ? "In step" : level === "green" ? "All explained" : `${gbp0(Math.abs(unexplained))} to explain`;
  const rows = showAll ? toSort : toSort.slice(0, SHOWN);

  return (
    <div className={`rounded-2xl bg-white ring-1 dark:bg-gray-900 ${tone.ring}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        className="flex w-full items-center gap-3 px-3 py-3 text-left sm:px-5"
      >
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${tone.chip}`}>{status}</span>
            <span className="text-sm font-semibold text-gray-800 dark:text-gray-100">{headline}</span>
          </span>
          <span className="mt-1 block text-xs tabular-nums text-gray-500 dark:text-gray-400">
            Remaining {gbp0(result.remaining)} · Total Balance {gbp0(result.totalBalance)}
            {level === "orange" && toSort.length > 0 && ` · ${toSort.length} to sort`}
          </span>
        </span>
        <Chevron open={open} />
      </button>

      {open && (
        <div id={panelId} className="border-t border-gray-100 px-3 pb-4 dark:border-gray-800 sm:px-5">
          {toSort.length > 0 && (
            <section className="pt-3">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">To sort</h3>
                <button
                  type="button"
                  aria-expanded={helpOpen}
                  aria-controls={helpOpen ? helpId : undefined}
                  onClick={() => {
                    setHelpOpen((v) => !v);
                    writeHelpOpen(!helpOpen);
                  }}
                  className="flex items-center gap-1 text-[11px] font-semibold text-gray-500 underline dark:text-gray-400"
                >
                  <svg viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5" aria-hidden>
                    <path d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1Zm0 3a.9.9 0 1 1 0 1.8A.9.9 0 0 1 8 4Zm1.1 7.5H6.9a.6.6 0 0 1 0-1.2h.5V8H7a.6.6 0 0 1 0-1.2h1.1c.33 0 .6.27.6.6v2.9h.4a.6.6 0 0 1 0 1.2Z" />
                  </svg>
                  {helpOpen ? "Hide help" : "What do these mean?"}
                </button>
              </div>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                Money in or out your budget doesn't know about. Say what each one is and the gap closes.
              </p>
              {helpOpen && (
                <SortHelp id={helpId} hasIn={toSort.some((r) => r.amount > 0)} hasOut={toSort.some((r) => r.amount < 0)} />
              )}
              <ul className="divide-y divide-gray-100 dark:divide-gray-800">
                {rows.map((r) => (
                  <SortItem key={r.flagId} row={r} onLabel={onLabel} onCategorise={onCategorise} disabled={!canEdit} />
                ))}
              </ul>
              {toSort.length > SHOWN && (
                <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-1 text-xs font-semibold text-gray-500 underline">
                  {showAll ? "Show fewer" : `Show ${toSort.length - SHOWN} more`}
                </button>
              )}
            </section>
          )}

          {Math.abs(untraced) >= PARITY_TOLERANCE && (
            <p className={`mt-3 rounded-xl bg-[#d9a86a]/10 px-3 py-2 text-xs ${SAND_TEXT}`}>
              {signed(untraced)} isn't tied to any transaction here.
              {stale.length
                ? ` Check these balances first: ${stale.join("; ")}.`
                : " Usually Marcus not updated, or a balance the bank hasn't refreshed."}
            </p>
          )}

          {groups.length > 0 && (
            <section className="pt-4">
              <h3 className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">Already explained</h3>
              <ul className="divide-y divide-gray-100 dark:divide-gray-800">
                {groups.map((g) => (
                  <GroupRow key={g.id} group={g} onUndo={(id) => onLabel(id, null)} disabled={!canEdit} />
                ))}
              </ul>
            </section>
          )}

          {(own.length > 0 || result.transferPairs > 0) && (
            <div className="mt-3 text-[11px] text-gray-400">
              {result.transferPairs > 0 &&
                `${result.transferPairs} pair${result.transferPairs === 1 ? "" : "s"} that cancel each other out left out (moves between your accounts or pots, reversed charges). `}
              {own.length > 0 && (
                <button type="button" className="underline" onClick={() => setShowOwn((v) => !v)}>
                  {showOwn ? "Hide" : "Show"} {own.length} marked as your own account
                </button>
              )}
              {showOwn && (
                <ul className="mt-1 space-y-1">
                  {own.map((r) => (
                    <li key={r.flagId} className="flex items-baseline gap-3 tabular-nums">
                      <span className="min-w-0 flex-1 truncate">
                        {dayMonth(r.created)} · {r.description}
                      </span>
                      <button type="button" disabled={!canEdit} className="font-semibold underline disabled:opacity-40" onClick={() => onLabel(r.flagId, null)}>
                        Undo
                      </button>
                      <span>{signed(r.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {stale.length > 0 && Math.abs(untraced) < PARITY_TOLERANCE && (
            <p className="mt-3 text-[11px] text-gray-400">Check: {stale.join("; ")}.</p>
          )}
        </div>
      )}
    </div>
  );
}
