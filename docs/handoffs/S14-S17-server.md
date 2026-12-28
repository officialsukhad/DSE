# S14 to S17: the server

## Where I am

- **Last finished step:** everything made for Cloudflare, Supabase and Vercel is out, and both sides were tried together again without it.
- **In work:** nothing.
- **Next:** Eshan's side gave its final verdict on 28 December 2026: ready for the pull requests. Ours comes first, then Eshan's pages, each merged only when Sukhad says so.
- **Blocked:** everything under "Set aside", which needs the client, money, a real account or a real device.
- **To start again:** `staging` at `5a3fa2b` and this pull request. Eshan's pages are not in it. They follow in a pull request of their own.

The rules and formats are in `docs/contracts/s14-s17-launch.md`. This page says only what is not there. No package was added by S14 to S17.

## What was taken out on 28 December 2026

Sukhad decided that the site goes to AWS Amplify later, and that nothing of Cloudflare, Supabase or Vercel stays. **Nobody starts on Amplify until Sukhad says so.**

Most of it was already in `staging`, so it is a pull request of its own (pull request 85, merged as `5a3fa2b`). This work contains the same files and also takes out what S14 to S17 had added: the Worker's entry with its 2 MB limit, `test:cloudflare`, `public/_headers`, and `.github/workflows/release.yml`.

| Before | Now |
| --- | --- |
| `supabase/migrations/` | `database/migrations/`. The files inside are the same, so no database has to change. |
| `keptWhileSafe` | `madeOnce` in `src/server/made-once.ts` |
| `R2_…` | `FILES_ENDPOINT`, `FILES_BUCKET`, `FILES_REGION`, `FILES_KEY_ID`, `FILES_SECRET`, for any storage with the interface of Amazon S3. The build needs the first one too. |
| `CF-Connecting-IP` | The setting `VISITOR_ADDRESS_HEADER`. Staging and production do not start without it. |
| `@noble/hashes` | `@node-rs/argon2`. Saved passwords stay valid. |
| `@vercel/otel` | OpenTelemetry's own packages |
| The release job | `scripts/release.ts` stays, with `GO_BACK_COMMAND` for the hosting's part. The job is written again with the hosting. |

**What nobody does now:** no limit in front of the server on the size of a request (each route still has its own), and no release job.

Two old migrations still name Supabase in a comment. They have been applied, and a changed file would stop every existing database. `docs/brief/` stays as the client wrote it.

## What was built

| Part | Code | Migration | Tests |
| --- | --- | --- | --- |
| S14, the old Shopify shop | `src/server/former-shop/` | `20261231100000_former_shop.sql` | `former-shop` |
| S15, figures, alerts, rehearsals | `src/server/monitoring/` | `20261231110000_site_health.sql` | `site-health` |
| S15, backup and restore | `scripts/backup/` | | `backup` |
| S15, a company that fails | `src/server/companies/guarded.ts` | | `outages`, `guarded` |
| S15, release that goes back by itself | `scripts/release.ts` | `20261231120000_launch.sql` | `release-commands`, `release-watch` |
| S16, stages, checks, agreements, pilot | `src/server/launch/` | `20261231120000_launch.sql` | `launch` |
| S17, gifts, groups, licences | `src/server/finance/group-orders.ts` | `20261231130000_gifts_and_groups.sql` | `group-orders` |

Written instructions are in `docs/operations/`: `releasing.md`, `going-back.md`, `getting-data-back.md`, `when-something-goes-wrong.md`, `settings-and-keys.md` and `threat-model.md`.

## Replies that the agreement does not state

Lists answer 200 with a page. A request with `P` and no fresh proof is `PASSWORD_REQUIRED`. Where nothing else is said, the reply is the record as it is now, with 200.

