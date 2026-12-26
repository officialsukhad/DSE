# S04 contract: buying a course

Status: proposed by Eshan Jain on 26 December 2026. Agreed when Sukhad Sahay approves the pull request that adds it.

It covers P07a, P07c, P08, P09a, P09b, P26a, the basic part of P30b, and W01 and W09. The formats are in `src/contracts/commerce.ts`, `commerce-staff.ts` and `tickets.ts`. The made-up examples both sides test with are in `tests/support/commerce-examples.ts`. Table and function design is Sukhad's. The way of working is in [record 0014](../architecture/decisions/0014-stage-batches.md).

It follows GitHub issue 37, and accepts the suggestions in its section 7.

**No real money moves in S04.** Gifts, group places and school licences (P07b) come last, in their own small agreement.

## Slices

| Eshan, pages | Sukhad, server |
| --- | --- |
| W1 Cart, save for later, coupon box | S1 Orders, payments, ledger and access. **Reviewed alone.** |
| W2 Checkout, waiting for payment, failed and ended payments | S2 Cart, prices, coupons and places |
| W3 Orders, receipts, My Courses, notifications | S3 Payment company, payment messages, giving access. **Reviewed alone.** |
| W4 Refund request, and Finance's orders, payments and refunds | S4 Queue, receipts, emails and notifications |
| W5 Tickets for students and staff, with the parent contact | S5 Refunds, and comparing records with the payment company. **Reviewed alone.** |
| W6 Coupon page | S6 Tickets, coupon requests, waitlist emails |
| W7 Joining the pages to the real server, and whole-stage tests | Fixes for faults that W7 finds |

The server opens one pull request for each slice, and the pages open one at the end.

## Rules for everything

- **Access starts only after the payment company confirms the payment to our server**, by a signed message or when our server asks it. Coming back from the payment page proves nothing.
- **No request carries a price.** The server works out every amount, in whole cents, in HKD.
- **The same thing twice changes nothing twice.** That covers payment messages, refunds, receipts, access, notifications and emails.
- **The payment, ledger entry, access, receipt and outbox row are saved together**, or not at all.
- **Card details never reach us.** The payment company's own page collects them.
- **An order keeps what was bought**: the course version, both titles, prices, discount, access days, batch, student's name and email, and the version of the refund terms. A later change to the course changes no order.
- **Someone else's record** answers `NOT_FOUND`.
- **Every `POST` needs an `Idempotency-Key`**. A repeated key is recognised first, before anything else is compared, and answers with the same record. A saved `PROVIDER_UNAVAILABLE` is not repeated: the same key asks the payment company again for the same order.
- **Staff changes send the `version` last read.** An older one is a `CONFLICT`.
- **`actions` and the `can…` fields** only decide which buttons show. The server checks again.
- **Sensitive staff changes** need `requireProof` and are recorded with `recordChange` in the same transaction: every refund action, `resolve`, and every coupon change.

## Defaults the client has not confirmed

Each is one setting, so that a change is one line. A row that says "From the client" is confirmed. No real sale happens before the client answers (decisions 8 and 12).

| Subject | Default |
| --- | --- |
| Access starts | At payment. For a course with a batch, when the batch starts. It lasts the course's `accessDays` from then. **From the client:** 12 months, so a new course starts with 365, and staff can change it for each course. An order keeps the length it was sold with. |
| After a refund | A course that is paid back in full ends its access from this order. A part refund keeps it. |
| Second approval | Needed when the refunds of one order together are above HK$1,000, and always for a refund that staff start |
| When a student can ask for a refund | Until the access ends. **From the client:** within 7 days they get the whole price back, and later staff decide. Two points are still open. See "The client's refund rule". |
| A place is held for | 30 minutes. The payment page closes at least 5 minutes earlier. |
| Buying a course again | Not while they have access to it. After it ends, yes. |
| Coupons | One for each order, 90% at most, and never below HK$1 for a course |

## Enrolment and places

This replaces what S03 says about `notOpenYet`.

| State | A course without batches | A course with batches |
| --- | --- | --- |
| `notOpenYet` | The checkout is not open on this site | The same, or none of its batches was ever published |
| `open` | Otherwise. There is no limit on places. | A batch is still before its `enrolmentClosesAt` and has places left |
| `full` | Never | Batches are still before that time, and none has places left |
| `closed` | Never | None is still before that time |

