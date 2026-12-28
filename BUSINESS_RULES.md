# Business rules

These are the money rules the app has to follow, and the facts about how money
actually moves that they depend on. Any change to how a total is worked out
should be checked against them.

## Budget ↔ Total Balance parity

The Budget tab's numbers have to agree with each other. The rule is:

- **Budget** covers the spending categories only (`MAIN_CATEGORIES`). Rent and
  bills are not part of it.
- **Total Balance** is every account added up (Marcus, Monzo, Chase,
  Santander, Lloyds, AMEX) minus **Left to Pay**. Left to Pay is the rent
  and bills still unpaid for this month and last month, counting only your
  share.
- **Remaining** (budget minus spent) must **equal Total Balance**. Spending in a
  category has already left the accounts, so Total Balance can only match
  what's left to spend, not the starting budget.
- **Total costs** is the month's full outgoings: Budget plus every bill in the
  Rent tab, rent included, counting only your share.

### Explained and unexplained differences

If Remaining and Total Balance differ, the app must show it, never hide it.

- **Green**: the whole difference has a known cause. For example, Diff in bills:
  a bill allocated £55 but paid £48.49 leaves £6.51 more in the accounts than
  Remaining expects. The warning names each cause and its amount.
- **Orange**: some of the difference has no known cause. It is still orange
  when explained and unexplained parts are both present, and it lists both.

**Diff in bills** is never added into Total Balance itself, because Left to Pay
already accounts for it (`src/components/dashboard/BalanceSection.tsx`). It is
one of the known causes of a difference.

### How the check works

The code is in `src/lib/parity.ts` and the panel sits under the balance cards.

- **Difference** = Total Balance − Remaining. A positive difference means there
  is more cash than the budget expects.
- Anything under **£1** counts as rounding.
- The check runs for the **current month only**. Past months keep stored
  balances, so checking them would be meaningless.

The panel leads with one sentence ("Your accounts hold £38 more than your
budget says"), then **To sort**, then **Already explained**. Every explained
figure must be checkable somewhere else: a balance on a day, a payment in the
bank app, a line in the Repayments or Rent tab. No formula the user can't verify.

Already explained (each group expands to its rows):

| Group | Amount | Why it's a gap |
|---|---|---|
| Spare when the month began | accounts at the end of last month (daily history, Marcus as last month saved it) − rent & bills still owed then − this month's budget | Money beyond the month's plan; it's yours to move out. Estimated from last month (leftover + salary landed − bills − budget) only until the history reaches back |
| Next month's pay, already in | + "BLOOM LP WAGES" credits dated the 15th or later, − later months' bills paid this month (rent on payday) | Both belong to next month |
| Flex | − every Monzo payment to Flex this month (listed), + what the budget counts (the synthetic rows) | The note compares against the Repayments-tab schedule, so paying ahead and Flex outside the budget categories (Savings) are named |
| Bills that came in different | allocated − paid, for bills of this month or last month paid this month | Left to Pay drops by the allocation; the account by what was paid |
| Bills from earlier months | −paid | Only the cash moved |
| Extra money in / Moved to savings, investments or pots | the rows sorted that way | Sorted by you, see below |

Pot settlements are not a cause. Pot money isn't in these accounts (Monzo's
balance excludes pots).

**To sort**: uncategorised rows and Rent & Utilities rows the Rent tab didn't
link. Each has three one-tap answers:

- **Refund / Spending** → pick a category. The row is categorised (this row
  only, no merchant rule), so it moves into the budget and the gap closes.
- **Extra money** (money in) or **Saved / pot** (money out) → explained.
- **My own account** → a move to or from a counted account (Marcus). It
  cancels out, so it is left out of every sum. It can be undone from the list.

Labels are stored by `flag_id` in `app_config.parity_settings.labels`.

Moves between your own accounts, and in and out of Monzo pots, show up twice
(same amount, opposite sign, within 3 days, closest in time pairs first). They
cancel out and are hidden; only the count is shown.

