import { useId, useState, type ReactNode } from "react";
import { gbp, gbp0 } from "../../lib/format";
import { PARITY_TOLERANCE, dayMonth, signed, signed0, type ParityCause, type ParityResult } from "../../lib/parity";

const SOURCE_LABEL: Record<string, string> = {
  monzo: "Monzo",
  chase: "Chase",
  santander: "Santander",
  nationwide: "Nationwide",
  amex: "AMEX",
  flex: "Flex",
};

/** Muted, per STYLING_GUIDELINES — moss for explained, sand for "look here". */
const TONE = {
  ok: {
    ring: "ring-gray-100 dark:ring-gray-800",
    chip: "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300",
    dot: "bg-gray-400",
  },
  green: {
    ring: "ring-[#8fae73]/40 dark:ring-[#8fae73]/30",
    chip: "bg-[#8fae73]/15 text-[#4f6b3a] dark:bg-[#8fae73]/15 dark:text-[#b9d39f]",
    dot: "bg-[#8fae73]",
  },
  orange: {
    ring: "ring-[#d9a86a]/60 dark:ring-[#d9a86a]/40",
    chip: "bg-[#d9a86a]/20 text-[#8a5a1c] dark:bg-[#d9a86a]/15 dark:text-[#e8c38f]",
    dot: "bg-[#d9a86a]",
  },
} as const;

function StatusIcon({ level }: { level: ParityResult["level"] }) {
  if (level === "orange")
    return (
      <svg viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5" aria-hidden>
        <path d="M8.9 1.6a1 1 0 0 0-1.8 0L.6 13.4A1 1 0 0 0 1.5 15h13a1 1 0 0 0 .9-1.6L8.9 1.6ZM8 5.5a.8.8 0 0 1 .8.8v3.4a.8.8 0 0 1-1.6 0V6.3a.8.8 0 0 1 .8-.8Zm0 7.6a.95.95 0 1 1 0-1.9.95.95 0 0 1 0 1.9Z" />
      </svg>
    );
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5" aria-hidden>
      <path d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1Zm3.2 5.3-3.7 4.2a.75.75 0 0 1-1.1 0L4.8 8.8a.75.75 0 1 1 1.1-1l1 1.1 3.2-3.6a.75.75 0 0 1 1.1 1Z" />
    </svg>
  );
}

const amountTone = (n: number) =>
  n < 0 ? "text-[#c9584f] dark:text-[#e8938a]" : "text-[#5d7a45] dark:text-[#a9c48f]";

