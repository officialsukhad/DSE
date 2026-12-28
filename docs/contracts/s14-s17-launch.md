# S14 to S17 contract: moving from Shopify, site health, launch, gifts and groups

Status: proposed by Eshan Jain, and settled by both sides on 28 December 2026. The way of working is in the [plan](../operations/s14-s17-plan.md).

It covers P07b, P10, E03, E04, E20, E26, E31, E32, W08, and what is left of E01 to E32, U01 to U10 and W01 to W12. Table and function design is Sukhad's.

**S17 is not in the briefs.** They end at S16. The client asked for a stage 17, and the only requirement without a stage is P07b, which decision 27 leaves for "after one student can buy and be refunded". So S17 is read here as gifts, group places and school licences. If the client meant something else, only the S17 part of this agreement changes.

| Formats | File in `src/contracts/` |
| --- | --- |
| The former shop: products, batches, orders, comparison, reversal, and what waits for its buyers | `migration.ts` |
| Figures against limits, alerts, who is told, rehearsals | `monitoring.ts` |
| Checks, scope, agreements, stages, faults, pilot students, releases | `launch.ts` |
| Gifts, invitations, groups, school licences | `group-orders.ts` |

The made-up examples both sides test with are in `tests/support/launch-examples.ts`.

**What this changes in files that existed:** three destinations and five linked pages in `routes.ts`; two kinds of notification, and `purpose` and `places` of an order, in `commerce.ts`; the same two and three kinds of failed email in `commerce-staff.ts`; three sources of access in `operations.ts`; three switches in `finance.ts`; one file purpose in `materials.ts`, with its line in `src/app/api/v1/files/route.ts`. Every new field of an old reply is optional, so a server that does not know it yet is still right. There is no new permission and no new package.

## Rules for everything

The rules of [api-v1.md](api-v1.md) and [s08-s13-operations.md](s08-s13-operations.md) apply. The ones that matter most here:

- **Every `POST` needs an `Idempotency-Key`.** `version` is the last one read, and an older one is a `CONFLICT`.
- **Someone else's record** is `NOT_FOUND`. A part that is switched off is `FEATURE_UNAVAILABLE`.
- **P** marks what needs `requireProof` and a reason, and is recorded with `recordChange` in the same transaction.
- **An unknown figure is null.** It is never shown as zero, and nothing is estimated.
- **Only a person** opens a batch, agrees to a stage, moves the site to one, or confirms a payment. No job and no program does it.
- **Personal data:** no name, email, address or phone number of a student in a log, a trace, an alert, a fault or a report file.
- **While the site is only to read** (S13), these still work, because they are needed just then: `POST /launch/pause`, `POST /alerts/{id}/actions`, `PUT /alert-recipients`, `POST /releases/{id}/reviews` and `POST /migration-batches/{id}/pause`.

## S14: moving from Shopify

| Request | Who | What |
| --- | --- | --- |
| `GET /migration` | `migration.run` | The shop, the connection, the cutoff, products still to match |
| `PUT /migration/cutoff` **P** | `migration.run` | Orders paid after this wait |
| `GET /migration-products`, `PUT /migration-products/{id}` | `migration.run` | Which product is which course, and what access it gives |
| `GET /migration-batches`, `POST /migration-batches`, `GET /migration-batches/{id}` | `migration.run` | Batches, and adding one from a file or the connection |
| `POST /migration-batches/{id}/recheck`, `POST /migration-batches/{id}/pause`, `POST /migration-batches/{id}/resume` | `migration.run` | Check again, stop after the present order, go on |
| `POST /migration-batches/{id}/import` **P** | `migration.run` | Write the orders. Opens nothing. |
| `GET /migration-batches/{id}/orders`, `PUT /migration-orders/{id}/decision` **P** | `migration.run` | Each order with its outcome, and what to do with it |
| `GET /migration-batches/{id}/comparison`, `PUT /migration-batches/{id}/comparison/problems/{problemId}` | `migration.run` | Both sides next to each other, and an explanation of each difference |
| `POST /migration-batches/{id}/open` **P** | `migration.run` | Ask the students. Whoever accepts gets access. |
| `GET /migration-batches/{id}/reversal`, `POST /migration-batches/{id}/reverse` **P** | `migration.run` | What taking it back would do, and doing it |
| `GET /migration-batches/{id}/report` | `migration.run` | `text/csv`, one line for each order, without an email or a name |
| `GET /former-purchases`, `POST /former-purchases/{id}/answer` | Student | What waits for this person's verified email, and their answer |

