import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A year written into the code is how tabs ended up stuck on one year: a
 * "2026" that was "this year" when written stops being it on 1 January. Years
 * a tab offers come from `selectableYears` (src/lib/years.ts); everything else
 * derives from the data or today's date.
 *
 * Fixed historical cutoffs are fine — they don't move with the calendar — but
 * each has to be listed here, with why, so a new one is a decision rather than
 * an accident.
 */
const ALLOWED: Record<string, string[]> = {
  // The first Payday pages, before any are saved; later ones are added in the app.
  "src/components/projections/PaydayPlan.tsx": ['"2026-11"', '"2026-12"', '"2027-01"'],
  // The earliest month with bank data.
  "src/lib/format.ts": ['"2025-05"'],
  "src/hooks/useAutoArchive.ts": ["new Date(2025"],
  // The month energy stopped being booked in arrears (BUSINESS_RULES.md).
  "lib/transactions.ts": ['"2026-12"'],
  // A fixed leap-free year, used only to read month names.
  "src/components/savings/MonthPicker.tsx": ["new Date(2000"],
};

const ROOTS = ["src", "lib", "worker"];
// A quoted literal that starts with a year, or a Date built from one.
const YEAR = /(["'`]20\d\d)[^"'`]*["'`]?|new Date\(20\d\d/g;

function* sourceFiles(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* sourceFiles(path);
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith(".d.ts")) yield path;
  }
}

/** Comments may mention years freely ("2026-07" → "2026-06" examples). */
const stripComments = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

describe("no hardcoded years", () => {
  it("only the listed historical cutoffs name a year", () => {
    const root = process.cwd();
    const found: string[] = [];
    for (const top of ROOTS) {
      for (const file of sourceFiles(join(root, top))) {
        const rel = relative(root, file);
        const allowed = ALLOWED[rel] ?? [];
        stripComments(readFileSync(file, "utf8"))
          .split("\n")
          .forEach((line, i) => {
            for (const m of line.matchAll(YEAR)) {
              const hit = m[0].startsWith("new Date") ? m[0] : m[0].slice(0, 9);
              if (!allowed.some((a) => hit.startsWith(a) || a.startsWith(hit))) found.push(`${rel}:${i + 1}  ${line.trim()}`);
            }
          });
      }
    }
    expect(
      found,
      "A year is written into the code. Offer years with selectableYears() and derive the rest " +
        "from data or today's date; if it's a fixed historical cutoff, add it to ALLOWED with why.",
    ).toEqual([]);
  });
});
