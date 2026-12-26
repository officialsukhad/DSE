# S04 server handoff

| Item | Value |
| --- | --- |
| Stage and owner | S04 Commerce, server side, Sukhad Sahay. GitHub issue 37. |
| Contract | `docs/contracts/s04-commerce.md`, unchanged |
| Slice 1 | `feat/s04-1-orders`, with `staging` at `08134be`. **Reviewed alone.** |

## Slice 1: orders, payments, the money record and access

One migration and its tests. No request uses it yet, so nobody sees a difference and nothing can be bought.

| Table | Holds |
| --- | --- |
| `orders`, `order_lines`, `order_courses` | What was bought, as it was then. `order_courses` has the course of a line, or each course of a bundle, with its batch. |
| `payments` | Each try at paying, what really arrived, and whether it waits for a decision |
| `provider_events` | Each message from the payment company, once, without the message itself |
| `ledger_entries` | Money that really moved |
| `course_access` | One record for each reason that a student has a course |

### What the database refuses, whoever asks

- **Changing or removing** a ledger entry, an order's lines, a stored message or the terms of an order. This holds for the owner of the tables too.
- **A paid order without its payment, ledger entry and access**, or any of these without a paid order. It is checked at the end of each transaction.
- **Paying back more than arrived**, also with several refunds at once.
- **A payment of another amount or currency** buying an order, and a second payment buying it again.
- **A step backwards.** A payment only moves forward, and any of them can still become `paid`. A paid order stays paid.
- **Two unpaid orders for one student**, and two open tries for one order.
- **A free line**, and lines that do not add up to the order.

The web app's login reads views only. A student sees their own orders, payments and access. Finance and Super admins see all of them. The functions that record money or give access are granted to no login.

### Choices to review

| Choice | Why |
| --- | --- |
| The rules are triggers on the tables, not only checks inside functions | A mistake in a later function then fails, instead of losing money or giving a course away |
| `expired` is worked out at each read, and written only when a newer checkout needs it | No timer. A student has one unpaid order, and the database can enforce that. |
| An account with an order cannot be deleted | Money records must stay. S13 decides how an account is closed. |
| A payment keeps what was asked for and what arrived apart | A wrong amount or currency can be recorded truthfully and paid back in full |
| `my_…` and `managed_…` views, as in S03 | Someone in Finance who is also a student sees only their own orders on their student pages |
| `app.has_course_access(course)` | The one question that S05 and later ask |

## Checks

Run on 26 December 2026 on Linux, with Node 24.24.0, pnpm 12.31.0 and Postgres 16. CI uses 17.

| Check | Result |
| --- | --- |
| `pnpm install --frozen-lockfile`, lint, typecheck, build, `check:bundle` | Passed |
| Unit tests | 1,491 passed |
| `db:rehearse` on a new database | All 12 migrations worked and were undone |
| Database tests, as the restricted logins | 526 passed, run in two parts on two separate Postgres servers. 40 are new. |
| Built site against a database | 10 passed |
| `build:cloudflare`, then `wrangler deploy --dry-run` | Passed. Nothing was sent to Cloudflare. |
| `pnpm audit` | No known vulnerabilities |

**Not run:** Windows, the browser tests, the secret scan, and anything on Neon, Cloudflare or a payment company.

## Data, migration, queue and environment impact

- One migration, `20261227100000_orders.sql`, all additions. No settings, packages or logins change.
- To undo it, revert the pull request. The empty tables can stay.

## Next action

1. Eshan reviews slice 1 alone. Please look hardest at `check_order`, `check_payment_step` and `check_ledger_entry`.
2. After it merges, run `pnpm run db:migrate`.
3. Slice 2 follows: the cart, prices, coupons and places, and the first requests.
