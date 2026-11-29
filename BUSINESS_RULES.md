# Business rules

These are the money rules the app has to follow, and the facts about how money
actually moves that they depend on. Any change to how a total is worked out
should be checked against them.

## Budget ↔ Total Balance parity

The Budget tab's numbers have to agree with each other. The rule is:

- **Budget** covers the spending categories only (`MAIN_CATEGORIES`). Rent and
  bills are not part of it.
- **Total Balance** is every account added up (Marcus, Monzo, Chase,
  Santander, Nationwide, AMEX) minus **Left to Pay**. Left to Pay is the rent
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

Known (green) causes:

| Cause | Amount | Why it's a gap |
|---|---|---|
| Diff in bills | allocated − paid, for bills of this month or last month paid this month | Left to Pay drops by the allocation; the account drops by what was paid |
| Bills paid ahead | −paid, for a later month's bill paid this month (rent on payday) | The cash has gone, but the bill isn't in Left to Pay yet |
| Bills for earlier months | −paid, for a bill from before last month | Only the cash moved |
| Next month's salary | + "BLOOM LP WAGES" credits dated the 15th or later | It's next month's money |
| Flex repayments | Flex spend counted this month − Monzo "Flex" debits | Flex counts as spend on its schedule, not when it's repaid |
| Brought into the month | last month's leftover + salary landed last month − this month's bills − this month's budget | Stays in the accounts until moved to savings or investments; the **Moved** tick clears it |

Pot settlements are not a cause. Pot money isn't in these accounts.

**Worth a look**: uncategorised rows, and Rent & Utilities rows the Rent tab
didn't link. These are listed under the panel but not counted, because a
transfer to savings and a forgotten purchase look the same. Transfers between
your own accounts (same amount, opposite sign, different account, within 3
days) cancel out and are hidden. The usual fix is to categorise a refund or
payback into the category it offsets.

Balances more than two days old are named in the panel, because a frozen feed
skews the check.

## Total costs

Total costs = Budget + the Rent tab's own monthly total (`rentMonthCost`).
That total includes rent and the pot set-asides, trued up for pot settlements.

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
- Nationwide is being replaced by **Lloyds**. That migration is a separate,
  later piece of work.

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

## Month-end leftover

Whatever budget is left at the end of a month doesn't stay in the accounts. It
goes to savings or investments, as planned in Projections. Until it has been
moved, it is an explained (green) part of any difference: "last month's
leftover, waiting to move".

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

- Account balances are saved once per day and kept for **180 days**.
- Category spend is **not** snapshotted, because it can always be recalculated
  from the stored transactions.

### The Accounts view (Projections → Accounts)

- **Do the balances cover it?** This shows accounts − bills still to pay −
  budget left, which is the same difference the Budget tab checks. The view
  only calls it "spare" when that difference is fully explained. If any of it
  is unexplained, it says so and points to the Budget tab.
- **What each account needs**: the unpaid direct debits due before the next
  payday. Before salary lands, that's this month's. After it lands, next
  month's are added too.
- **Where a debit's amount comes from**: a Rent-tab bill (this follows the Rent
  tab's amount and paid tick), a budget category (EE → Mobile), or a fixed
  amount (subscriptions).
- **When a debit counts as gone**: the Rent tab has it paid, or a debit this
  month contains its "shows in the bank as" text as a whole word ("EE" never
  matches "COFFEE"). A fixed debit with no text counts as gone once its day
  passes.
- The list is stored in `app_config.direct_debits` and starts from the table
  above until it's first saved.

## Where things live

- The planning features (whether the balances cover the month, and how much
  each account needs for its direct debits) live in **Projections → Accounts**,
  next to Projections → Plan. There are already enough tabs, so no new ones.
