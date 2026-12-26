# S04 server handoff

| Item | Value |
| --- | --- |
| Stage and owner | S04 Commerce, server side, Sukhad Sahay. GitHub issue 37. |
| Contract | `docs/contracts/s04-commerce.md`. Pull requests 52, 57, 60 and 63 added to it. |
| Slice 1 | `feat/s04-1-orders`, with `staging` at `08134be`. **Reviewed alone.** |
| Slice 2 | `feat/s04-2-cart`, from slice 1 |
| Slice 3 | `feat/s04-3-payments`, from slice 2. **Reviewed alone.** |
| Slice 4 | `feat/s04-4-jobs-review`, on `staging` at `0fff4ab` |
| Slice 5 | `feat/s04-5-refunds-final`, on `staging` at `3115021`. **Reviewed alone.** |
| Slice 6 | `feat/s04-6-tickets-review-2`, on `staging` at `fc79177` |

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

`POST /checkout`, `GET /orders`, `GET /orders/{id}`, `POST /orders/{id}/pay`, `POST /orders/{id}/cancel` and `GET /my-courses` work as agreed. **No real money can move.** Only the made-up payment service exists, and it refuses to run in production.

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

By hand, use `pnpm run payment:simulate "<address>" paid`. For a refund, use `pnpm run payment:simulate refund <refund id> <cents> succeeded`. The identifier is in the address of its page for staff. In a test, use `messageAboutRefund` and `messageAboutDispute`.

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
- **A failed email** is tried again after 1, 5, 30 and 120 minutes. After the fifth failure it is set aside, with an error in the log. Super admins see those at `GET /failed-emails`, without whom they are for, and `POST /failed-emails/{id}/retry` sends one again, with a note, proof and an audit record.
- **The queue** (record 0006) only wakes the server. Its messages hold nothing about anyone. `POST /api/v1/jobs` checks the signature, the address, the time and the body before anything else. **No Upstash account exists, so this has never met the real service.** Its rules come from their documentation and their own published code.
- **When the queue refuses a message**, the server does the work itself right away. If it refuses the wake-up for a later try, the saved time is forgotten and `/jobs` answers with an error, so the queue's own repeat asks again.
- **Without the queue**, the server sends right after the change, and tries a failed email again at the next order.
- **`dse_jobs`** is a new login that can call six functions and read no table.
- **Nothing asks the database on a timer.** When nothing waits, nobody is woken.

**Also here:** a new course starts with 365 days of access, as the client decided. Staff can change it for each course.

### Choices to review

| Choice | Why |
| --- | --- |
| Emails about orders stop at half of the day's limit, 140 of 280 | Registration keeps its three quarters, and signing in the whole. An email that must wait is not a failure. |
| An email carries a key, the same on every try | If the server stops between sending and saving, the provider drops the second one. **Brevo remembers a key for 30 minutes only**, and documents this for batches. The first retry comes after 1 or 2 minutes. |
| The email goes to the address that the account has now. The receipt keeps the one at the time of buying. | The first has to arrive. The second must never change. |
| Someone who paid twice gets no "under review" message | Their order is still paid. They are told when the money has gone back. |
| `orderExpired` is written by the next job, and has no email | The agreement allows it to come later. A student who starts a new order first gets none, because they are already buying. |
| Receipt numbers are random, such as `R-7K2M9Q4T` | They do not tell anyone how much is sold. Ask the accountant whether numbers must follow each other. |
| `RECEIPT_ISSUER` holds the company's details, and production sells nothing without it | They are the client's to give. Other sites use made-up ones that say so. |

## Slice 5: refunds, and comparing our records with the company's

`POST /orders/{id}/refunds` and its `withdraw`, `/managed-orders` with `resolve`, `/managed-payments` and `/managed-refunds` with its actions work as agreed. An order now shows its refunds and credit notes.

### How money goes back