**The way of a batch**

`checking`, then `checked` or `unreadable`. A change of a product, a decision or the cutoff makes it `outdated`, and `recheck` starts again. `import` makes it `importing`, with `paused` in between if someone stops it, then `imported`. `open` makes it `opened`. `reverse` works from `imported`, `opened` and `paused`, and ends as `reversed`.

- **Checking changes nothing** but the batch itself. No order, access, ledger entry, notification or email comes from it.
- **An order is known by** the shop and its number, and by its `Id` too when the source has one. A batch never imports an order that any batch imported before, unless that one was reversed.
- **The same content twice** is the same batch: the reply is the first one, until that one was opened or reversed. "Same" is judged by the content, not by the name of the file.
- **Orders that still need a decision** stop nothing: `import` writes only what is `ready`, and in that batch nobody can decide about the others afterwards. Once it is opened, the same file is added again as a new batch, in which every order that is here already is a `duplicate`, so only the others are left.
- **`hash`** stands for the orders as read, the matched products with their access, every decision and the cutoff. `import` names it. If anything has changed since, the answer is `CONFLICT` and the batch is `outdated`.
- **Importing is done in steps.** Each order is one transaction with its provenance, so a stop at any point leaves whole orders. `resume` goes on after the last one. Running it again adds nothing.
- **`failed`** is an order that could not be written. `resume` tries it again.

**What is read from the file**

- The columns in `shopifyOrderColumns`, and `optionalShopifyColumns` if they are there. Columns are found by their name, never by their place. A missing one makes the batch `unreadable`. Every other column is thrown away while reading, and never stored: addresses, phone numbers, card details, tags.
- **Of `Notes`** only whether there is one. The words are never stored, shown or logged.
- One order can have several rows. The amounts are in the first row, and Shopify repeats some of them, so an order's amount is never the sum of its rows. **This and the names of the columns have to be confirmed with a real, redacted export before the first rehearsal.** Shopify's help pages do not show the whole list.
- A partial refund in the file does not say for which course it was. It is `partlyRefunded`, and the access stays as in S04, unless staff decide otherwise.
- At most 20,000 orders in one file. More is `unreadable`, and is exported again by period.
- A cell that starts like a formula is text, in what is stored and in the report.

**The connection**

- It only reads. Its key has the scopes `read_orders`, `read_all_orders`, `read_products` and `read_customers`, and nothing that writes. Without `read_all_orders`, Shopify gives only the last 60 days: that is `limited`, and it may only be used for orders after the first full batch.
- The version of the Admin API is pinned to `2026-10`. Shopify's own access to customer data has to be approved for the app as well.
- It reads page by page, as a job that can stop and go on, and waits as long as Shopify says when it is told to slow down. A bulk operation would have to be started with a request that writes.
- While it is `off`, everything works with files.

**Products**

- A product is one variant. It is `waiting` until someone matches or ignores it. An order with a product that waits is `needsDecision`, with `productNotMatched`.
- **Access:** `orderPaid` counts the days from the old payment, as the shop promised. `opened` counts them from the day the student accepts here. The page asks each time and suggests nothing.
- A bundle here counts as a course and gives what the bundle gives. A course with batches cannot be matched (`ACTION_FORBIDDEN`).
- Once an order with it was imported, a product cannot be changed (`canChange`).

**Who a course is for**

