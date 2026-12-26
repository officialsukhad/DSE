# S04 server handoff

| Item | Value |
| --- | --- |
| Stage and owner | S04 Commerce, server side, Sukhad Sahay. GitHub issue 37. |
| Contract | `docs/contracts/s04-commerce.md`, unchanged |
| Slice 1 | `feat/s04-1-orders`, with `staging` at `08134be`. **Reviewed alone.** |
| Slice 2 | `feat/s04-2-cart`, from slice 1 |
| Slice 3 | `feat/s04-3-payments`, from slice 2. **Reviewed alone.** |
| Slice 4 | `feat/s04-4-jobs`, from slice 3 |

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

`POST /checkout`, `GET /orders`, `GET /orders/{id}`, `POST /orders/{id}/pay`, `POST /orders/{id}/cancel` and `GET /my-courses` work as agreed. Refunds in an order stay empty until slice 5. **No real money can move.** Only the made-up payment service exists, and it refuses to run in production.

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

## Slice 4: receipts, notifications and emails

`GET /receipts/{id}`, `GET /notifications` and `POST /notifications/read` work as agreed. A paid order now lists its receipt.

- **A receipt and a notification are saved in the same transaction as the payment.** So there is one of each, or none. The database refuses a paid order without its receipt, and any change to a receipt.
- **Only the email needs a job.** `app.outbox` keeps it until it is sent. A try takes the row for two minutes, sends the email outside any transaction, then marks it as done.
- **A failed email** is tried again after 1, 5, 30 and 120 minutes. After the fifth failure it is set aside, with an error in the log. `app.managed_jobs` shows those to a Super admin, and `app.retry_job` tries one again, with a reason, proof and an audit record.
- **The queue** (record 0006) only wakes the server. Its messages hold nothing about anyone. `POST /api/v1/jobs` checks the signature, the address, the time and the body before anything else. **No Upstash account exists, so this has never met the real service.** Its rules come from their documentation and their own published code.
- **Without the queue**, the server sends right after the change, and tries a failed email again at the next order.
- **`dse_jobs`** is a new login that can call six functions and read no table.
- **Nothing asks the database on a timer.** When nothing waits, nobody is woken.

### Choices to review

| Choice | Why |
| --- | --- |
| Emails about orders stop at half of the day's limit, 140 of 280 | Registration keeps its three quarters, and signing in the whole. An email that must wait is not a failure. |
| An email carries a key, the same on every try | If the server stops between sending and saving, the provider drops the second one. **Brevo remembers a key for 30 minutes only**, and documents this for batches. The first retry comes after 1 or 2 minutes. |
| The email goes to the address that the account has now. The receipt keeps the one at the time of buying. | The first has to arrive. The second must never change. |
| Someone who paid twice gets no "under review" message | Their order is still paid. Slice 5 tells them when the money goes back. |
| `orderExpired` is written by the next job, and has no email | The agreement allows it to come later. A student who starts a new order first gets none, because they are already buying. |
| Receipt numbers are random, such as `R-7K2M9Q4T` | They do not tell anyone how much is sold. Ask the accountant whether numbers must follow each other. |
| `RECEIPT_ISSUER` holds the company's details, and production sells nothing without it | They are the client's to give. Other sites use made-up ones that say so. |

## Checks

These are for slice 4, which holds slices 1 to 3. Run on 26 December 2026 on Linux, with Node 24.24.0, pnpm 12.31.0 and Postgres 16. CI uses 17.

| Check | Result |
| --- | --- |
| `pnpm install --frozen-lockfile`, lint, typecheck, build, `check:bundle` | Passed |
| Unit tests | 1,508 passed. One failed in the first full run, because a test's list of settings lacked the new one. After the fix, that file was run again. |
| `db:rehearse` on a new database | All 15 migrations worked and were undone |
| Database tests, as the restricted logins | 615 passed, run in two parts on two separate Postgres servers. One failed in the first full run, because `POST /jobs` without a queue answered 503 instead of 403. After the fix, that file and the job's tests were run again. |
| Built site against a database | 11 passed |
| `build:cloudflare`, then `wrangler deploy --dry-run` | Passed. Nothing was sent to Cloudflare. |
| `pnpm audit` | No known vulnerabilities |

**Not run:** Windows, the secret scan, and anything on Neon, Cloudflare, Upstash, Brevo or a payment company.

### Halfway check with the pages, after slice 3

Slice 3 was merged with the pages at `84a9c4f` in a copy that was thrown away. There were no conflicts. Types and build passed, and 218 of 219 browser tests. A student also bought a course with a coupon on the joined site, against the real server and database, and could retry a failed payment and cancel.

**One mismatch, for the pages:** in `checkout-page.tsx`, a `CONFLICT` shows the general "This has changed since you opened it" for a moment, until the cart is read again. The test "asks again when the price has changed" then sometimes finds two alerts. Hiding the general message while the cart is read again would fix both.

## Data, migration, queue and environment impact

- Slice 1: one migration, `20261227100000_orders.sql`, all additions.
- Slice 2: one migration, `20261227110000_cart.sql`. It adds tables and replaces `app.course_enrolment` and `app.batch_enrolment`, so the server must be updated right after it.
- Slice 3: one migration, `20261227120000_payments.sql`, a new login `dse_payments` and a new setting `PAYMENTS_DATABASE_URL`.
- Slice 4: one migration, `20261227130000_jobs.sql`, a new login `dse_jobs`, and new settings `JOBS_DATABASE_URL`, `QSTASH_…` and `RECEIPT_ISSUER`.
- **Both computers, after slices 3 and 4:** add `PAYMENTS_DATABASE_URL` and `JOBS_DATABASE_URL` to `.env.local` from `.env.example`, then run `pnpm run db:bootstrap` and `pnpm run db:migrate`, in that order. The migrations fail without the new logins. Without the setting, the site works and the checkout is closed.
- A hosted database needs both logins before these migrations.
- To undo slice 1, revert the pull request. The empty tables can stay. To undo slice 2, a new migration must also bring the two old functions back.

## Next action

1. Eshan reviews slice 1 alone. Please look hardest at `check_order`, `check_payment_step` and `check_ledger_entry`.
2. After it merges, run `pnpm run db:migrate`.
3. Slice 2 is next for review. Please look hardest at `cart_of`, `place_order` and `places_taken`.
4. Slice 3 is reviewed alone. Please look hardest at `apply_payment_report`, `can_give` and `simulated.ts`.
5. Slice 4 is next. Please look hardest at `take_job`, `check_receipt_at_end` and `queue.ts`.
6. Slice 5 follows: refunds, and comparing our records with the company's.

## Proposed changes to shared files

- `CLAUDE.md`: "Only `src/server/payments/` uses `dse_payments`. Never call the payment company inside a database transaction." and the command `payment:simulate`.
- `CLAUDE.md`: "Only `src/server/jobs/` uses `dse_jobs`. Something that must be sent after a change gets a row in `app.outbox` in the same transaction, then `wakeJobs`."
- `docs/contracts/s04-commerce.md`: staff have no agreed way yet to see the emails that were set aside. The smallest addition, for `integration.manage`: `GET /failed-jobs`, a page of `{ id, kind, createdAt, setAsideAt, attempts, problem, orderId, orderNumber }`, and `POST /failed-jobs/{id}/retry` with `{ reason }`, which answers 204. The database side is ready and tested.