Whatever is unexplained but not covered by any row to sort is called out as
"not tied to any transaction". That almost always means a balance is wrong, so
the panel names the suspects: a live feed more than two days old, or a card
typed in by hand that no longer matches the bank ("Monzo typed in as £99, bank
says £2,090").

## Total costs

Total costs = Budget + the Rent tab's own monthly total (`rentMonthCost`).
That total is the Rent table's month Total (rent, bills and pot set-asides),
bar one correction.
A pot's surplus going back to savings doesn't lower it (that's savings, not
cheaper bills); the only correction is for a pot attached to a bill (Water),
whose set-asides and payout would otherwise count the bill twice.

## Accounts

- **Marcus** (stored as `savings` in `balance_data`) is an interest-paying
  account. It holds only money that can be spent, parked there to earn interest
  instead of sitting in a current account. It is an account like the others,
  not the Savings tab's monthly ledger.
- Marcus is entered by hand and stays that way. It is not in the live balance
  feed.
- Bill-pot money does not sit in Marcus.
- The other accounts come from the live feed (`account_balances`), refreshed by
  the ingestion job in the Financial Analysis repo.
- **Lloyds** replaced Nationwide (closed, November 2026). Nationwide's balance
  history is read as Lloyds', so the account keeps one timeline; its old
  transactions still show as Nationwide.

## Salary and rent timing

- Salary is paid into **Monzo** as **"BLOOM LP WAGES"** (about £4,128 net),
  landing between the 27th and the 30th, i.e. **before** the end of the
  month. For example, November's pay arrived on 29 Nov. The days between
  payday and the 1st are when balances jump, because the accounts already hold
  next month's money.
- Rent is paid **immediately** after salary lands, on the same day, for the
  coming month. Normally it never appears in Left to Pay.
- Rent is **£1,900, paid in full by you. Nobody contributes towards it.** The
  £200 contribution stored on January 2026 is a past exception, not the
  arrangement.

## Which month a bill counts in

A bill payment links to the Rent-tab row for the month it's paid. Water, wifi
and council tax have always worked this way. Rent is the exception: it's paid
on payday for the coming month.

**Energy changed in December 2026.** Octopus bills a month's usage around the
12th of the next month. Until November 2026 that payment was booked to the month
before; the 12 Nov payment, for example, sits on the October row. From
December 2026 an energy payment counts in the month it's paid: mid-December's
goes against December's £55. November is the changeover month, so its row is
ticked paid at £0. Earlier payments keep the rows they were linked to
(`ENERGY_SAME_MONTH_FROM` in `lib/transactions.ts`).

## Month-end leftover

Whatever budget is left at the end of a month doesn't stay in the accounts. It
goes to savings or investments, as planned in Projections. Until it has been
moved, it shows as "Spare when the month began". Moving it out is sorted as
**Saved** on the Budget tab, which offsets it.

## Direct debits

Which account each direct debit is paid from. Bills move between accounts from
time to time, so this must be editable in the app, never hard-coded.

| Direct debit | Account |
|---|---|
| Council Tax | Lloyds |
| EE (mobile) | Lloyds |
| Thames Water | Lloyds |
| Wifi | Santander |
| Energy | Santander |

Some direct debits, such as subscriptions, aren't Rent-tab bills. They must be
addable, editable and deletable by hand.

Rent and the bill pots (Water (Savings), Hot Water) are **not** direct debits.
Rent is a manual payment on payday, and the pots are money you move yourself.

## Daily history

- Account balances are saved once per day and kept for **180 days**. The
  Budget tab reads the last day of the previous month as the month's opening
  balance (`GET /account-balances/history/:day`).
- Category spend is **not** snapshotted, because it can always be recalculated
  from the stored transactions.

## Payday (Projections → Payday)

What you do with each salary, in order:

1. Salary lands in Monzo (BLOOM LP WAGES).
2. Pay rent (£1,900, ticks itself once the Rent tab links it).
3. Fill the bill pots (Hot Water); tick them in the Rent tab.
4. Spread the rest across the accounts for the 1st (see "The 1st" below): the
   bill accounts hold at least their direct debits, Monzo the month's spending.
5. Pay off AMEX from Monzo, at month end or the start of the month. Most
   spending goes on AMEX, but that stops in December 2026.
6. Home contribution, savings and investments, as planned in the Savings tab.
7. Keep the rest of this month's budget and next month's budget.
8. Whatever is left is **spare**: excess goes to savings or investments. Some
   is parked in Marcus and other accounts.

**Month pages.** Payday has a page per month (November first; "+" adds the
next one, and the last future page can be removed). A month's page is its end:
the next month's salary is in, so the page plans the next month. Until the
10th (inclusive), last month's page is the one opened by default.

**Planning month.** The month that page plans (the month after it) is the
month being planned. Projections → Plan highlights it ("Planning"; "Now" when
it is the current month, as up to the 10th) and opens on its year, so on 27
December it opens on next year with January highlighted. The current month
keeps a quieter "Now" tag. Months after the planning month fade as estimates.

**Balances** on a page are the Budget tab's cards for that month: the bank's
figure unless typed over, and a typed-over card says so. Clearing one goes
back to the bank's figure. On the current month's page (and a month that's
over) they are the very same saved balances as the Budget tab, so an edit on
either shows on both. A month that's over takes the bank's end-of-month figure
from the daily balance history. A month still to come starts from today's bank
balances; edits there are kept for that page only.

**Next month's repayments**: the Flex splits dated in the planned month, exactly
as the Repayments tab lists them. Early paydowns already shrink that schedule,
so nothing paid this month is credited against it again.

**One table per page**: each account on one row, with its balance on the
month's last day (how the month actually ended — the Budget tab's figures)
beside the balance you want in it on the 1st of the next month, and both
totals underneath.