- **An email that is the same is only a hint.** Nobody gets access because their email is in the file. Each person accepts, signed in, with the verified email that the order or staff named.
- **`buyerNotLearner`** is set when the order has a sign that someone else learns: a quantity above 1, the same course twice by one buyer, a note, or an email that is the parent contact of an account here. Staff then decide.
- The decisions: `buyer`, `learner` (someone with an account), `invite` (another email, which the buyer confirmed to staff), `recordOnly`, `sameAs` (a duplicate), `takeOver` (what changed in the shop), `leaveOut`. `choices` says which fit. Without a decision, an order with nothing to decide counts as `buyer`.
- A quantity above 1 is one place for the person who is decided, and the rest is a note to staff in the comparison. Several places are given by staff one by one.
- **After the opening** an order that was declined or not answered can be decided again, with `learner`, `invite` or `recordOnly`. The new person is asked at once.

**Comparing**

- The side of the shop is worked out from the source again, never from what was written here.
- For each currency: orders, paid, refunded. Over all: how many courses are to be opened, and the sum of their days. Nothing is converted into another currency.
- `open` is `ACTION_FORBIDDEN` while a problem has no explanation. With a difference left, it also needs a note.

**What an imported order is here**

- **A record of its own**, not an order of S04. It has no payment, receipt or line in the ledger, and is in no report, settlement or tutor's earnings. The money was taken in the shop.
- **It cannot be refunded here.** If the shop refunds it in full, the next batch has `changedSince`, and `takeOver` ends the access.
- **The access** has the source `former` and stands beside any other. The later end counts, and taking one away never touches the other. An order whose access would be over already is kept as a record, and nobody is asked.
- **No password** is taken over. Someone without an account registers as anyone does.

**The student**

- `GET /former-purchases` lists what waits for the verified email of the account, and what this person answered. It says neither who paid nor how much, because the buyer can be someone else.
- "This is not for me" is an answer. Staff then see `declined`, and can ask the buyer who learns.
- The invitation is one email with a link to My Courses, and a second one a week before `answerBy`. It names no course. Someone with that email here also gets `courseWaiting`. In a rehearsal no email is sent, and only the page shows it.

**Taking a batch back**

- It ends the access that this batch gave and takes back its invitations. It touches nothing else: what the student wrote or did here stays.
- **Kept:** access that staff extended or moved since, and a course that the person bought here as well. The preview names each with its reason, and the order becomes `kept`.
- After it, the same file can be added again.

**Personal data**

- The file is deleted 30 days after its batch was opened or reversed, and an `unreadable` one after 7 days.
- The email of an order is deleted 90 days after nobody can accept it any more. The order's number, amounts and outcome stay for 7 years, like other records of money.
- Each new table about a person has its lines in `app.erase_person` and `app.personal_copy`.

## S15: how the site is doing

| Request | Who | What |
| --- | --- | --- |
| `GET /site-health` | `integration.manage` | Every figure with its limit |
| `PUT /site-health/limits/{key}` **P** | `integration.manage` | Change a limit |
| `GET /alerts`, `POST /alerts/{id}/actions` | `integration.manage` | What went over, seen, closed with a note |
| `POST /alerts/drill` | `integration.manage` | A rehearsal that tells the same people |
| `GET /alert-recipients`, `PUT /alert-recipients` **P** | `integration.manage` | Who is told |
| `GET /drills`, `POST /drills` | `integration.manage` | Rehearsals and their result |

| Figure | Meaning | First limit |
| --- | --- | --- |
| `readTime` | 95 of 100 reads of the catalogue are faster, last 5 minutes | 500 ms |
| `saveTime` | 95 of 100 ordinary saves are faster, last 5 minutes. Payments, uploads and exports are not counted. | 1,000 ms |
| `errorRate` | Requests that ended with `INTERNAL`, `TIMEOUT` or `PROVIDER_UNAVAILABLE`, last 5 minutes | 1% |
| `databaseConnections` | Connections in use, out of those allowed | 80% |
| `cacheMisses` | Public reads that the cache could not answer, last hour | 50% |
| `queueLength`, `queueAge` | Jobs that wait, and how long the oldest has waited | 200, 10 minutes |
| `failedDeliveries` | Emails that were given up, last 24 hours | 5 |
| `failedAnswerSaves` | Answers of a test that could not be saved because of us, last hour | 1 |
| `repeatedAttempts` | Attempts that were scored twice | 1 |
| `repeatedMoney` | Payments, refunds or ledger entries that count one event twice | 1 |
| `paidWithoutAccess` | Paid orders that gave no access and wait for nobody, 5 minutes after the payment | 1 |
| `settlementDifferences` | Open differences of settlements | 1 |
| `marksNotReleased` | Work that waits longer than 7 days | 20 |
| `videoErrors` | Players that stopped with an error, last hour | 2% |
| `backupAge` | Since the newest point that can be restored | 60 minutes |
| `providerCosts` | This month, all providers whose costs are known | HK$500 |

