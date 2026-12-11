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
  // The figure beside the chart is already the average, so name this month instead.
  const thisMonth = months.includes(current) ? monthTotal(current) : 0;
  // A year with nothing set yet would draw an empty box; say so instead.
  const empty = months.every((m) => monthTotal(m) === 0);
  // A plan year's caption names the first month with bills set.
  const firstSet = months.find((m) => monthTotal(m) > 0);
  const set = months.filter((m) => monthTotal(m) > 0);
  const average = set.length ? set.reduce((s, m) => s + monthTotal(m), 0) / set.length : 0;
  // Bills barely move month to month, so the scale starts near the cheapest
  // month and a dashed line marks the average: what stands out is the change.
  const zoom = set.length === months.length && set.length > 1;
  return (
    <div>
      <HeroChartHeader
        title="Rent & bills each month"
        note={
          empty
            ? "nothing set yet"
            : thisMonth > 0
              ? `${gbp0(thisMonth)} this month${zoom ? ` · average ${gbp0(average)}, dashed` : ""}`
              : firstSet && firstSet > current
                ? `${gbp0(monthTotal(firstSet))} from ${new Date(Number(firstSet.slice(0, 4)), Number(firstSet.slice(5, 7)) - 1, 1).toLocaleString("en-GB", { month: "long" })}`
                : undefined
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