function CauseBlock({ cause, action, dim }: { cause: ParityCause; action?: ReactNode; dim?: boolean }) {
  return (
    <li className={`py-2.5 ${dim ? "opacity-60" : ""}`}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-semibold text-gray-800 dark:text-gray-100">{cause.label}</span>
        <span className={`shrink-0 text-sm font-bold tabular-nums ${amountTone(cause.amount)}`}>
          {signed(cause.amount)}
        </span>
      </div>
      <p className="mt-0.5 text-xs leading-snug text-gray-500 dark:text-gray-400">{cause.why}</p>
      {cause.lines.length > 1 || cause.id === "carry_in" ? (
        <ul className="mt-1.5 space-y-0.5 border-l-2 border-gray-100 pl-3 dark:border-gray-800">
          {cause.lines.map((l, i) => (
            <li key={i} className="flex justify-between gap-3 text-xs tabular-nums text-gray-500 dark:text-gray-400">
              <span className="min-w-0 truncate">{l.label}</span>
              <span className="shrink-0">{signed(l.amount)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {action}
    </li>
  );
}

interface Props {
  result: ParityResult;
  /** "Moved" tick for the opening figure. */
  carryInMoved: boolean;
  onToggleCarryIn: (moved: boolean) => void;
  /** False until the saved ticks have loaded — saving earlier would wipe them. */
  canToggleCarryIn: boolean;
  /** Live balances older than a couple of days, e.g. "Nationwide 26 Nov". */
  stale: string[];
}

/**
 * Remaining should equal Total Balance (BUSINESS_RULES.md). This row says
 * whether it does, and when it doesn't, what accounts for the gap: green when
 * every pound has a known cause, orange when some of it doesn't.
 */
export default function ParityPanel({ result, carryInMoved, onToggleCarryIn, canToggleCarryIn, stale }: Props) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const { level, difference, unexplained, causes, review, carryIn } = result;
  const tone = TONE[level];

  const headline =
    level === "ok"
      ? "In step"
      : level === "green"
        ? "Explained"
        : `${gbp0(Math.abs(unexplained))} unexplained`;
  const sub =
    level === "ok"
      ? "Remaining matches Total Balance."
      : level === "green"
        ? `The ${gbp0(Math.abs(difference))} gap has known causes.`
        : causes.length
          ? "Part of the gap has known causes; the rest needs a look."
          : "Nothing known accounts for the gap.";

  const shownRows = review.rows.slice(0, 8);
  // The opening figure is shown with its tick even once moved, so it can be undone.
  const carryInShown = carryIn && Math.abs(carryIn.amount) >= 0.005;

  return (
    <div className={`rounded-2xl bg-white ring-1 dark:bg-gray-900 ${tone.ring}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 px-3 py-3 text-left sm:px-5"
      >
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${tone.chip}`}>
          <StatusIcon level={level} />
          {headline}
        </span>
        <span className="min-w-0 flex-1 text-xs text-gray-500 dark:text-gray-400">
          <span className="font-semibold text-gray-700 dark:text-gray-200">Remaining should equal Total Balance.</span>{" "}
          {sub}
        </span>
        <span className="flex items-center gap-3 text-xs tabular-nums text-gray-500 dark:text-gray-400">
          <span>
            Remaining <b className="text-gray-800 dark:text-gray-100">{gbp0(result.remaining)}</b>
          </span>
          <span>
            Total <b className="text-gray-800 dark:text-gray-100">{gbp0(result.totalBalance)}</b>
          </span>
          <span>
            Diff <b className={Math.abs(difference) < PARITY_TOLERANCE ? "text-gray-800 dark:text-gray-100" : amountTone(difference)}>
              {Math.abs(difference) < PARITY_TOLERANCE ? "£0" : signed0(difference)}
            </b>
          </span>
          <svg
            viewBox="0 0 16 16"
            fill="currentColor"
            className={`h-4 w-4 text-gray-400 transition-transform ${open ? "rotate-180" : ""}`}
            aria-hidden
          >
            <path d="M4.2 6.2a.75.75 0 0 1 1.06 0L8 8.94l2.74-2.74a.75.75 0 1 1 1.06 1.06l-3.27 3.27a.75.75 0 0 1-1.06 0L4.2 7.26a.75.75 0 0 1 0-1.06Z" />
          </svg>
        </span>
      </button>

      {open && (
        <div id={panelId} className="border-t border-gray-100 px-3 pb-4 pt-1 dark:border-gray-800 sm:px-5">
          {/* Explained */}
          {causes.length || carryInShown ? (
            <ul className="divide-y divide-gray-100 dark:divide-gray-800">
              {causes
                .filter((c) => c.id !== "carry_in")
                .map((c) => (
                  <CauseBlock key={c.id} cause={c} />
                ))}
              {carryInShown && (
                  <CauseBlock
                    cause={carryIn}
                    dim={carryInMoved}
                    action={
                      <button
                        type="button"
                        onClick={() => onToggleCarryIn(!carryInMoved)}
                        disabled={!canToggleCarryIn}
                        className={`mt-2 rounded-xl disabled:opacity-40 px-3 py-1.5 text-xs font-semibold ${
                          carryInMoved
                            ? "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300"
                            : "bg-gray-900 text-white dark:bg-white dark:text-gray-900"
                        }`}
                      >
                        {carryInMoved ? "Moved ✓ · undo" : "Mark as moved to savings / investments"}
                      </button>
                    }
                  />
              )}
            </ul>
          ) : null}

          {/* Unexplained */}
          <div className="mt-2 flex items-baseline justify-between rounded-xl bg-gray-50 px-3 py-2 dark:bg-gray-800/60">
            <span className="text-sm font-semibold text-gray-700 dark:text-gray-200">Unexplained</span>
            <span
              className={`text-sm font-bold tabular-nums ${
                Math.abs(unexplained) < PARITY_TOLERANCE ? "text-gray-500" : "text-[#8a5a1c] dark:text-[#e8c38f]"
              }`}
            >
              {Math.abs(unexplained) < PARITY_TOLERANCE ? "£0" : signed(unexplained)}
            </span>
          </div>

          {/* Worth a look */}
          {review.rows.length > 0 && (
            <div className="mt-4">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                Worth a look · {gbp(review.net)} net
              </p>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                Money in or out this month that isn't in a budget category or linked in the Rent tab. Categorising a
                refund or payback, or linking a bill, usually closes the gap.
              </p>
              <ul className="mt-2 divide-y divide-gray-100 text-xs dark:divide-gray-800">
                {shownRows.map((r, i) => (
                  <li key={i} className="flex items-center gap-3 py-1.5">
                    <span className="w-12 shrink-0 tabular-nums text-gray-400">{dayMonth(r.created)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-gray-700 dark:text-gray-200">{r.description}</span>
                      <span className="text-gray-400">
                        {SOURCE_LABEL[r.source] ?? r.source}
                        {r.why === "unlinked_bill" ? " · bill not linked in Rent" : ""}
                      </span>
                    </span>
                    <span className={`shrink-0 font-semibold tabular-nums ${amountTone(r.amount)}`}>{signed(r.amount)}</span>
                  </li>
                ))}
              </ul>
              {(review.rows.length > shownRows.length || review.transferPairs > 0) && (
                <p className="mt-1 text-[11px] text-gray-400">
                  {review.rows.length > shownRows.length && `${review.rows.length - shownRows.length} smaller rows not shown. `}
                  {review.transferPairs > 0 &&
                    `${review.transferPairs} transfer${review.transferPairs === 1 ? "" : "s"} between your own accounts left out — they cancel out.`}
                </p>
              )}
            </div>
          )}

          {stale.length > 0 && (
            <p className="mt-3 text-[11px] text-gray-500 dark:text-gray-400">
              <span className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle ${TONE.orange.dot}`} />
              Older balances: {stale.join(", ")}. A balance that hasn't updated throws the check off.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