| Request | Reply |
| --- | --- |
| `PUT /migration/cutoff` | `GET /migration` |
| `PUT /migration-products/{id}` | The product |
| `POST /migration-batches` | 201 and the batch. The same content gives the first batch, also with 201. |
| `POST /migration-batches/{id}/` `recheck`, `pause`, `resume`, `import`, `open`, `reverse` | The batch |
| `PUT /migration-orders/{id}/decision` | The order |
| `PUT .../comparison/problems/{problemId}` | The problem |
| `POST /former-purchases/{id}/answer` | The purchase. The same answer again gives the same, another one after it is `CONFLICT`, and one that is too late is `ACTION_FORBIDDEN`. |
| `PUT /site-health/limits/{key}` | The figure |
| `POST /alerts/drill`, `POST /drills` | 201 and the alert, or the rehearsal |
| `POST /alerts/{id}/actions` | The alert |
| `PUT /alert-recipients` | The recipients |
| `PUT /launch/scope`, `POST /launch/agreements`, `POST /launch/stage`, `POST /launch/pause` | `GET /launch` |
| `PUT /launch-checks/{key}`, `PUT /launch-issues/{id}` | The check, the fault |
| `POST /launch-issues` | 201 and the fault |
| `PUT /pilot-learners/{learnerId}` | The student |
| `DELETE /pilot-learners/{learnerId}` | 204 |
| `POST /releases/{id}/reviews` | The release, without its record |
| `POST /place-quotes` | 200 and the quote. It needs no `Idempotency-Key`, because it saves nothing. |
| `POST /place-quotes` with a total above HK$2,000,000 | `VALIDATION_FAILED`, `places` `OUT_OF_RANGE` with the most that fits |
| `terms` in a quote | The short text of the published refund page, in the language of the account. Without one, its title. The words for gifts do not exist yet. |
| `POST /gifts`, `POST /course-groups` | 201 and the payment page. It replaces any other unpaid order of this student, as a checkout does. |
| `POST /gifts/{id}/cancel` | The gift, now `cancelled`. If Finance refuses the refund, or the giver withdraws it, the gift is `waiting` again. |
| The same gift accepted and cancelled at once | One is 200, the other `CONFLICT` |
| `POST /course-invitations/{id}/answer` | The invitation. Too late, or taken back, is `ACTION_FORBIDDEN` with the present version and `CONFLICT` with an older one. |
| `POST /course-groups/{id}/members` | The group. More emails than free places is `VALIDATION_FAILED`, `emails` `OUT_OF_RANGE` with the number that is free. At most 30 of these requests a day. |
| `POST /course-groups/{id}/members/{memberId}/remove` | The member, now `withdrawn`. Doing it again gives the same. |
| `POST /managed-groups` | 201 and the licence. `endsOn` in the past is `VALIDATION_FAILED`. |
| `POST /managed-groups/{id}/actions` | The licence. `paidOn` in the future is `VALIDATION_FAILED`. Whoever is the contact cannot act on it. |
| `GET /managed-groups` | Works while any of the three is on, as the menu does |
| The email of someone whose account was deleted | `deleted-account@example.invalid`, because the format wants an email |

## The rows of the requirements list

Eshan's side writes `docs/product/requirements.md`. "Made-up" means that a stand-in took the place of the company. "This computer" is not the hosting.

| Row | What proves it, or what it waits for |
| --- | --- |
| E01 Cache | `cache.test.ts` with a made-up Upstash: change, end, outage. Waits for a real Upstash account. |
| E07 Brotli | Waits for the hosting. Nothing here can show it. |
| E14 Argon2id | `sign-in.test.ts` shows the mark of the saved form. The time on the hosting waits for the hosting. |
| E18 Limits | `two-servers.test.ts`: two built servers and one database count together. Waits for the hosting. |
| E21 Queue | `jobs.test.ts`: stopped in the middle and done again, once. With a made-up queue. |
| E23 Load balancing | `two-servers.test.ts` and `test:load` with two servers here and no fixed server for anyone. Waits for the hosting. |
| E24 A company that fails | `guarded.test.ts` and `outages.test.ts`: payments and emails stop, the rest goes on, and both come back by themselves. Made-up. |
| E25 Same request twice | Every request that adds something, two at once: `checkout`, `former-shop`, `group-orders` and others |
| E28 Tracing | `outages.test.ts`: one trace from checkout to receipt, with nothing personal in it. In life the message and the job are traces of their own. Waits for the hosting. |
| E29 Timeouts | `guarded.test.ts` for companies, `health.test.ts` and `limits.test.ts` for the database |

## Checks

### After the removal

Run on 28 December 2026 on a cloud computer with Linux, Node 24.24.0 and Postgres 16.

| Check | The server | Joined with Eshan's pages at `3bd74a0` and `steady-old-orders-page.patch` |
| --- | --- | --- |
| `typecheck`, `lint` | No faults | No faults |
| `test:unit` | 6,182 of 6,182 | 6,934 of 6,934 |
| `test:integration`, 59 files | 1,354 of 1,354 | 1,354 of 1,354 |
| `db:bootstrap`, `db:rehearse`, `db:migrate` on an empty database | Every migration worked and was undone | The same |
| `build`, `check:bundle` | Works. No setting of the server is in the browser files. | The same |
| `test:built` | 29 of 29 | 29 of 29 |
| `test:e2e` with the real server and an empty database | 49 of 49 | 53 of 53 |
| `test:e2e` without a database | 416 of 416 | 645 passed, 8 are left out unless asked for |