1. A decision is saved first, with its history and audit record. Nothing has been sent yet.
2. Then, outside any transaction, our server asks the company. Each try has a name, the refund and a number. Asking again under the same name can never pay twice.
3. Only what the company says finishes it: a signed message, or its answer when we ask. The ledger entry, credit note, end of access, notification and outbox row are then saved together, or none of them.

- **No answer is not a failure.** The refund stays `processing`. It is asked about again when someone opens it, at most once a minute, and in the daily comparison.
- **Only a try that the company says has failed** is followed by another, and only when staff press `retry`.
- **The database refuses** a refund that is `refunded` without its ledger entry and credit note, amounts that do not add up, a step backwards, and more than what arrived.
- **What is left and the HK$1,000** are worked out under a lock, over everything promised on the order. The limit is one line in `rules.ts`.
- **Locks** follow the same order as the checkout, with the refunds last.
- **The comparison** runs once a day at most, and only after a sale or while a refund is on its way. It applies what we missed. What does not fit changes nothing: it is stored in `provider_events` once and logged as an error (`payment.missing`, `.unknown`, `.contradicts`). The made-up company has no list, so that part is tested with a stand-in only.

### The client's refund rule

The server follows "The client's refund rule" in the agreement and assumes no answer to its three open questions. Nothing is paid back by itself, whatever the date or the reason: staff approve every refund. `payment.paidAt` and `requestedAt` on the refund let them see how many days have passed.

### Choices to review

| Choice | Why |
| --- | --- |
| A dispute that we lost keeps the order flagged, and its refunds stopped | The payer has the money already. S13 decides what follows. |
| `giveAccess` is not offered while that payment is disputed | The agreement stops only refunds. Giving a course for money that is being taken back seemed wrong. |
| Finance is told about a dispute by the filter `disputed=true` and by an error in the log | The agreement has no notification for staff |
| Finance can approve some of the courses that were asked for and leave out others | The left-out ones can be asked for again |
| A refund that staff started and a second person refused is never shown to the student | They never heard of it |
| A refund that failed and later turns out to have been paid is accepted, unless its money was promised again | Otherwise our record would be wrong about real money. The other case is logged for a person. |
| After a failed refund, `retry` needs a new second yes only if there was none and the total is above the limit | The amount is the one that two people agreed to |
| Reading a list never asks the company. Opening one order or refund does. | A list would ask many times |
| A search reads every order, 60 a minute for each member of staff | Fast enough for many thousand orders. Later it needs an index. |
| A student can ask 20 times an hour | Asking and withdrawing in turn would fill the history |

### Tried with Eshan's pages

In a throwaway copy, joined with `staging` 18fa545 and slices 3 and 4: a student bought a course for HK$1,200 and asked for a refund, two members of Finance approved it, and the made-up service said it was paid back. The student then saw the refund and the credit note. This is W09 with the made-up service, on Linux, in English only.

**For Eshan:** a finished refund still says "Paid HK$1,200, and HK$1,200 can still be paid back". The server's `leftCents` follows the agreement: it is what is left *without this refund*. The page could show that sentence only while a decision is still open.

## Slice 6: tickets, the coupon page and the waitlist

`/tickets`, `/managed-tickets` and `/coupons` work as agreed, and so do the notifications and emails `ticketReply`, `parentCall` and `enrolmentOpen`.

| Table | Holds |
| --- | --- |
| `tickets`, `ticket_messages` | A ticket, and what was written in it. A private note is a message that no view for students can show. |
| `waitlist_openings` | When a course opened, so that each person is told once for each opening |

### What the database refuses, whoever asks

- **A private note to a student.** Their view leaves notes out, and their list does not move when one is written.
- **An order, access or a parent contact** to anyone who has not taken that ticket. It ends when they give it back, when it is closed, and when they lose the permission.
- **Anything on one's own ticket**, for staff who also buy courses.
- **A look at a parent contact without its audit record.** They are saved together. The phone number is shown only 7 days after it was saved, as agreed.

### The waitlist

