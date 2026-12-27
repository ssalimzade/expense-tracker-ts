import type { ProjectionView, ProjectionInput, AllocationField } from "../../types/projections";
import { gbp0, londonToday } from "../../lib/format";
import { planningMonth } from "../../lib/payday";
import { EarlierMonthsButton, useEarlierMonths } from "../EarlierMonths";
import { commitOnEnter } from "../../lib/keys";
import { Card } from "../common";
import MoneyInput from "../MoneyInput";
import Tooltip from "../Tooltip";

const mo = (m: string) => new Date(`${m}-01`).toLocaleString("en-GB", { month: "long" });


interface Props {
  rows: ProjectionView[];
  onProjectionField: (month: string, field: ProjectionInput, value: number) => void;
  onNotes: (month: string, value: string) => void;
  onAllocation: (month: string, field: AllocationField, value: number) => void;
}

const CURRENT_TINT = "bg-[#4d7c8a]/[0.08] dark:bg-[#4d7c8a]/[0.14]";

// The month being planned stands out (the one the latest payday funds, as on
// the Payday page); months past it are still estimates, so they fade.
function monthCellClass(month: string, planning: string) {
  return [
    "px-1 py-2 text-center",
    month > planning ? "opacity-50" : "",
    month === planning ? CURRENT_TINT : "",
  ].join(" ");
}

// The label column stays put while the months scroll sideways.
const STICKY = "sticky left-0 z-10 bg-white dark:bg-gray-900";

/** A small heading row that opens each block of the plan. */
function Group({ label, span, children }: { label: string; span: number; children: React.ReactNode }) {
  return (
    <>
      <tr className="border-t border-gray-100 dark:border-gray-800">
        <td className={`${STICKY} px-5 pb-1 pt-3 text-[10px] font-bold uppercase tracking-[0.14em] text-gray-400`}>{label}</td>
        <td colSpan={span} />
      </tr>
      {children}
    </>
  );
}

interface Line {
  label: string;
  value: (row: ProjectionView) => number;
  commit: (month: string, n: number) => void;
}