**The 1st**: every account starts at £0; you type in what you want in each.
Under an account that must hold money, its **minimum** and why:
- **Bill accounts** (Santander, Lloyds, Chase): their direct debits due before
  the next payday (the rest of this month's and all of next month's). Direct
  debits haven't gone by the 1st, so the money must still be there.
- **Monzo**: only its own direct debits, if any. Its spending money is
  checked against the total instead (below).

**Payday checklist** (right of the table). Rent, pots and bills with no direct
debit share their tick with the Rent tab (salary's month): tick either place
and both show it; one matched to a bank payment ticks itself. Steps: salary, rent, pots, home
contribution, savings, investments (each shown when the Savings tab plans
it), and **Flex from Monzo** — everything Flex takes on the 1st (the
Repayments tab's Upcoming Repayments figure for that date, uncategorised
purchases included), ticked once it's paid. Underneath: **should be in your
accounts on the 1st** = next month's budget − **Flex in the budget** (the
budget-category part only) + bills paid by direct debit (not in the budget, and
still to leave) + **not ticked yet** (every payday step still unticked: its
money hasn't left, so the accounts still hold it; ticking it takes it off,
even on a captured page). The 1st's total should equal it; a warning says by how much
it's over or under. With no budget set for that month yet, the check isn't
shown, only a note to plan it. A page for a month still to come counts only
the planned month's direct debits: the page month's will have gone by its end.

Stored in `app_config.parity_settings`: ticks per salary month in `payday`;
the page list in `paydayMonths`; and per salary month in `paydayEdits`, the
balances typed in for the 1st (`targets`, £0 when absent), a note per account (`notes`), and the sum a balance for the 1st was typed as (`formulas`, e.g. `600-15.5+99`; shown on hover) and typed-over balances for a page
still to come (`balances`).

### Capturing a month's balances

The Budget tab's **Capture balances** button saves every card as it stands
(bank figures, typed-in ones and Marcus) with the time (`captured_at` in that
month's `balance_data`). From then on the month shows those figures, never the
live feed — so it still reads as it ended once the next month starts.
**Recapture** takes the live figures again; **Unfreeze** goes back to
following the bank. The Payday page's last-day column shows captured figures too.
The Payday page has its **own** Capture balances, separate from the Budget
tab's: it saves the page's balances as shown and its "On the 1st" check
(`paydayEdits[month].capture` = time, balances, check) and shows those from then
on, marked "✓ Captured". It never writes the Budget tab's row, and the Budget
tab's capture never freezes the page's check. Recapture takes the live figures
again; Unfreeze goes back to them. A balance typed on a captured page changes
only the page's frozen copy.

The Budget tab's check is just the verdict: Remaining against Total Balance —
"Accounts match the budget", or by how much they hold more or less.

### Direct debits in the app

- **Where a debit's amount comes from**: a Rent-tab bill (this follows the Rent
  tab's amount and paid tick), a budget category (EE → Mobile), or a fixed
  amount (subscriptions).
- **When a debit counts as gone**: the Rent tab has it paid, or a debit this
  month contains its "shows in the bank as" text as a whole word ("EE" never
  matches "COFFEE"). A fixed debit with no text counts as gone once its day
  passes.
- Edited under Payday → Direct debits: one line each, tap to change or delete.
- The list is stored in `app_config.direct_debits` and starts from the table
  above until it's first saved.

## Repayments pushed to Monzo

Each month's Flex repayments in the budget categories (not Savings) are pushed
on the 1st as one synthetic Monzo row per category, dated the 1st, so they
count as that month's spend.

- **Once pushed, a month's figures are kept.** The budget was planned against
  them. A re-sync recomputes from the schedule as it stands now, and paying
  Flex down early shrinks that schedule, so a re-sync mid-month can drop spend
  that was really there.
- **A month can be changed until its 10th, then it's locked**: no re-sync and
  no remove, enforced by the server as well as the app. From the 11th it's the
  live payday month (the same day rule as Payday), so on 28 Dec November and
  December are locked and January is still open. Correcting a locked month
  takes SQL on the database.
- **Replacing** an open month goes through a confirm that lists each
  category's pushed amount against the new one and the change in the total.
  The app sends the figures it showed; the server refuses if the repayments
  changed since, or if the request didn't confirm at all.
- **Removing** is offered only for a future month (the current one would be
  pushed again by the next auto-sync) and needs the same confirm.
- A month never pushed syncs freely, and the auto-push on the 1st still runs.

## Where things live

- The payday accounts table, checklist, next month's repayments and the direct debits live in
  **Projections → Payday**, next to Projections → Plan. There are already
  enough tabs, so no new ones.