- **A course without batches** has none at all, whatever its state. Only archived ones that were never public are left out. So a course whose one batch is a draft, scheduled or withdrawn never becomes unlimited by mistake.
- **A bundle** is `notOpenYet` if one of its courses is, otherwise `closed` if one is, otherwise `full` if one is, otherwise `open`.
- **Places left** are the batch's places, less those sold and those held. A place held by an order that has ended is free at the next read. No timer is needed. So the `orderExpired` notice, and the waitlist notice for such a place, can come later, with the next job.
- **One order takes one place in a batch**, also when the course is in it twice, alone and in a bundle.
- **A full refund frees the place** if the batch has not started and no other course of the order still uses it.
- **A batch's `places` cannot go below** those sold and held. Publishing such a change is `VALIDATION_FAILED`, as `OUT_OF_RANGE` on `places`.
- **Moving or withdrawing a batch** after places were sold changes no access already bought. It keeps the dates on the order.
- **Lists may be up to 5 minutes late**, because public replies are cached. `GET /courses/{slug}/enrolment` is never cached, and the course page uses it.
- **The waitlist** stays as in S03. When a course becomes `open`, those waiting get a notification and an email, in small groups so that sign-in codes keep their part of the daily limit. Each student hears once for each opening.

## Cart

- **It belongs to the student's account**, so it is the same on every device. A visitor who presses "Add to cart" signs in first. Nothing about a visitor is stored.
- **It holds identifiers only.** Titles, prices and places are read again each time.
- **A course that is not public** is left out and counted in `hiddenCount`. It returns if the course does.
- **One course is on one list.** Adding it again changes its batches and nothing else. A list that is full is `ACTION_FORBIDDEN`.
- **A batch** must belong to that course, or to a course in that bundle, and be public. Otherwise the reply is `NOT_FOUND`. A full or closed batch stays in the cart with a problem.
- **`alreadyOwned`** is for a course they have access to now or soon, and for a bundle whose courses are all owned. A bundle with some owned courses can be bought, and the page says which they own.
- **The same course twice**, alone and in a bundle, or in two bundles, can be bought. The page points it out.
- **The two parts of a price** are `priceCents` and `discountCents`. A percentage is rounded down to a whole cent for each course. An amount is shared by price between the courses it applies to, rounded down, and the cents left over go to the first ones. No course goes below HK$1.
- **The student's own unpaid order** is left out when their cart and checkout count places and coupon uses, because a new checkout replaces it. That does not apply while its payment is `processing`.
- **A coupon with a problem** stays in the cart, takes nothing off and does not stop the purchase. `alreadyUsed` means by this student. Guesses are limited, as `RATE_LIMITED`.

### The quote

`quote` stands for everything the student saw: courses, course versions, batches, prices, discount, access days and refund terms. The checkout sends it back. If any of it is different by then, the reply is `CONFLICT`, nothing is made, and the page shows the new cart and says what changed. The student then confirms the new total. Places left are not part of it, so that a sale to someone else does not disturb anyone.

## Checkout and payment

1. `POST /checkout` checks the quote, holds the places and one use of the coupon, makes the order, and asks the payment company for a page. The reply has the page's address.
2. The student pays there, and is sent back to `/checkout/{orderId}` in their language.
3. That page asks for the order until its state is final. It stops asking after 2 minutes, and offers to look again.

- **The payment company is called outside the database transaction.** If it does not answer, the reply is `PROVIDER_UNAVAILABLE`, and the order stays unpaid. `POST /orders/{id}/pay` then tries again.
- **`POST /orders/{id}/pay`** gives the page that is still open, or a new try if the last one failed. It is a `CONFLICT` when `canPay` is false.
- **A new try never makes the hold longer.** `canPay` is false when less than 10 minutes are left and no page is open, so that there are always 5 minutes to pay. The student can then check out again.
- **One unpaid order for each student.** A new checkout cancels the earlier one. If its payment is `processing`, the new checkout is a `CONFLICT`, and `unpaidOrderId` says which order it is.
- **The cart is emptied of what was bought** when the payment is confirmed, not before.
- **The checkout is open** only when a payment company is set, the seller's details are set, and the `refunds` page is published. Otherwise the reply is `FEATURE_UNAVAILABLE` and `isOpen` is false. Outside production, the made-up service and made-up details count.
- **`methods`** are those tested with the payment company. With the made-up service it can be any of the ten. **The client chose four for the launch, on 27 December 2026:** AlipayHK, Visa, Mastercard and American Express.