Three tests failed once each while several suites ran at the same time, and passed after a repair. In all three the test was at fault: `server-boundary.test.ts` had too little time, `site-health.test.ts` did not wait for a job that the request had woken, and `materials.spec.ts` pressed a button that the page had just taken away.

Eshan's side ran the joined version on Windows with Postgres 17: all 6,934 small tests and all 29 of the built site passed, and 1,353 of 1,354 database tests at once. The last one, in `jobs.test.ts`, allowed too little time on a busy computer and is repaired here. Of the browser tests, 696 passed and 4 ran out of time, which passed three times each when they ran again.

Not run: Safari, Firefox, a real phone, any hosting, a real bucket, and any real company.

### Earlier: the server alone

Run on 27 December 2026, before the removal, on `5256645`, now `ac688db`, before the leftover server work, `staging` and the instruction to search engines, on a cloud computer with Linux, Node 24.24.0 and Postgres 16. The project's own checks use Postgres 17, and have not run on this work.

| Check | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | Works. The lockfile is unchanged. |
| `pnpm audit` | No known vulnerabilities |
| `lint` of `src`, `tests` and `scripts`, and `typecheck` | No faults |
| `test:unit` | 6,161 of 6,161, with and without `.env.local` |
| `test:integration` | 1,344 tests in 59 files, in three parts at once. One failed in that run: a test of `former-shop.test.ts` in which a job of the request before took the batch first. The test now waits for that job. Its file then passed three times. |
| New and changed `test:integration` files without `.env.local` | 153 of 153 |
| `db:rehearse` | All four new migrations worked and were undone |
| `build`, `check:bundle` | Works. None of the server's settings are in the 2,096 browser files. |
| `test:built` | 21 of 21 |
| `test:e2e` with the pages of S08 to S13 | 464 of 464: 415 without a database, 49 with the real server and its database |
| `test:load`, 10 minutes, before S17 was added | 50 students, 6,670 requests, no faults, 95 of 100 reads below 15 ms. This is one computer, not the hosting. |

Not run: Windows, Postgres 17, a phone, the hosting, any real company, and the pages of S14 to S17, which are Eshan's.

## Choices to review

Each was the option I would recommend, and each can still be changed.

**S14**

1. Money of the old shop never enters our books, reports or earnings.
2. A decision for a parent's email cannot be checked by a program. The sign is shown, and staff decide.
3. The shop's side of the comparison is the copy that was read from the file. It cannot be changed afterwards.
4. Paid orders that nobody decided about, or that were left out, show as `missingHere`. A quantity above 1 shows as `accessDiffers`.
5. Taking back a batch that had taken over a change brings back its figures, not access that it had ended.
6. One email for each address, however many courses wait.
7. Emails of buyers go 90 days after the last import too, not only after an opening.
8. Access from the old shop stops the deletion of an account until it ends or staff take it away, like a purchase.
9. Why a file is `unreadable` is only in our log. The page says that it is.
10. Amounts above 2,000,000.00, more than 100 lines (file) or 25 products (connection) in one order are `invalidRow`.
11. The names of Shopify's columns are from its help pages. They are not confirmed with a real file.

**S15**

12. Scripts written inside a page are allowed, because the pages are built ahead.
13. Browsers are told to use only the encrypted address, for this address and not for others below it.
14. Each server counts its own figures and writes them about once a minute, together with a request that uses the database. What a server had not written is lost when it stops.
15. Slow figures are worked out every 15 minutes.
16. An alert that ended by itself still waits until a person closes it.
17. Nobody marks work, so `marksNotReleased` is null, as are `videoErrors`, `providerCosts` and `backupAge`.
18. Each server decides by itself that a company fails: 5 failures in a row, then 30 seconds of rest, up to 5 minutes.
19. A release goes live at once, is watched for 15 minutes, and goes back by itself. There is no version that waits beside it first.
20. The release job should run only on GitHub's own computers, because the keys must not reach ours. That needs minutes, which are used up now.

**S16**

21. People can register while the site is being built and in the pilot. Only buying is closed.
22. The pilot has no gifts, groups or subscriptions.
23. A payment page that was open when sales were closed can still be paid. A new one cannot be opened.
24. Pages of courses still say "open" then. Only the cart is closed.
25. Emails to a waiting list wait until the site is open to everybody.
26. The checks for backup, alerts and load can be saved as passed only if the newest rehearsal of that kind passed.
27. Two names are the same without looking at case, spaces and width of letters.

