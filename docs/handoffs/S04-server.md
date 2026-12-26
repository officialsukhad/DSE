# S04 server handoff

| Item | Value |
| --- | --- |
| Stage and owner | S04 Commerce, server side, Sukhad Sahay. GitHub issue 37. |
| Contract | `docs/contracts/s04-commerce.md`, unchanged |
| Slice 1 | Merged as pull request 49 |
| Slice 2 | Merged as pull request 50 |
| Slice 3 | `feat/s04-3-payments-review`, from `staging` at `ea08236`. **Reviewed alone.** |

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

## Slice 2: cart, prices, coupons and places

`GET /cart`, `PUT` and `DELETE /cart/items/{courseId}`, `PUT` and `DELETE /cart/coupon`, and `GET /courses/{slug}/enrolment` work as agreed. Courses and batches can now be `open` and `full`. Nothing can be bought before slice 3.

- **The database works out every price**, in `app.cart_of`. The page and the order use that one function, so they cannot differ.
- **`app.place_order`** turns the cart into an unpaid order. It takes its locks first, always in the same order: the student, the batches by identifier, the coupon, the order. Then it reads the cart again. If anything the student agreed to has changed, it makes nothing. Slice 3 calls it from `POST /checkout`.
- **Places and coupon uses are counted from the orders themselves.** There is no second count that could drift, and an ended hold is free at the next read.
- **Selling rules** are in `src/server/commerce/rules.ts`. In production `isSelling()` is false until a payment company is connected.

### Choices to review

| Choice | Why |
| --- | --- |
| A batch that is past its closing time stays `closed` while the checkout is not open, instead of `notOpenYet` | Both rows of the agreement's table fit. S03 already showed it this way, and its tests check it. |
| A smaller size planned for later counts now | Otherwise the batch would be oversold when it arrives |
| Cents left over from an amount go one each to the first courses. What one course has no room for goes to the others. | The agreement says "to the first ones". The student then gets the whole amount wherever HK$1 for each course allows it. |
| A coupon on an empty cart has no problem | There is nothing yet to compare it with |
| Courses that are hidden still count towards the 20 and the 50 | They come back when the course does |
| A coupon try counts whether or not the code works: 20 an hour for each student | A right guess is the one to slow down |
| `/enrolment` is limited to 600 a minute for each network | A whole class can share one connection |
| A new checkout marks the earlier order's open payment as cancelled | Slice 3 also tells the payment company. Late money is still accepted. |

## Slice 3: checkout, payment messages and giving access

`POST /checkout`, `GET /orders`, `GET /orders/{id}`, `POST /orders/{id}/pay`, `POST /orders/{id}/cancel` and `GET /my-courses` work as agreed. Receipts and refunds in an order stay empty until slices 4 and 5. **No real money can move.** Only the made-up payment service exists, and it refuses to run in production.

### How a course is given

1. `POST /checkout` compares the quote, makes the order and saves the try at paying. Only then, outside any transaction, it asks the company for a page.
2. The company tells `POST /api/v1/payment-messages`. The signature and its time are checked over the exact bytes before anything is read.
3. `app.apply_payment_report` locks, compares the payment, amount and currency with ours, and saves the payment, ledger entry, access, outbox row and message together.

`GET /orders/{id}` also asks the company about an unfinished payment, at most every 10 seconds, so a lost message delays nobody. The answer goes through the same function. Nothing the browser sends is ever used.

- **`src/server/payments/company.ts`** is the one interface. A real company is one more file beside `simulated.ts`.
- **`dse_payments`** is a new database login that can call two functions and read nothing. The web app's own login cannot mark anything as paid.

### For Eshan's browser tests

`tests/support/simulated-payments.ts` plays the company. Catch the address of the payment page, then:

```ts
await sendPaymentMessage(origin, process.env.AUTH_SECRET!, messageAbout(address, "paid"));
await page.goto(readPaymentPage(address).returnUrl);
```

By hand, use `pnpm run payment:simulate "<address>" paid`. Refund results come with slice 5.

### Choices to review

| Choice | Why |
| --- | --- |
| Any payment is checked against what the student owns, also one that is on time | Otherwise two orders for the same course could both be kept |
| A late payment for a cancelled order gives the course, if it still fits | The agreement says so. The student paid, and gets what they paid for. |
| The server never uses the reason `orderEnded` | Under the agreed rules a late payment is either given, `placeGone` or `alreadyOwned` |
| A message about a payment that we do not know is stored and answered with 200 | The company would send it for days otherwise. The log has an error without any detail. |
| A signed message that cannot be read answers 500 | It is a fault on our side or a change on theirs, so it should be noticed and sent again |
| `processing` keeps the places until 24 hours after the order, not after each message | "24 hours at most" then holds, whatever is sent |
| The simulated company's key comes from `AUTH_SECRET` | No new secret for something that is not real |
| `/checkout` and `/pay` together are limited to 30 an hour for each student | Each asks the company for a page |

## Checks

These are for slice 3 on the newest `staging`, with Eshan's pages. Run on 26 December 2026 on Linux, with Node 24.24.0, pnpm 12.31.0 and Postgres 16. CI uses 17.

| Check | Result |
| --- | --- |
| `pnpm install --frozen-lockfile`, lint, typecheck, build, `check:bundle` | Passed |
| Unit tests | 1,966 passed |
| `db:rehearse` on a new database | All 14 migrations worked and were undone |
| Database tests, as the restricted logins | 599 passed, run in two parts on two separate Postgres servers. 40 are for slice 1, 33 for slice 2 and 30 for slice 3. |
| Built site against a database | 11 passed |
| Browser tests | 226 passed. Two more, in a copy that was thrown away, bought a course with a coupon on the pages and this server, and tried a changed price, a failed payment and cancelling. |
| `build:cloudflare`, then `wrangler deploy --dry-run` | Passed. Nothing was sent to Cloudflare. |
| `pnpm audit` | No known vulnerabilities |

**Not run:** Windows, the secret scan, and anything on Neon, Cloudflare or a payment company.

## Data, migration, queue and environment impact

- Slice 1: one migration, `20261227100000_orders.sql`, all additions.
- Slice 2: one migration, `20261227110000_cart.sql`. It adds tables and replaces `app.course_enrolment` and `app.batch_enrolment`, so the server must be updated right after it.
- Slice 3: one migration, `20261227120000_payments.sql`, a new login `dse_payments` and a new setting `PAYMENTS_DATABASE_URL`.
- **Both computers, after slice 3:** add `PAYMENTS_DATABASE_URL` to `.env.local` from `.env.example`, then run `pnpm run db:bootstrap` and `pnpm run db:migrate`, in that order. The migration fails without the new login. Without the setting, the site works and the checkout is closed.
- A hosted database needs the same login before this migration.
- To undo slice 1, revert the pull request. The empty tables can stay. To undo slice 2, a new migration must also bring the two old functions back.

## Next action

1. Eshan reviews slice 3 alone. Please look hardest at `apply_payment_report`, `can_give` and `simulated.ts`.
2. After it merges, both computers follow the steps above.
3. Slice 4 follows: the queue, receipts, notifications and emails. It is built, on `feat/s04-4-jobs`.

## Proposed changes to shared files

- `CLAUDE.md`: "Only `src/server/payments/` uses `dse_payments`. Never call the payment company inside a database transaction." and the command `payment:simulate`.