### Order states

| State | Meaning | Next |
| --- | --- | --- |
| `awaitingPayment` | The places are held until `payBefore` | Any other |
| `paid` | Confirmed, with access and a receipt. It stays `paid` after a refund, and when another payment arrives. | None |
| `expired` | Not paid in time. The places are free. | `paid` or `underReview`, if a payment arrives late |
| `cancelled` | By the student, or by a newer checkout | The same |
| `underReview` | Money arrived, the order is not paid, and access could not be given | `paid` after `giveAccess`, `cancelled` after `payBack` succeeds |

- **`expired` is judged at each read**, by the database's clock.
- **While a payment is `processing`**, the hold continues, for 24 hours at most, and the student cannot cancel.
- **A late payment** gives access if everything can still be given: the places are free, and the course would not be `alreadyOwned` in a cart. So a bundle with one owned course is fine. The order keeps its price, coupon, courses and batches, also when any of them has ended or was withdrawn since. Otherwise the order is `underReview`, and both the student and Finance are told.

### Payments that need a decision

A review belongs to a payment, not to the order. The order lists them in `reviews`, and `needsReview` finds such orders.

| Reason | The order | `giveAccess` |
| --- | --- | --- |
| `placeGone`, `orderEnded`, `alreadyOwned` | `underReview` | Offered. The server checks again under its locks, and answers `CONFLICT` if it still does not fit. |
| `wrongAmount`: another amount or currency than the order's | `underReview` | Never |
| `paidTwice`: a second payment for a `paid` order | Stays `paid`, with its access and receipt | Never |

`payBack` starts a refund of that whole payment, without lines. It changes no access and not the order's `refundedCents`, and gives no credit note. The student sees it in `refunds` with empty `lineIds`.

### Payment states

One try is `pending` until the student acts, `processing` while the company works on it, then `paid`, `failed`, `cancelled` or `expired`. An older message never moves a try backwards. Any of them can still become `paid`, because late money is real. `paid` is final, and a message that contradicts it is stored and left for Finance. A state that the server does not know for certain is shown as `processing`.

### Messages from the payment company and the queue

These two entrances are Sukhad's to design. They have no page and no schema here. Neither can use the `Origin` check, so each checks a signature over the raw body, and its time, before anything else. Each message is stored once. Its account, order, amount and currency are compared with ours.

### The made-up payment service

- It refuses to start when `APP_ENV` is `production`.
- Its page addresses start with `https://payments.example.invalid/`. Nothing answers there. A browser test catches the address and plays the payment page.
- `tests/support/` gets a helper, written by Sukhad, that sends a correctly signed message for an order: processing, paid, failed, cancelled, or a refund's result. A command does the same by hand on a developer's computer.
- Its results are never called sandbox results.

## Refunds

| State | Who sees it | Next |
| --- | --- | --- |
| `requested` | Student and staff | `approve`, `refuse`, or the student withdraws it |
| `awaitingSecond` | Staff only. The student still sees `requested`. | `confirm`, `refuse`, or the student withdraws it |
| `processing` | Both | The payment company answers |
| `refunded` | Both | Final |
| `refused`, `withdrawn` | Both | Final. The student can ask again. |
| `failed` | Staff only. The student sees `processing`. | `retry`, `refuse` |