- **From 20 requests on.** A share or a time worked out from fewer is null, and `unknown`.
- **A figure is over when it reaches its limit.** One that cannot be read is `unknown`. After 30 minutes that is an alert too, with a `value` of null, so that silence is never taken for health. **Only for a figure that came before and has stopped.** Too few requests, such as at night, and a figure that nothing here can measure yet are `unknown` without an alert.
- **One alert** for each time a figure goes over, however often it is measured. It ends by itself when the figure has been good for 10 minutes. A person closes it, with a note.
- **Who is told** gets an email at the start, and another after 30 minutes if nobody has seen it. It names the figure, never a person. Emails go through `countEmail`.
- **A rehearsal** says in its first words that it is one.
- **`drills`** keep what a person did and measured. One that missed the goal of decision 16 (back within 4 hours, at most 1 hour lost) or the load below cannot be saved as passed. A record is never changed. A mistake gets a new one.
- **The load to hold** is `loadModel`: 50 students at once for 10 minutes, each saving 4 answers a minute, beside the usual reading.

## S16: pilot and launch

| Request | Who | What |
| --- | --- | --- |
| `GET /launch` | `setting.edit` | The stage, what is in the pilot, who agreed, what is in the way |
| `PUT /launch/scope` | `setting.edit` | The course, how many students, which days, what for |
| `POST /launch/agreements` **P** | `setting.edit` | Who agreed to the next stage, and where that was said |
| `POST /launch/stage` **P** | `setting.edit` | Go to the next stage |
| `POST /launch/pause` **P** | `setting.edit` | Stop new registrations and sales at once, or start again |
| `GET /launch-checks`, `PUT /launch-checks/{key}` | `setting.edit` | What has to be true, with its proof |
| `GET /launch-issues`, `POST /launch-issues`, `PUT /launch-issues/{id}` | `setting.edit` | Faults found while trying |
| `GET /pilot-learners`, `PUT /pilot-learners/{learnerId}`, `DELETE /pilot-learners/{learnerId}` | `setting.edit` | Who may buy during the pilot |
| `GET /releases`, `GET /releases/{id}`, `POST /releases/{id}/reviews` | `setting.edit` | What went live, the record of it, and looking at it afterwards |

- **`building`:** the public pages can be read, people can register, and nobody can buy. **`pilot`:** only students on the list can buy, and only the course of the pilot, on its days. **`open`:** everyone can buy.
- **Buying closed** is `checkout.isOpen: false` in the cart, as before, so no page needs a new message. Every request that starts a payment checks it again.
- **Forward only.** To stop, `pause`: no new registration and no new payment, from the next request on. `GET /auth/availability` then says that registration is closed, as with `REGISTRATION_OPEN`. A payment that was started is finished. No subscription is renewed in a pause either. One that has waited for more than 3 days ends, so that nobody pays later for days without access. The student is told with `subscriptionEnded` (`reason: "paused"`), on the site and by email, and can subscribe again once sales are open. Whoever has a course keeps it, and refunds go on.
- **`isEnforced`** is false where the setting `LAUNCH_GATE` is off, such as on a developer's computer, and never in production. The stage is then kept and shown, and closes nothing.
- **What is in the way** (`blockers`): a check of this stage that is missing or failed; a blocking fault that is open or not tried again; no scope; two agreements missing; for `open`, the last day of the pilot has not passed. `POST /launch/stage` with any of them is `ACTION_FORBIDDEN`.
- **Two agreements** by two people: `client`, whom the site belongs to, and `owner`, who built it. Someone without an account is written down by a Super admin, with where they said it. The same name twice is refused. A change of the scope, or of a check that the stage needs, takes the agreements back.
- **A check** is saved by a person with its evidence: what was tried, on which version of the site, and where the proof is. The checks of journeys are W01 to W12 without W10, which went with the live classes.
- **A fault** holds no personal data, and the form says so. `fixed` is said by who put it right, and `checked` by who tried it again. A blocking one cannot be `accepted`.
- **Taking a student off the list** ends no access.