The job that sends emails also looks for courses that opened. It writes to whoever has waited longest first, after every other email, and uses at most a quarter of the day's emails. The rest follow on the next days. Nobody is told who has left the list, who has the course, or whose course closed again before the email went.

### Choices to review

| Choice | Why |
| --- | --- |
| Staff do not see the private notes on their own ticket | They are the student there |
| A Super admin can give back a ticket that someone else took, and do nothing else to it | To answer it, they take it first, so that the history says who did |
| Someone in Finance who also buys courses no longer sees colleagues' notes on their own refund | Eshan's review of slice 5 found this. They see what was decided, and by whom. |
| Every look at a parent contact is recorded, also a repeated one | The agreement asks for each view |
| A call cannot be saved before the 7 days are over | Nobody can have seen the number yet |
| A place that is free only because a hold ended is told at the next job, not at once | There is no timer. The next order, ticket or publication starts a job. |
| Changing the code of a coupon that was used is `CONFLICT` | The page shows the field as fixed, so this happens only when it was used in between |
| A coupon that is both paused and past its end shows `ended` | Starting it again would change nothing |
| A student can open 10 tickets and write 60 messages an hour | Enough for a person, and it keeps the list usable |

## Checks

These are for slice 6 on `staging` at `fc79177`, with the pages. Run on 26 December 2026 on Linux, with Node 24.24.0, pnpm 12.31.0 and Postgres 16. CI uses 17.

| Check | Result |
| --- | --- |
| `pnpm install --frozen-lockfile`, lint, typecheck, build, `check:bundle` | Passed |
| Unit tests | 2,019 passed |
| `db:rehearse` on a new database | All 18 migrations worked and were undone |
| Database tests, as the restricted logins | 729 passed, run in two parts on two separate Postgres servers |
| Built site against a database | 11 passed |
| Browser tests | 245 passed, with the two that buy a course on the real server. Three throwaway tests on the real server passed too, in English: W09 (refunds), a ticket with a private note and a parent call, and a coupon that Marketing makes and a student uses. |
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
- Slice 5: one migration, `20261227140000_refunds.sql`. No new login or setting.
- Slice 6: one migration, `20261227150000_tickets.sql`. No new login or setting. The email provider needs templates for `ticketReply`, `parentCall` and `enrolmentOpen`.
- **Both computers, after slices 3 and 4:** add `PAYMENTS_DATABASE_URL` and `JOBS_DATABASE_URL` to `.env.local` from `.env.example`, then run `pnpm run db:bootstrap` and `pnpm run db:migrate`, in that order. The migrations fail without the new logins. Without the setting, the site works and the checkout is closed.
- A hosted database needs both logins before these migrations.
- To undo slice 1, revert the pull request. The empty tables can stay. To undo slice 2, a new migration must also bring the two old functions back.

## Next action

1. Eshan reviews slice 1 alone. Please look hardest at `check_order`, `check_payment_step` and `check_ledger_entry`.
2. After it merges, run `pnpm run db:migrate`.
3. Slice 2 is next for review. Please look hardest at `cart_of`, `place_order` and `places_taken`.
4. Slice 3 is reviewed alone. Please look hardest at `apply_payment_report`, `can_give` and `simulated.ts`.
5. Slice 4 is next. Please look hardest at `take_job`, `check_receipt_at_end` and `queue.ts`.
6. Slice 5 is reviewed alone. Please look hardest at `act_on_refund`, `apply_refund_report`, `finish_refund` and `payments/refunds.ts`.
7. Slice 6 is last. Please look hardest at `has_taken`, `see_parent_contact`, `tell_waitlist` and the view `my_ticket_messages`.
8. Then the pages run W01 and W09 against this server.

## Proposed changes to shared files

- `CLAUDE.md`: "Only `src/server/payments/` uses `dse_payments`. Never call the payment company inside a database transaction." and the command `payment:simulate`.
- `CLAUDE.md`: "Only `src/server/jobs/` uses `dse_jobs`. Something that must be sent after a change gets a row in `app.outbox` in the same transaction, then `wakeJobs`."
