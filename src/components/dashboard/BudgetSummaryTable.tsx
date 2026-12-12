import type { BudgetMap } from "../../types/budget";
import { downloadCsv } from "../../lib/csv";
import { MAIN_CATEGORIES } from "../../types/categories";
import { Card, ExportCsvButton, SectionHeading } from "../common";
import CurrencyInput from "../CurrencyInput";
import CategoryBreakdownTable from "./CategoryBreakdownTable";

interface Props {
  draft: BudgetMap;
  spentByCategory: Record<string, number>;
  onChange: (category: string, value: number) => void;
  onCommit: (category: string, value: number) => void;
  saving: boolean;
  month: string;
}

export default function BudgetSummaryTable({ draft, spentByCategory, onChange, onCommit, saving, month }: Props) {
  function exportCsv() {
    const header = ["Category", "Budget (£)", "Spent (£)", "Remaining (£)"];
    const rows = MAIN_CATEGORIES.map((cat) => {
      const budget = draft[cat] ?? 0;
      const spent = spentByCategory[cat] ?? 0;
      return [cat, String(budget), String(spent), String(budget - spent)];
    });
    downloadCsv(`budget-breakdown-${month}.csv`, [header, ...rows]);
  }

  return (
    // Title and Export above the card, like Balances and Capture above theirs,
    // so the section actions line up down the page.
    <section className="space-y-3">
      <SectionHeading
        title="Budget Breakdown"
        subtitle={
          saving ? (
            <span className="flex items-center gap-1">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-indigo-500" />
              Saving…
            </span>
          ) : undefined
        }
        action={<ExportCsvButton onClick={exportCsv} tone="budget" />}
      />
    <Card className="overflow-hidden !p-0">
      <CategoryBreakdownTable
        rows={MAIN_CATEGORIES.map((cat) => ({ category: cat, budget: draft[cat] ?? 0, spent: spentByCategory[cat] ?? 0 }))}
        totals={{
          budget: MAIN_CATEGORIES.reduce((s, c) => s + (draft[c] ?? 0), 0),
          spent: MAIN_CATEGORIES.reduce((s, c) => s + (spentByCategory[c] ?? 0), 0),
        }}
        renderBudget={(row) => (
          <CurrencyInput
            value={row.budget}
            onLiveChange={(n) => onChange(row.category, n)}
            onCommit={(n) => onCommit(row.category, n ?? 0)}
            // An inline figure after "of", with a dotted underline that says it
            // can be changed; tap or click to edit in place.
            className="w-14 rounded-md bg-transparent px-0.5 text-xs font-medium tabular-nums text-gray-500 underline decoration-gray-300 decoration-dotted underline-offset-2 hover:text-gray-800 focus:bg-white focus:text-gray-900 focus:no-underline focus:outline-none focus:ring-2 focus:ring-indigo-400 dark:text-gray-400 dark:decoration-gray-600 dark:hover:text-gray-100 dark:focus:bg-gray-900 dark:focus:text-white"
          />
        )}
      />
    </Card>
    </section>
  );
}