- **A student asks for whole courses**, and Finance decides the amounts. One course has one open request at a time. A second one is a `CONFLICT`.
- **A refund belongs to one payment**, and names the courses it covers, or none for a payment that bought nothing.
- **Nothing is paid back twice.** What is `awaitingSecond` or `processing` counts as already paid back, both for what is left and for the limit, under a lock. More than what is left is `VALIDATION_FAILED`. A `failed` refund frees its amount, and `retry` checks what is left, the limit and the dispute again.
- **Who may decide:** `refund.approve`, never on one's own order. `confirm` must be someone else than the person who approved or started it. Otherwise the reply is `ACTION_FORBIDDEN`.
- **`approve`** goes to `processing`, or to `awaitingSecond` above the limit. The limit looks at all refunds of the order together, so splitting a refund does not avoid it.
- **A refund that staff start**, with `startRefund` or `payBack`, is always `awaitingSecond` first, whatever its amount. The student sees it once it is `processing`, and cannot withdraw it.
- **Until the second yes, the student sees `requested`**, with `amountCents` and `message` as null.
- **While the payment is disputed**, no refund of it can be approved, confirmed, started or retried. The reply is `CONFLICT`, and `actions` leaves them out. Refusing is allowed.
- **Money goes back to the original payment only.**
- **When it succeeds**, and not before: one ledger entry, one credit note, one notification and one email, and the access ends if that course is now fully paid back. Other purchases of the same course keep theirs.
- **A lost reply** from the payment company is checked, never sent again as a new refund.
- **A dispute** sets `isDisputed` and is told to Finance. It changes no access. The rest comes in S13.

### The client's refund rule

From the client on 26 December 2026. They may change it.

- **Within 7 days, and with no more than half of the course watched**, the student gets the whole price back.
- **After that, or with more watched**, they can still ask while the access lasts. Finance or a Super admin decides after seeing how much of the course they used. The client confirmed on 27 December 2026 that both may.
- **`canAskRefund` does not change**, and nothing is paid back by itself. Staff approve every refund.
- **What staff can see to decide:** in S04, `payment.paidAt` and `requestedAt` on the refund, and when the access starts and ends on the order. S04 has no lessons, so nobody can have watched anything. S05 adds how much was watched, and the student's full report comes with the reports in a later stage.
- **The rule is for a change of mind.** `duplicate`, `notGiven` and `notAsDescribed` are about something that went wrong on our side, so the time limit and the use of the course do not decide them. Staff look at what happened.
- **The published refund policy must say the same.** The pages send people there instead of repeating the rule.

**Open until the client answers.** No page and no request assumes an answer:

| Question | What it changes |
| --- | --- |
| When do the 7 days start: at the payment, or at the start of the class if that is later? | One setting and one date, which the pages can then show |
| What does a student get when we cancel or stop a course? | Until then, staff decide each case and start the refund themselves |

## Receipts

- A page that prints well, with both languages at once. A PDF comes with the private files in S05.
- It is issued once, when the order becomes `paid`, and never changes. A credit note is a new document for each refund. An order that was paid back from `underReview` never had a receipt, so it gets no credit note. The ledger shows both movements.
- It carries the student's name and email, whoever paid, as decision 22 says.
- `GET /receipts/{id}` is for the student it belongs to, and for `payment.view`.

## The seller's details

Proposed by Sukhad Sahay on 26 December 2026, for checks A4 and G2 of the Hong Kong checklist. The seller's name and usual address have to be public beside a price.

- **One setting holds them:** `RECEIPT_ISSUER`, which slice 4 of the server adds. It has the name and address in both languages, and the business registration number or null. Receipts, `GET /seller` and emails all read it, so they never differ.
- **The page shows** the name and address on every page with a price and at the checkout, and the name in the footer, each in the page's language.
- **Emails** end with the name, in the email's language.
- **Outside production** the values are made up and say so. **In production** nothing is made up: until the client's values are set, `seller` is null, the pages leave it out, emails have no name, and the checkout is closed. Sign-in emails are still sent.
- **Prices can still be seen while the checkout is closed.** So the details are set before the first course is published.
- **A receipt keeps the details it was issued with.** A later change to the setting changes no receipt.
- **The server cannot tell whether an address is a post office box.** The person who sets it checks that.

## The refund terms of an order

Proposed by Sukhad Sahay on 26 December 2026, for check I5 of the Hong Kong checklist.

- **`GET /orders/{id}/refund-terms`** gives the `refunds` page as it was when the order was made, in either language. It is the same reply as `GET /pages/refunds`, so the same page can show it. `version` is the one the order keeps, and `updatedAt` is when that version was published.
- **It works for every order of that student**, in any state, also after the page was replaced or withdrawn. A published version is never changed or deleted.
- **It is never cached**, because it belongs to one person's order.
- **The page links to it from the order**, and says that these are the terms of that purchase when a newer version is public.

## My Courses

