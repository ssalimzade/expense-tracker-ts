import { useState } from "react";
import { useRent } from "../../hooks/useRent";
import { useRemuneration } from "../../hooks/useRemuneration";
import { QueryState } from "../common";
import Hero, { HeroChip } from "../Hero";
import YearSwitch from "../YearSwitch";
import type { RentData, RentMatch } from "../../types/rent";
import { currentMonthKey, gbp0 } from "../../lib/format";
import { isFutureYear, monthsOfYear, selectableYears } from "../../lib/years";
import { currentNetMonthly } from "../../lib/remuneration";
import { lastAllocatedMonth, rentIsPaid, rentShare } from "../../lib/rent";
import RentTable from "./RentTable";
import RentPots from "./RentPots";
import { potViews, potsTotal, rentMonthCost } from "../../lib/pots";
import { BillsHeroChart } from "./RentCharts";
import { HouseArt, IN_COLUMN } from "../HeroArt";
import PhoneSectionTabs, { usePhoneSection } from "../PhoneSections";

const SECTIONS = [
  { value: "months", label: "Months" },
  { value: "pots", label: "Pots" },
] as const;

interface Props {
  onOpenTransactions?: (match: RentMatch) => void;
}

export default function RentTab({ onOpenTransactions }: Props) {
  // Read each render, so a tab left open over New Year moves on with it.
  const currentMonth = currentMonthKey();
  const currentYear = currentMonth.slice(0, 4);
  const [year, setYear] = useState(currentYear);
  // The server covers the year asked for and today's window, so the pots
  // (which stand as of today) are right whichever year is on screen.
  const query = useRent(year);
  const remQuery = useRemuneration();
  const section = usePhoneSection("rent-section", SECTIONS);

  return (
    <QueryState isLoading={query.isLoading} error={query.error}>
      {(() => {
        const data: RentData = query.data ?? { items: [], months: {} };
        const reconciled = data.reconciled ?? {};

        const allMonths = [...new Set([...Object.keys(data.months), ...Object.keys(reconciled)])];
        const years = selectableYears(allMonths.map((m) => m.slice(0, 4)));
        // This year and later show every month, so bills can be set before
        // they're paid; a past year shows the months it has.
        const months = [
          ...new Set([...allMonths.filter((m) => m.startsWith(year)), ...(year >= currentYear ? monthsOfYear(year) : [])]),
        ].sort();
        // A year that hasn't started has nothing "so far": its figures are the plan.
        const planning = isFutureYear(year);
        // What an unfilled year is assumed to cost (the last month with bills).
        const carried = lastAllocatedMonth(data);
        // Every headline figure reports your share — the bill net of anything a
        // flatmate covers — so the tab answers "what did this cost me".
        const cost = (m: string, k: string) => rentShare(data, m, k);
        const isPaid = (m: string, k: string) => rentIsPaid(data, m, k);

        // Year-to-date only: months up to and including the current month — or,
        // for a year still to come, the whole of it.
        const ytdMonths = planning ? months : months.filter((m) => m <= currentMonth);

        // Each month as the table totals it: set-asides count when they go into
        // a pot, and a pot's surplus going back to savings doesn't change bills.
        let costYtd = 0;
        let outstanding = 0; // unpaid amounts to date
        for (const m of ytdMonths) {
          costYtd += rentMonthCost(data, m);
          for (const it of data.items) {
            if (!isPaid(m, it.key)) outstanding += cost(m, it.key);
          }
        }

        // Set aside is a live balance, not a running total: it counts what is
        // sitting in the pots right now, across all time, so a pot that has been
        // settled into savings stops being counted.
        const pots = potViews(data, currentMonth);
        const setAside = potsTotal(pots);
        const openPots = pots.filter((p) => !p.closed).length;
        const monthsSet = ytdMonths.filter((m) =>
          data.items.some((it) => cost(m, it.key) > 0)
        ).length;
        const activeMonths = monthsSet || 1;

        // Rent-to-salary % for the current month (rent total / current net monthly).
        const remuneration = remQuery.data ?? [];
        const netPm = currentNetMonthly(remuneration);
        const currentRentTotal = data.items.reduce((s, it) => s + cost(currentMonth, it.key), 0);
        const rentToSalary = netPm > 0 ? (currentRentTotal / netPm) * 100 : 0;

        return (
          <div className="mx-auto max-w-7xl space-y-5">
            <YearSwitch years={years} year={year} onChange={setYear} />
            {/* While another year loads, the last one stays on screen, faded and
                inert, so its figures can't be read or edited as the new year's. */}
            <div
              className={`space-y-5 transition-opacity ${query.isPlaceholderData ? "pointer-events-none opacity-50" : ""}`}
              aria-busy={query.isPlaceholderData}
            >
              <Hero
                gradient="from-sky-500 via-cyan-600 to-teal-700 dark:from-sky-700 dark:via-cyan-800 dark:to-teal-900"
                badge={planning ? `${year} · plan` : `${year} · year to date`}
                label={planning ? "Rent & bills planned" : "Rent & bills so far"}
                value={gbp0(costYtd)}
                decoration={
                  <HouseArt className={IN_COLUMN} />
                }
                under={
                  <HeroChip>
                    {planning && monthsSet === 0
                      ? carried
                        ? `No bills set yet — Projections assumes ${gbp0(carried.total)} a month`
                        : "No bills set yet"
                      : `${gbp0(costYtd / activeMonths)} a month on average, your share`}
                  </HeroChip>
                }
                aside={<div className="w-[26rem] xl:w-[32rem]"><BillsHeroChart data={data} months={months} average={costYtd / activeMonths} className="h-32" /></div>}
                asideFrom="lg"
                fields={[
                  // Nothing in a year still to come is due yet, so it counts the
                  // months with bills set instead.
                  planning
                    ? { label: "Months set", value: `${monthsSet} of 12`, sub: "with bills entered" }
                    : {
                        label: "Outstanding",
                        value: gbp0(outstanding),
                        sub: outstanding > 0 ? "not yet paid" : "all settled",
                        warn: outstanding > 0,
                      },
                  { label: "In bills pots", value: gbp0(setAside), sub: openPots === 1 ? "1 open pot" : `${openPots} open pots` },
                  { label: "Rent to salary", value: `${rentToSalary.toFixed(0)}%`, sub: planning ? "at today's salary" : "this month" },
                ]}
              >
                {/* Phones get the same chart, under the figures rather than beside them. */}
                <div className="mt-6 border-t border-dashed border-white/25 pt-5 lg:hidden">
                  <BillsHeroChart data={data} months={months} average={costYtd / activeMonths} className="h-24" />
                </div>
              </Hero>

              <PhoneSectionTabs sections={SECTIONS} value={section.value} onChange={section.change} />

              <div className={section.show("pots")}>
                <RentPots data={data} upTo={currentMonth} />
              </div>

              <div className={section.show("months")}>
                {months.length > 0 ? (
                  <RentTable data={data} months={months} onOpenMatch={onOpenTransactions} />
                ) : (
                  <div className="rounded-3xl border-2 border-dashed border-gray-200 p-10 text-center text-sm text-gray-400 dark:border-gray-800">
                    No rent data for {year}.
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </QueryState>
  );
}