| Check | What it needs |
| --- | --- |
| `accounts` | Paid hosting, database, email, video and code accounts in the client's name (decisions 4, 5, 25) |
| `educationBureau` | The answer to the question about registering as a school (decision 31) |
| `businessDetails` | The legal name, address and registration number of the seller |
| `legalTexts` | A lawyer has read the terms, privacy, refund and community texts in both languages, which language wins, and orders of people under 18 (decisions 20, 30, 33) |
| `paymentAccount` | A live account, a real payment and its refund, and the methods that are offered (decision 8) |
| `tutorAgreements` | Rights to the material, and what tutors are paid |
| `chineseReview` | A native reader has read every page and email (decision 26) |
| `ownership` | How someone proves who they are when they lost their email (decision 29) |
| `supportReady`, `staffTrained` | Hours, who answers, a rehearsal of each kind of case |
| `backupRestored`, `alertsReach`, `loadHeld` | A passed rehearsal in `drills` |
| `realDevices`, `accessibility`, `securityReview` | The reports of S15 |
| `pilotReviewed` | What the pilot showed, and what was changed |

**Releases**

- **The server writes one down** when a version goes live, from the job that deploys it. There is no request for it.
- `GET /releases/{id}` is the record of that moment: scope, agreements, checks, open faults, switches, migrations, limits, the newest rehearsals. It never changes afterwards. Only `release` does, with its reviews and its state.
- **Three looks:** after 15 minutes, after an hour, and on the next working day (a weekday that is not in `holidays`). `dueReview` names the next one once its time has come.
- **Going back by itself** happens once for a release: its checks fail three times in a row within 15 minutes, the version before is put back, and both people are told. If that one fails too, nothing more is tried. It never touches the database, money or marks, and it does not happen for a release whose migrations the older version cannot live with.

## S17: gifts, group places and school licences

All three are off (`GET /offer-options`) until the client has written their terms. While one is off, its requests are `FEATURE_UNAVAILABLE` and no page mentions it.

| Request | Who | What |
| --- | --- | --- |
| `POST /place-quotes` | Student | The price, the access and the last day to accept, before paying |
| `GET /gifts`, `POST /gifts`, `POST /gifts/{id}/cancel` | Student | Give a course to one person, and take back what nobody accepted |
| `GET /course-invitations`, `POST /course-invitations/{id}/answer` | Student | What waits for this person's verified email |
| `GET /course-groups`, `POST /course-groups`, `GET /course-groups/{id}` | Student | Buy places for a group, and look after them |
| `GET /course-groups/{id}/members`, `POST /course-groups/{id}/members`, `POST /course-groups/{id}/members/{memberId}/remove` | Who runs the group | Invite, and take back an invitation |
| `GET /managed-groups`, `POST /managed-groups` **P**, `POST /managed-groups/{id}/actions` **P** | `subscription.manage` | Every group, and licences for schools |

**For all three**

- **Always a named course.** There is no voucher, credit or card with a value, so nothing here is stored money.
- **Not for** a course with batches, a bundle, or a course that is not open for sale. The answer is `ACTION_FORBIDDEN`. No coupon applies.
- **The quote** stands for the price, the access, the terms and the course. If any has changed, the order is a `CONFLICT` and the page asks again.
- **Who learns** accepts with their own account and verified email, and agrees to the terms like anyone. Access starts on that day. If they have the course already, the new days start when the present ones end.
- **Nobody is told whether an email has an account**, by an answer, a message or the time it takes.
- **An invitation email** says that a course waits and links to My Courses. The giver's name, their message and the course are only shown after signing in.
- **Whoever pays sees only the answer**: waiting, accepted, declined or expired. Never how the other person learns.