- One row for each course. A bundle shows its courses, not itself.
- With several purchases, the row shows the best one: active before upcoming before ended, then the one that ends last.
- A course that staff withdraw stays with those who bought it. Its `slug` is then null.
- There are no lessons yet. S05 and later ask the same access records.
- **When the access ends**, the student can no longer open anything in the course. The client decided this on 26 December 2026. We read it as the course only, so they can still sign in and see their orders and receipts.

## Tickets

- **A student** opens, answers and closes their own. Writing in a closed ticket opens it again.
- **States:** `open` after a student writes, `answered` after staff reply, `closed` when either closes it. A private note changes no state.
- **`ticket.view`** lists tickets and opens one, without the student's name or account. **Taking it** adds `context`, until it is closed. It is null for everyone else, Super admins included.
- **`ticket.reply`** is needed to take, answer, close and reopen, and for everything about the parent contact. Only the person who took a ticket can answer, close or release it. Anyone with the permission may take one that nobody has. Taking over someone else's comes in S09, but a Super admin can `release` any.
- **Nobody handles their own ticket.** It is `ACTION_FORBIDDEN`.
- **A private note** is in no reply to a student, no notification and no email. A note, taking and releasing do not change the student's `updatedAt` or the order of their list. An email only says that there is an answer, and never holds its text.
- **Support never decides about money.** The student asks for a refund from the order, and Finance decides. `order.view` alone opens nothing in `/managed-orders`, which needs `payment.view`.

### The parent contact

These are the safeguards of the [S02 web contract](s02-web-proposal.md), as requests.

- Only the person who took the ticket can look, while it is not closed, and each look is in the audit log.
- A contact changed in the last 7 days is not shown.
- `parent-calls` saves a private note of what was discussed, and tells the student by email that a call took place. It is `ACTION_FORBIDDEN` while the contact is not usable.
- A call changes nothing on the account.

### A student who lost their email

They cannot sign in, so they cannot open a ticket. **Nobody gives an account back in S04**, because the phone number and the parent contact were never proven. The contact page tells them how to write to us. The rules need the client's decision before launch.

## Requests

Every address starts with `/api/v1`. The usual errors and rules in [api-v1.md](api-v1.md) apply. `CONFLICT` is listed where it has a meaning beyond a repeated key.

### Anyone

| Request | Sends | Success | Notes |
| --- | --- | --- | --- |
| `GET /courses/{slug}/enrolment` | None | `courseEnrolmentSchema` | `NOT_FOUND`, `RATE_LIMITED` by network. Never cached. The page asks once, when it opens. |
| `GET /seller` | None | `sellerResponseSchema` | Both languages at once. Needs no database. |

### A student

All need the Student workspace, except the last three. Anyone else signed in gets `ACTION_FORBIDDEN`. Every cart request takes `localeQuerySchema` and answers with the whole cart.