**S17**

28. No reminders for gifts and places. The agreement names none.
29. The giver also gets a notice when a gift was accepted, without an email.
30. A gift that was accepted and then paid back in full shows as `cancelled`.
31. After a full refund of a group, accepted places stay, and the group and its open invitations end. A refund in part changes no place.
32. A licence is not in the report's list of payment methods, and counts as 0 orders. In the figures of the site a school is one buyer, so a single licence is hidden like any single sale.
33. If the bank's day is in a month whose earnings a tutor's course already had approved, the money counts today. Otherwise the tutor would never get a share.
34. A licence has no fee. No request takes back a payment that was confirmed by mistake. Finance would need a correction in the database.
35. The contact of a licence is known by the verified email until they first act, and by their account from then on.
36. A gift stays valid if its giver deletes their account. Its message goes.
37. A pause of sales after the launch does not take the site out of search engines, because it would take weeks to come back.
38. Files, and answers of the API, tell search engines to stay away for good. Only pages may be listed.

## For Eshan's side

- `courses` in place of `course` in an invitation was the only change for a page. It is in `agreement-answer.patch`.
- **Search engines.** Every answer of the server now says `X-Robots-Tag: noindex, nofollow`. Only in production, at the stage `open`, a page says `all` instead. It says so again within 30 seconds of a change. When the stage cannot be read within 2 seconds, the answer is to stay away. `tests/built/listing.test.ts` tries every case on the built site with an encrypted database as online, on pages built in advance, kept ones and those made for each visit. There is no `robots.txt`. So the line `robots` in `src/app/[locale]/layout.tsx` can go. The lines of private pages stay and still win. This was tried with that line taken out: public pages then have no such line, and cart, checkout, sign-in, account and workspaces keep theirs.
- `/search` and `/compare` have no line of their own, so they will be listed after the launch. If you do not want that, give them one.
- The page of one batch of old orders moves by 0.107 on a phone, where 0.1 is allowed, when the answer about the rehearsal comes last. `steady-old-orders-page.patch` waits for that answer. It passed 90 of 90 runs.
- `e2e/launch-real.spec.ts` on `s14-s17-joined` is yours. Ours tried the same journeys and is gone.
- GitHub's free plan since 28 December 2026: row 4 of `docs/operations/decisions.md` asks for a paid plan before the first production release. Our own check of the approval no longer needs it. `docs/operations/releasing.md` says what GitHub cannot enforce now.
- **Answered by Eshan on 28 December 2026:** yes to the additions to the shared formats (`d659c1e`, earlier `b9a1695`). The yes to the Worker's entry (earlier `3ba8761`) is not needed any more, because the Worker is gone. Eshan agrees with 33 of the first 36 choices, and stops at none.
- **Later, from Eshan's remarks:** a public reply that says that sales are closed, so that course pages can say it (choice 24, before the public opening). A recorded way back from a licence payment that was confirmed by mistake (choice 34, before `SCHOOL_LICENCES` is switched on).
- **Asked for in the review of pull request 85:** the server now checks that `VISITOR_ADDRESS_HEADER` holds a real address, and leaves out a port after it. If there is none, all visitors share one count and the log says `limits.noVisitorAddress`. It is part of S14 to S17, not of that pull request.
- **From Eshan's final verdict, to decide together later:** after the launch, keep the last `open` that the server read for some minutes, so that one slow moment of the database does not make pages say `noindex`. And look at how the hosting writes an IPv6 address with a port: without brackets it can count as two networks, never more.
- **Asked for in the review of pull request 86, for the next one:** whoever pays for a group takes none of its places, and no subscription is renewed while sales are paused. `20261231170000_buyers_and_pauses.sql` has both. Within an hour after a pause, renewals go on. One that waited for more than 3 days ends, as before. The student is told on the site and by email (`subscriptionEnded`, asked for by Eshan), and can subscribe again. Eshan agreed to the 3 days, to the new kind and to its words in both languages.
- **Tests that could fail by chance:** the check of `staging` at `50ba7c1` was red, because `refunds.test.ts` looked for an email while a run in the background was still writing it. The site was right. Tests now use `run` from `tests/integration/background.ts`, which waits for what a reply left running. With every email slowed by 0.4 seconds, 1,355 of 1,356 integration tests passed at once, and the last one, in `notices.test.ts`, after the same repair. `e2e/every-page.spec.ts` ran out of time three times in the checks of pull request 87: it widened the window, so the wider menu began to load what it links to, and opened the next page in that moment. The browser drops such requests without always saying so, and the network then never seems idle. The test now leaves the page first, and that repair is in pull request 87. On an overloaded computer it hung in about one of eight tries before, and in none of 76 after.
- **Not known:** a page stood still after a click, once each in the checks of pull requests 86 (`e2e/money.spec.ts:82`), 87 (`e2e/operations-real.spec.ts:357`) and 88 (`e2e/catalogue.spec.ts:176`). In 88 the click had arrived and the page opened just after 5 seconds. Packages were being installed on that computer at the same time, which may explain that one only. It never happened in more than 200 tries elsewhere. The checks now repeat a failed browser test once. The run's page on GitHub names every "flaky" test, and the log says whether its page still drew and which clicks reached it. Look at each of them, because a rare fault of the site is not ruled out.
- **From the review of pull request 88, repaired:** a student is told that a pause ended their subscription only if it did. `held_at` is now also cleared once sales are open again, and when the renewal is paid on a page. See `20261231180000_pause_no_longer_holds.sql`.
- **The two "flaky" tests in the last checks of pull request 88, both explained:**
  - `e2e/operations-staff-real.spec.ts:19` sorted a ticket before the page had read it again, and the server rightly refused. With slowed answers it failed in the same way every time. The test now waits for the right version.
  - `e2e/every-page.spec.ts`, `/admin/analytics` in Chinese on a phone, is right, and the page has a small fault: "Files" moves down when the figures arrive after the page was drawn. It moves by 0.15, and 0.1 is allowed. It depends on how fast the figures come: 0.3 seconds later gave the same 0.152 as on Windows, and English moved by 0.139. The page is Eshan's. It could hold the place of the figures, or show "Files" once they are there.
