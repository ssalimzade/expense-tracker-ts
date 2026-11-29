# Business rules

These are the money rules the app has to follow. Any change to how a total is
worked out should be checked against them.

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

**Marcus** (stored as `savings` in `balance_data`) is the interest-paying
account where money is set aside. It is an account like the others, not the
Savings tab's monthly ledger.

**Diff in bills** is shown for information only and is not added into Total
Balance, because Left to Pay already accounts for it
(`src/components/dashboard/BalanceSection.tsx`).