| Request | Sends | Success | Errors besides the usual |
| --- | --- | --- | --- |
| `GET /cart` | `localeQuerySchema` | `cartSchema` | None |
| `PUT /cart/items/{courseId}` | `cartItemRequestSchema` | `cartSchema` | `NOT_FOUND`, `ACTION_FORBIDDEN` when the list is full |
| `DELETE /cart/items/{courseId}` | None | `cartSchema`, also when repeated | None |
| `PUT /cart/coupon` | `couponRequestSchema` | `cartSchema` | `RATE_LIMITED` |
| `DELETE /cart/coupon` | None | `cartSchema`, also when repeated | None |
| `POST /checkout` | `checkoutRequestSchema` | 201, `paymentPageSchema` | `CONFLICT`, `RATE_LIMITED`, `FEATURE_UNAVAILABLE`, `PROVIDER_UNAVAILABLE` |
| `GET /orders` | `ordersQuerySchema` | `ordersResponseSchema` | None |
| `GET /orders/{id}` | `localeQuerySchema` | `orderSchema` | `NOT_FOUND` |
| `GET /orders/{id}/refund-terms` | `localeQuerySchema` | `publicPageSchema` | `NOT_FOUND` |
| `POST /orders/{id}/pay` | None | `paymentPageSchema` | `NOT_FOUND`, `CONFLICT`, `RATE_LIMITED`, `FEATURE_UNAVAILABLE`, `PROVIDER_UNAVAILABLE` |
| `POST /orders/{id}/cancel?locale=` | None | `orderSchema`, also when already cancelled | `NOT_FOUND`, `CONFLICT` |
| `POST /orders/{id}/refunds?locale=` | `askRefundRequestSchema` | 201, `orderSchema` | `NOT_FOUND`, `CONFLICT`, `ACTION_FORBIDDEN` when `canAskRefund` is false, `RATE_LIMITED` |
| `POST /orders/{id}/refunds/{refundId}/withdraw?locale=` | None | `orderSchema`, also when already withdrawn | `NOT_FOUND`, `CONFLICT` once it is approved for good |
| `GET /my-courses` | `ordersQuerySchema` | `ownedCoursesResponseSchema` | None |
| `GET /tickets` | `pageQuerySchema` | `ticketsResponseSchema` | None |
| `POST /tickets` | `openTicketRequestSchema` | 201, `ticketSchema` | `NOT_FOUND` for the order, `RATE_LIMITED` |
| `GET /tickets/{id}` | None | `ticketSchema` | `NOT_FOUND` |
| `POST /tickets/{id}/messages` | `ticketMessageRequestSchema` | `ticketSchema` | `NOT_FOUND`, `RATE_LIMITED` |
| `POST /tickets/{id}/close` | None | `ticketSchema`, also when already closed | `NOT_FOUND` |
| `GET /notifications` | `ordersQuerySchema` | `notificationsResponseSchema` | None. Any signed-in person. |
| `POST /notifications/read` | `readNotificationsRequestSchema` | 204. Unknown ones are ignored. | None. Any signed-in person. |
| `GET /receipts/{id}` | None | `receiptSchema` | `NOT_FOUND`. The student, or `payment.view`. |

`POST /orders/{id}/cancel`, `pay`, `withdraw` and `close` have no body.

### Staff

| Request | Needs | Sends | Success | Errors besides the usual |
| --- | --- | --- | --- | --- |
| `GET /managed-orders` | `payment.view` | `managedOrdersQuerySchema` | `managedOrdersResponseSchema` | None |
| `GET /managed-orders/{id}` | `payment.view` | None | `managedOrderSchema` | `NOT_FOUND` |
| `POST /managed-orders/{id}/resolve` | `refund.approve`, and proof | `resolveOrderRequestSchema` | `managedOrderSchema` | `NOT_FOUND`, `CONFLICT`, `ACTION_FORBIDDEN` on one's own order |
| `GET /managed-payments` | `payment.view` | `managedPaymentsQuerySchema` | `managedPaymentsResponseSchema` | None |
| `GET /managed-refunds` | `refund.approve` | `managedRefundsQuerySchema` | `managedRefundsResponseSchema` | None |
| `POST /managed-refunds` | `refund.approve`, and proof | `startRefundRequestSchema` | 201, `managedRefundSchema` | `NOT_FOUND`, `CONFLICT`, `ACTION_FORBIDDEN` on one's own order |
| `GET /managed-refunds/{id}` | `refund.approve` | None | `managedRefundSchema` | `NOT_FOUND` |
| `POST /managed-refunds/{id}/actions` | `refund.approve`, and proof | `refundActionRequestSchema` | `managedRefundSchema` | `NOT_FOUND`, `CONFLICT`, `ACTION_FORBIDDEN` |
| `GET /coupons` | `coupon.manage` | `couponsQuerySchema` | `couponsResponseSchema` | None |
| `POST /coupons` | `coupon.manage`, and proof | `createCouponRequestSchema` | 201, `couponSchema` | `VALIDATION_FAILED` with `ALREADY_USED` on `code` |
| `PUT /coupons/{id}` | `coupon.manage`, and proof | `saveCouponRequestSchema` | `couponSchema` | The same, `NOT_FOUND`, `CONFLICT` |
| `GET /managed-tickets` | `ticket.view` | `managedTicketsQuerySchema` | `managedTicketsResponseSchema` | None |
| `GET /managed-tickets/{id}` | `ticket.view` | None | `managedTicketSchema` | `NOT_FOUND` |
| `POST /managed-tickets/{id}/messages` | `ticket.reply`, and has taken it | `staffMessageRequestSchema` | `managedTicketSchema` | `NOT_FOUND`, `ACTION_FORBIDDEN` |
| `POST /managed-tickets/{id}/actions` | `ticket.reply` | `ticketActionRequestSchema` | `managedTicketSchema` | `NOT_FOUND`, `CONFLICT`, `ACTION_FORBIDDEN` |
| `POST /managed-tickets/{id}/parent-contact` | `ticket.reply`, and has taken it | None | `parentContactViewSchema` | `NOT_FOUND`, `ACTION_FORBIDDEN` |
| `POST /managed-tickets/{id}/parent-calls` | `ticket.reply`, and has taken it | `parentCallRequestSchema` | `managedTicketSchema` | `NOT_FOUND`, `ACTION_FORBIDDEN` |
| `GET /failed-emails` | `integration.manage` | `pageQuerySchema` | `failedEmailsResponseSchema` | None |
| `POST /failed-emails/{id}/retry` | `integration.manage`, and proof | `retryEmailRequestSchema` | 204 | `NOT_FOUND` |