**Gifts**

- The order is an ordinary one with `purpose: "gift"`, a receipt in the giver's name and no access for the giver. One's own email is `VALIDATION_FAILED` on `email`.
- The invitation is sent once the payment is confirmed, never from the page that the student comes back to.
- **60 days to accept.** After "no" or after that day, the giver is told with `giftAnswered`.
- **Cancelling** a gift that nobody accepted asks for a refund as in S04, and Finance decides. From that moment nobody can accept it.
- **An accepted gift** is refunded only as Finance decides. A full refund ends the access it gave, and nothing else.

**Groups**

- 2 to 500 places of one course at the usual price each. The order has `purpose: "group"` and `places`, and one line for all of them.
- **An invitation holds a place** until it is declined, expires after 30 days, or is taken back. It never outlasts the last day of the group or licence. There can never be more than were paid for, also when two pages invite at once.
- **180 days to fill the places.** An unused place is not paid back unless the terms say so.
- **Whoever pays takes no place.** Their own email is `VALIDATION_FAILED` on `emails`, and an invitation that reaches them another way cannot be accepted (`ACTION_FORBIDDEN`). The contact of a school may take one, because they paid nothing.
- An accepted place stays with its person, whatever the group does later.

**School licences**

- Staff enter what was agreed: the courses with the amount for each, places, days, the number of the agreement, and the contact's email. Nothing is worked out, so no amount is divided by a guess.
- The contact looks after the places with their own account, on the same page as a group.
- **One place is every course of the licence.** Its invitation names them all, and is answered once.
- **`confirmPayment`** is for money that came by bank. It writes one ledger entry for each course, on the day it was paid, with the bank's reference. Until then nobody can be invited. For a licence of HK$0 it writes none.
- Access runs from the first day of the licence, or the day someone accepts if that is later, until its last day. **`end`** ends it earlier, for everyone.

**Money:** sales of all three are part of `app.money_parts` by course, like any other sale, and so are in reports, exports and earnings. A licence counts by the amounts that were entered.

## Settings of the server

All are off when missing.

| Setting | What it does |
| --- | --- |
| `SHOPIFY_STORE` | The former shop, such as `example.myshopify.com`. Needed for files too, because it is part of an order's identity. |
| `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` | The shop's own app, which only reads. The server asks for a new key with them, because Shopify's keys for new apps end after a day. Without them the connection is `off`. |
| `LAUNCH_GATE` | The stages close what they say. In production they always do, with or without it, so that a forgotten setting never opens the shop. |
| `GIFTS`, `GROUP_PLACES`, `SCHOOL_LICENCES` | The three parts of S17 |

## What needs the queue

Importing, reversing and reading a big file run as jobs that can be stopped and go on. Without a queue, each step is done by the next `GET` of the batch, a few orders at a time, so that a rehearsal works on a developer's computer. Alerts, invitations and their reminders need it to come on time.

## Defaults that nobody has confirmed

Each is one setting or one line on the server.

| Subject | Default |
| --- | --- |
| Answering an invitation from the former shop | 30 days, and one reminder a week before the end |
| Keeping an uploaded file of orders | 30 days after opening or reversing |
| Accepting a gift, filling a group, answering an invitation to a place | 60 days, 180 days, 30 days |
| Places | 2 to 500, no discount for many |
| Limits of the figures | The table above |
| A figure is missing before an alert | 30 minutes |
| Going back by itself | 3 failed checks in a row, in the first 15 minutes |
| Students in the pilot | At most 50 |

## Not in this agreement

- **Writing to Shopify**, closing the old shop, or sending its addresses to this site.
- **Refunding** an order of the former shop here.
- **Staff help** (part B of S05 to S07), live classes (S11) and a parent's area (P27).
- **Vouchers, credit and money to spend.** Stored value has rules of its own in Hong Kong.
