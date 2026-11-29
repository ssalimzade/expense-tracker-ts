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

## Where things live

- The planning features (whether the balances cover the month, and how much
  each account needs for its direct debits) go in an existing tab (Projections
  or Planner) as a sub-tab. There are already enough tabs, so no new ones.