- "And proof" means that `PASSWORD_REQUIRED` and `SECOND_STEP_REQUIRED` are possible.
- **Someone's own order:** a member of staff who is also a student sees it in the lists, with no `actions`.
- **A search** by name or email finds the start of a word, whatever the case. It is limited, as `RATE_LIMITED`.
- **A repeated action** returns the record as it is now.
- **Emails that could not be sent:** the server tries each email five times. After that it is in `/failed-emails`, for Super admins, until someone asks for it to be sent again. The list never says who it is for. `retry` answers 204 when the email is waiting to be sent, also when it was already waiting or has been sent since. It is recorded with `recordChange`. The notification and the receipt never depend on the email, so the student has those anyway.

## New page addresses

| Page | Address after the locale | Who |
| --- | --- | --- |
| Waiting for payment, and its result | `/checkout/{orderId}` | Student |
| One order | `/student/purchases/{orderId}` | Student |
| Receipt or credit note | `/receipts/{receiptId}` | The student, or Finance and Super admin |
| Tickets, and one ticket | `/student/tickets`, `/student/tickets/{ticketId}` | Student |
| One order | `/finance/orders/{orderId}`, `/admin/orders/{orderId}` | Finance, Super admin |
| One refund | `/finance/refunds/{refundId}`, `/admin/refunds/{refundId}` | Finance, Super admin |
| One ticket | `/support-desk/tickets/{ticketId}`, `/admin/tickets/{ticketId}` | Support, Super admin |

The cart, checkout, purchases, My Courses, notifications, orders, payments, refunds, coupons and tickets lists already have addresses.

## Left out of S04

| Left out | Where it goes |
| --- | --- |
| Gifts, group places and school licences | Last in S04, with their own agreement |
| Sorting courses by popularity | After there are real sales to count |
| Lessons, files, and receipts as PDF | S05 |
| Ticket priority, templates, passing on and satisfaction | S09 |
| Reports, exports, settlement, disputes, subscriptions, access given by hand, notification preferences | S13 |

## Tests

| Who | Proves |
| --- | --- |
| Sukhad | Every rule above by direct request, as the restricted logins: two students, Finance, a second Finance, Support, Marketing, Super admin, and staff who are also students. 20 people and one last place. One coupon use left. Two refunds at once. Payment messages that are repeated, late, out of order, wrongly signed, too old, or for another amount. A stop between any two steps of a payment. The payment company not answering. |
| Eshan | Each page in both languages, by keyboard and at 320 px. Slow, empty, failed and offline. A changed price asks for a new confirmation. Pressing "Pay" twice makes one order. Coming back early, late or never. A private note never shows to a student. |
| Both, at the end | W01: a HK$630 course with 10% off is paid with HK$567, has one receipt, opens in My Courses, and Finance sees the same order. W09: a part refund keeps the access, a full one ends it, a refusal changes nothing, and access from another purchase stays. |

Every reply in every test is checked with the shared schemas. S04 closes only when W01 and W09 also pass with the real payment company's test system.

## Settled in review

Sukhad Sahay reviewed the first version on 26 December 2026. All 16 points are in the rules above. The four questions were answered yes: one unpaid order for each student, a keyed hash as the quote, 24 hours for `processing` as a setting, and the uncached enrolment request with a limit by network.
