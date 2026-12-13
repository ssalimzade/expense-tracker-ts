import type { ReactNode } from "react";
import type { RentData } from "../../types/rent";
import { gbp0, currentMonthKey } from "../../lib/format";
import { rentMonthCost } from "../../lib/pots";
import { HeroBarChart, HeroChartHeader } from "../HeroCharts";


/**
 * The Rent header's minimal chart: what each month costs you, rent included —
 * each month's bills as `rentMonthCost` counts them, so it adds up to the
 * headline beside it.
 */
export function BillsHeroChart({ data, months, className }: { data: RentData; months: string[]; className?: string }) {
  const current = currentMonthKey();
  const monthTotal = (m: string) => rentMonthCost(data, m);
  // The caption names this month first, then the dashed line's average.
  const thisMonth = months.includes(current) ? monthTotal(current) : 0;
  // A year with nothing set yet would draw an empty box; say so instead.
  const empty = months.every((m) => monthTotal(m) === 0);
  // A plan year's caption names the first month with bills set.
  const firstSet = months.find((m) => monthTotal(m) > 0);
  // Bills barely move month to month, so the scale starts near the cheapest
  // month set and a dashed line marks the average of the bars shown: what
  // stands out is the change. The caption always names that average.
  // Months up to now, like the hero's own average; a year still all ahead uses every month.
  const upToNow = months.filter((m) => m <= current && monthTotal(m) > 0);
  const set = (upToNow.length ? upToNow : months).map(monthTotal).filter((v) => v > 0);
  const zoom = set.length > 1;
  const average = zoom ? set.reduce((s, v) => s + v, 0) / set.length : 0;
  // The caption: this month (or, for a year still ahead, the first month set),
  // then the average that the dashed line draws — two small glass chips.
  const lead =
    thisMonth > 0
      ? { amount: thisMonth, label: "this month" }
      : firstSet && firstSet > current
        ? {
            amount: monthTotal(firstSet),
            label: `from ${new Date(Number(firstSet.slice(0, 4)), Number(firstSet.slice(5, 7)) - 1, 1).toLocaleString("en-GB", { month: "long" })}`,
          }
        : null;
  return (
    <div>
      <HeroChartHeader
        title="Rent & bills each month"
        clampNote={empty}
        note={
          empty ? (
            "nothing set yet"
          ) : lead || zoom ? (
            <span className="mt-1 inline-flex flex-wrap items-center gap-1.5">
              {lead && <CaptionChip amount={gbp0(lead.amount)} label={lead.label} />}
              {zoom && (
                <CaptionChip
                  amount={gbp0(average)}
                  label="average"
                  // The chart's own dashed average line, in miniature.
                  swatch={<span aria-hidden className="w-3.5 border-t-2 border-dashed border-white/80" />}
                />
              )}
            </span>
          ) : undefined
        }
      />
      {!empty && <HeroBarChart
        className={className}
        valueLabel="Rent & bills"
        format={gbp0}
        zoom={zoom}
        average={zoom ? average : undefined}
        data={months.map((m) => {
          const d = new Date(`${m}-01`);
          return {
            label: d.toLocaleString("en-GB", { month: "long" }),
            title: d.toLocaleString("en-GB", { month: "long", year: "numeric" }),
            value: monthTotal(m),
            // Months still to come are planned, not spent — the fainter bar says so.
            faded: m > current,
          };
        })}
      />}
    </div>
  );
}

/** One caption figure: a soft glass chip, the figure bold and its words quieter. */
function CaptionChip({ amount, label, swatch }: { amount: string; label: string; swatch?: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-white/10 px-2.5 py-0.5 ring-1 ring-white/15">
      {swatch}
      <span className="tabular-nums">{amount}</span>
      <span className="text-xs font-medium text-white/70">{label}</span>
    </span>
  );
}
