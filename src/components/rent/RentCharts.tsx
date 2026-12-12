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
  const avgText = zoom ? `${gbp0(average)} average` : "";
  const lead =
    thisMonth > 0
      ? `${gbp0(thisMonth)} this month`
      : firstSet && firstSet > current
        ? `${gbp0(monthTotal(firstSet))} from ${new Date(Number(firstSet.slice(0, 4)), Number(firstSet.slice(5, 7)) - 1, 1).toLocaleString("en-GB", { month: "long" })}`
        : "";
  return (
    <div>
      <HeroChartHeader
        title="Rent & bills each month"
        note={
          empty
            ? "nothing set yet"
            : lead || avgText ? (
              <>
                {lead}
                {avgText && (
                  // A drawn dash, matching the chart's average line, instead of the word "dashed".
                  <span className="whitespace-nowrap">
                    {lead && " · "}
                    <span aria-hidden className="mx-1 inline-block w-4 border-t-2 border-dashed border-white/70 align-middle" />
                    {avgText}
                  </span>
                )}
              </>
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