export default function ProjectionsTable({ rows, onProjectionField, onNotes, onAllocation }: Props) {
  const today = londonToday();
  const current = today.slice(0, 7);
  const planning = planningMonth(today);
  // The highlighted month's tag. Early in a month that month is still the one
  // being planned, so "Now" says both.
  const highlightTag = planning === current ? "Now" : "Planning";
  // Phones open with this month and the last couple; anything older is one tap away.
  const earlierMonths = useEarlierMonths(rows, (r) => r.month, current);
  const phoneRows = earlierMonths.shown;

  const field = (label: string, key: ProjectionInput, pick: (r: ProjectionView) => number): Line => ({
    label,
    value: pick,
    commit: (m, n) => onProjectionField(m, key, n),
  });
  const alloc = (label: string, key: AllocationField): Line => ({
    label,
    value: (r) => r[key],
    commit: (m, n) => onAllocation(m, key, n),
  });
  const groups: { label: string; lines: Line[] }[] = [
    {
      label: "Income",
      lines: [
        field("Salary", "salary", (r) => r.salary),
        field("Bonus", "bonus", (r) => r.bonus),
        field("Other P/L", "other_pl", (r) => r.other_pl),
      ],
    },
    {
      label: "Costs",
      lines: [
        field("Monthly", "monthly_costs", (r) => r.monthly_costs),
        field("Rent", "housing_costs", (r) => r.rent),
      ],
    },
    {
      label: "Put aside",
      lines: [
        alloc("Home", "home_contributions"),
        alloc("Savings", "savings"),
        alloc("Investments", "investments"),
      ],
    },
  ];

  return (
    // Phones drop the outer card: each month is its own box, like Savings.
    <Card className="p-0 overflow-hidden max-md:!p-0 max-md:overflow-visible max-md:!bg-transparent max-md:!ring-0">
      <div className="px-1 pb-3 md:border-b md:border-gray-100 md:px-6 md:py-4 md:dark:border-gray-800">
        <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-gray-400">
          Monthly Plan
        </h2>
      </div>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 dark:border-gray-800">
              <th className={`${STICKY} px-5 py-3`} />
              {rows.map((row) => (
                <th
                  key={row.month}
                  className={`whitespace-nowrap px-1 py-3 text-center text-[11px] font-semibold uppercase tracking-wide text-gray-600 dark:text-white ${
                    row.month === planning ? CURRENT_TINT : ""
                  }`}
                >
                  {mo(row.month)}
                  {row.month === planning ? (
                    <span className="mt-0.5 block text-[9px] font-bold tracking-[0.14em] text-[#3b6070] dark:text-[#8fbfcc]">{highlightTag}</span>
                  ) : row.month === current ? (
                    <span className="mt-0.5 block text-[9px] font-semibold tracking-[0.14em] text-gray-400 dark:text-gray-500">Now</span>
                  ) : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <Group key={g.label} label={g.label} span={rows.length}>
                {g.lines.map((line) => (
                  <tr key={line.label} className="group hover:bg-gray-50 dark:hover:bg-gray-800/40">
                    <td className={`${STICKY} whitespace-nowrap px-5 py-2 text-sm font-medium text-gray-700 group-hover:bg-gray-50 dark:text-gray-300 dark:group-hover:bg-gray-800`}>
                      {line.label}
                    </td>
                    {rows.map((row) => (
                      <td key={row.month} className={monthCellClass(row.month, planning)}>
                        <MoneyInput value={line.value(row)} onCommit={(n) => line.commit(row.month, n)} allowNegative className="!w-[4.5rem] !px-1" />
                      </td>
                    ))}
                  </tr>
                ))}
              </Group>
            ))}

            <tr className="border-t-2 border-gray-200 dark:border-gray-700">
              <td className={`${STICKY} whitespace-nowrap px-5 py-3 text-xs font-bold uppercase tracking-wider text-gray-900 dark:text-white`}>
                Buffer
              </td>
              {rows.map((row) => (
                <td
                  key={row.month}
                  className={`${monthCellClass(row.month, planning)} !py-3 font-bold tabular-nums whitespace-nowrap ${
                    row.buffer < 0 ? "text-red-600 dark:text-red-400" : "text-emerald-600 dark:text-emerald-400"
                  }`}
                >
                  {gbp0(row.buffer)}
                </td>
              ))}
            </tr>

            <tr className="border-t border-gray-100 dark:border-gray-800">
              <td className={`${STICKY} whitespace-nowrap px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-gray-400`}>
                Notes
              </td>
              {rows.map((row) => (
                <td key={row.month} className={monthCellClass(row.month, planning)}>
                  <Tooltip label={row.notes} className="block">
                    <input
                      defaultValue={row.notes}
                      key={row.notes}
                      placeholder="Notes…"
                      onBlur={(e) => e.target.value !== row.notes && onNotes(row.month, e.target.value)}
                      onKeyDown={commitOnEnter(row.notes)}
                      className="w-[4.5rem] truncate rounded-lg border border-transparent bg-transparent px-2 py-1 text-sm placeholder-gray-300 focus:border-gray-200 focus:outline-none dark:placeholder-gray-600 dark:focus:border-gray-700"
                    />
                  </Tooltip>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>

      {/* Mobile cards — one per month */}
      <EarlierMonthsButton
        earlier={earlierMonths.earlier}
        expanded={earlierMonths.expanded}
        onToggle={earlierMonths.toggle}
        className="mb-2 rounded-2xl bg-white px-4 py-3 ring-1 ring-gray-100 hover:bg-gray-50 dark:bg-gray-900 dark:ring-gray-800 dark:hover:bg-gray-800/60 md:hidden"
      />
      <ul className="space-y-2 md:hidden">
        {phoneRows.map((row) => {
          const field = (label: string, value: number, onCommit: (n: number) => void, color?: string) => (
            <div className="flex items-center justify-between gap-2">
              <span className="text-gray-400">{label}</span>
              <MoneyInput value={value} onCommit={onCommit} color={color} allowNegative className="!w-16 !px-1 !text-right" />
            </div>
          );
          return (
            <li
              key={row.month}
              className={`rounded-2xl bg-white p-3.5 ring-1 dark:bg-gray-900 ${row.month > planning ? "opacity-60" : ""} ${
                row.month === planning ? "ring-[#4d7c8a]/70" : "ring-gray-100 dark:ring-gray-800"
              }`}
            >
              <div className="flex items-center gap-2 text-sm font-bold text-gray-800 dark:text-gray-100">
                {mo(row.month)}
                {row.month === planning ? (
                  <span className="rounded-full bg-[#4d7c8a]/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.14em] text-[#3b6070] dark:text-[#8fbfcc]">
                    {highlightTag}
                  </span>
                ) : row.month === current ? (
                  <span className="rounded-full bg-gray-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.14em] text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                    Now
                  </span>
                ) : null}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-x-5 gap-y-1 text-xs">
                <div className="space-y-1">
                  {field("Salary", row.salary, (n) => onProjectionField(row.month, "salary", n))}
                  {field("Bonus", row.bonus, (n) => onProjectionField(row.month, "bonus", n))}
                  {field("Monthly costs", row.monthly_costs, (n) => onProjectionField(row.month, "monthly_costs", n))}
                  {field("Rent", row.rent, (n) => onProjectionField(row.month, "housing_costs", n))}
                </div>
                <div className="space-y-1">
                  {field("Home", row.home_contributions, (n) => onAllocation(row.month, "home_contributions", n))}
                  {field("Savings", row.savings, (n) => onAllocation(row.month, "savings", n))}
                  {field("Investments", row.investments, (n) => onAllocation(row.month, "investments", n))}
                  {field("Other P/L", row.other_pl, (n) => onProjectionField(row.month, "other_pl", n))}
                </div>
              </div>
              {/* The figure sits right after its label, not at the card's far edge. */}
              <div className="mt-2 flex items-baseline gap-2 border-t border-gray-100 pt-2 dark:border-gray-800">
                <span className="text-xs font-semibold uppercase tracking-wide text-gray-400">Buffer</span>
                <span className={`text-base font-bold tabular-nums ${row.buffer < 0 ? "text-red-600 dark:text-red-400" : "text-emerald-600 dark:text-emerald-400"}`}>
                  {gbp0(row.buffer)}
                </span>
              </div>
              <input
                defaultValue={row.notes}
                key={row.notes}
                placeholder="Notes…"
                onBlur={(e) => e.target.value !== row.notes && onNotes(row.month, e.target.value)}
                onKeyDown={commitOnEnter(row.notes)}
                className="mt-2 w-full rounded-lg border border-gray-200 bg-transparent px-2 py-1 text-sm placeholder-gray-300 focus:border-gray-300 focus:outline-none dark:border-gray-700 dark:placeholder-gray-600"
              />
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