- **From the review of pull request 88, for whoever sets up the emails:** the code holds no words of an email. The template of `subscriptionEnded` at the email company needs the agreed ones, which are `notifications.kind.subscriptionEnded` in both languages.
- **From the review of pull request 88, agreed with Eshan on 28 December 2026.** Page and server belong in the same pull request, because a page refuses a state or a field that it does not know. See `20261231190000_held_and_places.sql`.
  - `GET /managed-refunds/{id}/usage` has `placesTaken`: how many people took a place of a group, and null for every other order. For a group, the figures of all of them are added up, and `watchedPercent` is their share of the video length times the places taken.
  - A subscription whose paid time ended while a pause held its renewal back is `held`, has no `renewsAt` and can be cancelled, which ends it at once. In the last day before that it still says `active`, also without `renewsAt`, because nobody knows the day.
- **From the review of pull request 91.** See `20261231200000_after_a_pause.sql`. Page and server belong together here too.
  - A subscription has no `renewsAt` while a pause holds its payment back, or once its paid time is over. Only the next try after a failed payment is still named then. The page explains a pause, and never says that access goes on until a day that is over.
  - `GET /managed-refunds/{id}/usage` has `deletedAccounts` beside `placesTaken`: how many of these people have deleted their account. Their places still count, but what they used is gone. Agreed with Eshan on 28 December 2026, with the words. The page says it only for 1 or more.
  - Going back to a release from before the state `held`, while `SUBSCRIPTIONS` is on: undo `20261231190000_held_and_places.sql` and the later one too, or switch `SUBSCRIPTIONS` off first. The page before refuses a state it does not know.
- `sources` of access now also has `gift` and `group`. `GET /offer-options` always sends the three switches.

## Set aside

| Part | Waits for |
| --- | --- |
| A real export of the old shop, and reading the shop itself | The client: a redacted file, an app with `read_all_orders`, and Shopify's approval for customer data |
| Online: Brotli, load over several servers, going back, traces, time of a password check, the visitor's address, the largest request | The hosting, on Sukhad's word |
| The release job | The hosting, then secrets on GitHub and minutes for GitHub's computers |
| Restoring the online database | A paid Neon project |
| Real emails, queue, cache, files, videos, payments, a checker for harmful files | An account at each company, in the client's name |
| Words, prices and terms for gifts, groups, licences, subscriptions and referrals | The client and a lawyer |
| The answer of the Education Bureau, seller's details, terms for people under 18 | The client |
| A security review by someone else, real phones, a screen reader, the Chinese reader | People |
| The course and students of the pilot, both agreements, the launch | The client and both partners |
