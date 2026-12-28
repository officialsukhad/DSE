# S08 to S13: the server

**Where I am:** S08, S09, S10, S12 and S13 are finished on both sides, joined and tested. S11 is left out (decision 34). **They come in two pull requests into `staging`:** first the server, with this page, then Eshan's pages. The server passes every check on its own, but its new requests have no page until the second one is merged. Merge the server first, and do not release `staging` between the two.

The pages are described in `S08-S13-web.md`, which comes with them. "Joining both sides" below says what changed in both when they were joined.

The formats and rules are in `docs/contracts/s08-s13-operations.md`. This page only says what is not there.

## S08: planning, figures, JUPAS and certificates

Code: `src/server/planning/`. Migrations: `20261229100000_study_plan.sql`, `20261229110000_performance.sql`, `20261229120000_programmes.sql`. Tests: `planning`, `performance` and `jupas` in `tests/integration/`.

Replies that the agreement does not state:

| Request | Reply |
| --- | --- |
| `POST /study-plan/proposals/{id}/accept` | The study plan. A second time gives the same. |
| `POST /study-sessions`, `DELETE /study-plan/entries/{id}` | 204 |
| `POST /managed-jupas/{id}/check` | One item of a comparison |
| `POST /jupas/comparisons` while no data is published | `NOT_FOUND` |
| A 31st entry on one day | `ACTION_FORBIDDEN` |
| `POST /managed-certificates/{id}/revoke` | The certificate, with its new version |

- An entry of the plan is a row of `app.revision_tasks`. Removing the entry of a revision task only takes its date away.
- Titles in a plan are in the language of the account, because the request has none.
- A page of `GET /managed-jupas/{id}/programmes` takes `q` with one letter or more.
- The daily and weekly reminders are made by the jobs. They come by email only to students who turned that on.
- `app.marked_parts` is the only place where answers are counted. Something new that is marked is added there.

## S09: community and support desk

Code: `src/server/community/` and `src/server/support/cases.ts`. Migrations: `20261230100000_community.sql`, `20261230110000_support_cases.sql`. Tests: `community` and `support-cases` in `tests/integration/`.

| Request | Reply |
| --- | --- |
| `PUT /community/threads/{id}/mine`, `PUT /community/threads/{id}/answer` | The thread |
| `PUT /community/boards/{id}/membership`, `PUT /community/posts/{id}/helpful`, `POST /community/posts/{id}/reports`, `PUT /community/blocks/{authorId}`, `DELETE /community/posts/{id}` | 204 |
| `POST /community/decisions/{id}/appeal` | The decision |
| Writing without a name, or without the newest guidelines | `ACTION_FORBIDDEN` |
| Writing too soon or too much | `RATE_LIMITED`, with the seconds to wait |
| `PUT /tickets/{id}/feedback` | 204 |
| `PUT /managed-boards/{id}` for a course board | The name of the course stays, whatever is sent |

- **The id of an author** is another one for each reader, so that two readers cannot compare. It works in `PUT /community/blocks/{authorId}` for the reader who got it.
- **A post that is gone, or by someone who is blocked,** stays as a gap (`body` and `author` null) only while it has a visible reply below it.
- **The feed without `boardId`** leaves course boards out.
- **Hiding or removing a post** closes its other open cases too, with the same line in their history, so that none of them can bring it back. An appeal goes on. `approve` exists only while the post is held.
- **`GET /community/posts/{id}/history`** also gives `title` for the first post of a thread, so a moderator sees the title that was reported.
- **A moderator who wrote the post** gets `NOT_FOUND` for its case.
- **The history of a ticket** is kept as private notes in both languages, because the ticket has no other place for it.
- **`app.site_settings`** is one row with the opening hours, holidays and switches. Its page comes with S13.

## S10: daily game

Code: `src/server/learning/games.ts`. Migration: `20261230120000_daily_game.sql`. Tests: `daily-game` in `tests/integration/`.

| Request | Reply |
| --- | --- |
| `POST /game-questions`, `POST /game-questions/decisions` | 204 |
| `PUT /game-questions/{id}/hint` | The question. A tutor cannot change the hint after it was approved. |
| `POST /game-attempts` when today's game is finished | `CONFLICT`. Without enough questions `ACTION_FORBIDDEN`, and without the course `NOT_FOUND`. |
| `POST /game-attempts/{id}/questions/{questionId}/hint` without a hint | `NOT_FOUND` |
| `GET /game-sets` | Also for a Super admin. Only an editor changes a set. |

- **A game is an attempt** with `source` `game`. Marking, corrections of an answer key, the Mistake Book and the figures work as for a test. `/attempts` never shows one.
- **The result stays readable** after the access ended. An open game does not.
- **In an import**, `media_id` is the id of the picture, a colon and its description, because every picture needs one: `3f0f8f0e-…: A graph of y = x`. Without the description the row is refused. Both columns come last, in the order `media_id`, `schedule_date`.
- **`schedule_date`** puts the question into the set of that day when it is approved, if there is room.
- **Pictures of a question in the game** can be read by editors and Super admins.

## S12: AI and help chat

Code: `src/server/ai/`, and `openTicketFromChat` in `src/server/support/tickets.ts`. Migration: `20261230130000_assistant.sql`. Tests: `assistant` in `tests/integration/`, `src/server/ai/ai.test.ts`.

To try it: `AI_ALLOWED=true` and `AI_PROVIDER=simulated` in `.env.local`, then `PUT /managed-ai` with the switches on and `monthlyLimitCents` above 0. `SIMULATED_AI` is `answers`, `fails`, `slow` (4 seconds), `locked` or `commands`. Production refuses to start with a stand-in.

| Request | Reply |
| --- | --- |
| `POST /ai-conversations` | 201 and the conversation, in the language of the account. The same `id` and place give it again. Another place is `CONFLICT`. |
| `POST /ai-conversations/{id}/messages` with an `id` that was answered | The same two messages. While it is being answered, `CONFLICT`. |
| The same during a test or game | `ACTION_FORBIDDEN` |
| The same without a message left, or at the month's limit | `RATE_LIMITED`, with the seconds until midnight or the next month in Hong Kong |
| The same when the provider fails, takes over 30 seconds, or failed 5 times in a row | `PROVIDER_UNAVAILABLE` |
| `PUT /ai-messages/{id}/rating`, `DELETE` of a conversation or draft, `POST /managed-ai/reports/{id}/done` | 204 |
| `POST /ai-drafts` | 201 and the draft, `ready` or `failed`. It answers when the draft is done, so the page waits for up to 30 seconds. |
| `POST /ai-drafts/{id}/keep` | The draft. One that was kept is not kept again. |
| `POST /help-chats/ticket` | 201 and the ticket. It needs an `Idempotency-Key`, like `POST /tickets`. |
| `PUT /managed-ai` that turns something on without the server's setting | `ACTION_FORBIDDEN` |

- **Our server recognises danger itself**, before anything is sent anywhere, and also when messages are used up or a test is open. The text and the numbers (999, 18111, 2896 0000) are in `src/server/ai/safety.ts`. A person who knows this work has to check them before the AI is ever on.
- **Only text goes to a provider:** the question, the name of the place, for a mistake the text of the question without its answer, and up to 12 pieces of lessons that are open to the student. No history goes along, so each question stands alone.
- **A PDF is not read.** Only its title is searched and sent, because reading one needs a new package. Transcripts of videos are read.
- **`rating` is counted** in `ratedWrong` for ever. The words go with the conversation.

## S13: running the site

### Learners and access

Code: `src/server/operations/learners.ts`, `exports.ts`. Migration: `20261230140000_learners.sql`. Tests: `learners`.

- **Access from an order is extended in place.** A transfer ends it there and makes a second one for the other account, tied to the same order, so a refund ends both.
- **A transfer is for one learner at a time.** More is `VALIDATION_FAILED` on `learnerIds`.
- **`endsOn`** is the last day, until midnight in Hong Kong.
- **A blocked person** gets `SIGN_IN_FAILED`, as for a wrong password. Accounts of staff cannot be blocked here.
- **The same preview sent again** gives the same count and changes nothing.
- **Whoever gave their access away** cannot ask for the refund on the page any more. Staff can start it.
- `POST /learners/{id}/notes` answers 201 with the learner, and `POST /exports` with the file.

### Tutors, courses, records and settings

Code: `src/server/operations/courses.ts`, `site.ts`, `integrations.ts`, `src/server/http/read-only.ts`. Migrations: `20261230150000_tutors_and_courses.sql`, `20261230160000_site_records.sql`. Tests: `running-the-site`.

- **`app.course_owners`** says who had a course since when. Earnings are worked out from it.
- **A copy of a course** has its documents, tests and tasks as they were in their finished versions, each as version 1 of a new one. **Videos are left out,** because each belongs to one course at the video company.
- **`profileId`** is the one profile that all courses of the tutor name. Nothing else ties a profile to an account.
- **`GET /video-usage`** gives null for storage, traffic and cost. Bunny tells those only to the key of the whole account, which this server does not have.
- **While `maintenance` is `readOnly`,** `apiRoute` refuses writes. What still works is the list in `read-only.ts`. Registration does not, signing in does. Pictures can still be sent, because work that was begun may need one.
- **`POST /integrations/{key}/check`** answers with the integration. Real companies are also tried by the jobs, at most once an hour.
- **`GET /status`** treats a stand-in as working, and what has no settings as `unknown`. If the database is down it still answers, with `website` `down`.

### Preferences, notices, emails and announcements

Code: `src/server/operations/preferences.ts`, `announcements.ts`. Migration: `20261230170000_notices_and_emails.sql`. Tests: `notices`.

- **Turning a group off** drops the notice before it is saved. Notices about orders, money, tickets and access cannot be turned off.
- **Quiet hours hold emails, never notices.** Emails about orders, refunds, tickets and codes are not held.
- **Marketing follows the newest consent alone,** and it is looked at again just before the email goes out.
- **An email about an announcement** has its title and a link, not its words.
- **The email provider's templates** for `announcement`, `policyChange`, `dataRequestAnswered` and `communityReply` have to be written before launch.

### Pictures, menus, campaigns and banners

Code: `src/server/files/picture.ts`, `src/server/operations/media.ts`, `src/server/campaigns/`. Migration: `20261230180000_campaigns.sql`. Tests: `campaigns`, `files`, `tests/unit/files/picture.test.ts`.

- **Every picture that anyone sends** loses its hidden details before it is kept: place, time, camera, names, smaller pictures inside, and whatever follows its end. Only the direction and the colours stay. The length does not change. A picture that is not whole is refused as `unreadable`.
- **The address of a site picture** is `/api/v1/site-media/{id}/picture`. Anyone gets it while a banner that runs now shows it. A browser may keep it for one hour.
- **A campaign's state** follows from its times. No job starts or ends one.
- **`showId`** carries the banner, the time and our signature, so asking for banners saves nothing. It works for one day.
- **After 8 days** nobody can see who pressed a banner. The orders that followed stay counted.
- **`POST /banner-events`** needs no `Idempotency-Key`, because `showId` already does that.

### Settlement, disputes, reports and earnings

- **A lost dispute** ends the access and writes one new line, `dispute`, to the ledger, in one transaction. The company's message can now carry a reason and a last day for the answer. Losses from before this change get their line when the migration runs.
- **An answer to a dispute** is saved first, sent after the transaction, and marked as sent after that. If the company's reply is lost, the dispute still says that nothing was sent, and the same words send it again under the same name, by anyone in Finance. Other words are a `CONFLICT` until then, because the company keeps the first ones. `triedWords` says what was sent.
- **A refund that fails after its payment's dispute was lost** gets a second `dispute` line for its amount, because the payer has that money too. If the company later says that it was paid after all, that is kept as a contradiction and changes nothing.
- **A statement** is a CSV file with the agreed first row. It is refused as a whole if one line is wrong. The same content twice is the first settlement, also in another file. No line of the ledger can belong to two statements.
- **Money by course** (`app.money_parts`) is the only place that shares money out. The report, the exported file and the earnings all read it. A test compares it with the ledger.
- **Prices for sharing out a bundle** are kept from now on when an order is made. For orders from before this change, the migration uses the prices of today.
- **Earnings** are worked out at each request and saved only at the approval. Nobody can approve their own.
- **Only the stand-in was tried.** A real company has its own form of statement and of answers to disputes. Both get one translation, in `src/server/finance/statement.ts` and in the company's file.

### Figures of the site

- `GET /analytics` gives Admin every area, and Marketing and Support only their own. The figures of each area are listed in `app.area_figures`.
- The days before, for `before`, are as many days as were asked for, just before them.
- A course that 1 to 4 students bought in these days has null for `sold` and `revenueCents`.
- `openTickets` is the number open at this moment. It has no days and nothing to compare with.
- Showings of banners are forgotten after a few days, so their number is now also kept for each day.

### Feedback and changes of the legal texts

- **Feedback**: Content staff see mistakes and suggestions, Support also problems, and only a Super admin single ratings. A tutor sees the mistakes of their own courses, without names. A rating needs a course that the student has or had, and only their newest one counts. `POST /feedback` is also recognised by its `id`.
- **`POST /policy-changes`** answers 204. It is refused under 14 days, and when 70 emails a day cannot reach everybody before the start. After that nobody can put other words or an earlier day into the announced version. A later day is allowed. Saving the words that are public now takes the announcement back.

### Copies and deletion of a person's data

- **A copy** is made by the jobs and kept in the private storage under `copies/` for 7 days. Only the person opens it, right after the password. It has staff's notes about the person, but never names a member of staff or another student.
- **Deletion** empties the account and keeps its row (`deleted-<id>@account.invalid`), because orders and the audit list point to it. `app.blocks_deletion` says what stands in the way. If the person gives up a course that still runs, staff end that access first.
- Deleted: the learning, the written work, notes, chats, tickets, feedback and files. Posts lose their words and leave their gap. Orders stay for 7 years.
- **A new table about a person** needs a line in `app.erase_person` and in `app.personal_copy`. The test "knows every table that names a person" fails until someone decided about it.
- **What else the person had asked for** is `withdrawn`, and a copy that was being made is removed. Previews of access that name the person go too.
- **The email `accountDeleted`** goes to the old address once. If it fails, nobody can send it again, because the address is gone. Brevo needs a template for it.
- **Not covered:** backups of the database, and what the email, payment and video companies keep. Staff have to ask those companies.
- **Refused requests** are to be kept for 4 years. Nothing removes them after that yet.

### Subscriptions and referrals

- **Both are off** unless `SUBSCRIPTIONS` or `REFERRALS` is `true`, and production has no payment company that could renew. While one is off, its requests answer `FEATURE_UNAVAILABLE`, nothing is charged, and a friend's code is worth nothing.
- **Each period is an ordinary order** with its own payment and receipt. So refunds, disputes, the ledger, reports and earnings needed nothing new. The price is shared out among the courses by what they cost alone.
- **A renewal** is saved first and then asked for, always under the same payment, so a repeated wake-up charges once. The payment company has a new method for it, `chargeAgain`, and `createPage` gets `renews`. **The page of a real company has to ask the student to agree to later charges.**
- **Nobody who is blocked is charged.** If they are let in again within 3 days after the paid time, the renewal goes on. Otherwise the subscription ends.
- **A renewal order** can wait for its money while the student buys something else. For that, the rule "one unpaid order for each student" leaves renewals out.
- **A student's referral code** is typed where a coupon goes. The agreement has no other field for it.
- The amounts and times are made up: `friendCents` and `rewardCents` in `src/server/commerce/rules.ts`, and the days in the migration.

## Joining both sides

Git found one conflict, in `docs/contracts/s08-s13-operations.md`. The version that is kept has all of Eshan's text and the server's additions. All other faults were found by comparing requests and by using the pages against the real server.

**Faults that only joining could show, all corrected:**

1. Finishing a daily game, its hint, answering feedback and trying a JUPAS rule were sent without `locale`, so the server refused them. The stand-ins accepted them, and now refuse them too.
2. Trying a JUPAS rule expected a whole comparison. The server sends one item of it, now `checkProgrammeResponseSchema`.
3. A choice that may stay empty chose itself when it had only one option. Finance could not save a rule for all courses of a tutor. This is in `src/components/operations/action.tsx`, so it is corrected everywhere.
4. Accepting a settlement whose payout differs needs a note, and the form now asks for one.
5. The planner offered only subjects that a public course has, and the AI tutor only those with practice questions.
6. Access that ends at midnight was shown with the day after its last one.
7. After five failed answers the AI rests for 5 minutes. `app.ai_paused_until` read the clock twice, so now and then it still said "busy" when the pause was over. A test now asks 20,000 times.

**Gaps that are settled:**

| Gap | Now |
| --- | --- |
| Approving a question of the daily game without reading its answers | `GET /game-questions/{id}` gives the whole question in both languages, with its pictures, to whoever prepares or approves the game |
| A tutor's month while the fees of a payment are not known | `feesKnown` on an earning. While it is false, the month cannot be approved |
| Finance could not choose a tutor for a rule | `GET /managed-tutors` also for `earning.approve` |
| Marketing could not see the pictures for a banner | `GET /site-media` also for `campaign.manage`. Marketing cannot add or change pictures |
| Courses chosen for the home page were not shown | The home page shows them, and the newest ones while nobody has chosen any |
| `sold` and `revenueCents` can be null | "Fewer than 5" |

**What differs from Eshan's joined version `cb3075f`.** Eshan's side should read these page files: `banner-form.tsx`, `game-page.tsx` (the hint comes in the language of the question), `game-questions.tsx`, `programme-editor.tsx`, `earnings-pages.tsx`, `action.tsx`, their words in both languages, and the stand-ins in `e2e/support/`. The shared formats that changed are `daily-game.ts`, `jupas.ts` and `earningSchema`.

**Tests:** `e2e/operations-real.spec.ts` has the six long journeys against the real server, and opens every page in the menus of all seven workspaces in both languages. `e2e/operations-staff-real.spec.ts` has four smaller ones: a ticket from the help with its rating, a tutor's share, JUPAS data, and feedback with a data request. The helpers `expectAccessible` and `expectFits` now wait until the page has its title. Before, a slow page could be checked half finished, and three tests failed by chance. All page checks use these helpers now.

**Open when this was written.** The server for all but the copy's files, the account behind a post and the banner's day was added later, see `leftover-server-work.md`:

- Giving up paid access has no field in a deletion request, and a refused deletion does not name its reason. Both are said in the words of the request and the answer.
- The list of copies of a person's data names files only.
- The audit log cannot be exported.
- An order or ticket names its student without a link to the student's page.
- `GET /content-library` has no filter for items that failed.
- Only a Super admin can find the account behind a post.
- A banner shows at most 3 times in a visit, counted in the browser. There is no limit for a day.
- No public request lists every subject. The planner knows the 12 that the site starts with from `src/components/planning/first-subjects.ts`. One that a Super admin adds later is missing there until a course has it.

## What was tested

On 27 December 2026, on Linux with Postgres 16, on the joined code of both sides:

- `lint`, `typecheck` and 6,061 unit tests.
- 1,195 tests with a real database, after the review of pull request 83 added six.
- 415 browser tests of the pages with stand-ins, and 49 against the real server and a fresh database.
- `build`, `check:bundle` and `test:built` (11 tests).
- `db:rehearse` on a database that stands at today's `staging`: all 18 new migrations work and can be undone. They were then applied.
- `pnpm audit --prod`: nothing known.

**Only tried with a stand-in:** the payment company (also disputes, statements and renewals), the AI, videos, private storage, and emails.

The same version passed on Windows with Postgres 17, on Eshan's computer: 6,061 unit tests, 1,187 of 1,189 server tests and 464 browser tests. The other two set a time by the database's clock, which was 5 milliseconds ahead of the server's there. All tests of that kind, in 6 files, now leave a second. The server tests then passed with the two clocks 50 milliseconds apart, in either direction.

**Not tried:** a real hosting or Neon account, and many people at once.

## How fast it is

Measured once on the build machine, with made-up data: 200 students, 8,000 posts, 5,000 paid orders and 201,000 test answers over a year.

- Every page of students answers in under 60 ms, and lists for staff in under 20 ms.
- The finance report of a year takes 85 ms.
- The figures of a year take 1 second for the overview and for learning, and most of that is the answers. The database stops a request after 5 seconds, so with several thousand active students the longest range needs a table of active days.

## Faults of S05 to S07 that are fixed here

- **Captions** that the video company refused no longer hold up those of other videos. They are tried again after the others.
- **Characters that the database cannot keep**, in any request, are now `VALIDATION_FAILED` and no longer a server error. No shared file changed for it.
- **A file that is too large** no longer leaves a piece behind on Windows. This was not tried on Windows.
- **A correction** now ends, however many parts a person marked.
- Two tests compared the database's clock with the server's, and could fail by chance.

## Eight changes of shared files

They are in one commit of their own, `c3e8fce`. The commit also touches three files of the pages, only so that everything compiles: the list of notifications and the words in both languages.

1. **Reminders of the study plan by email**, for students who turn that on. They count towards the 70 emails a day that go to many people. An email about a day that is over is not sent. Brevo needs templates for `planToday` and `planWeek`.
2. **`DELETE /managed-jupas/{id}/programmes/{code}?revision=`** takes a programme out of a draft.
3. **The notice `accessChanged`** with `change` (`given`, `extended`, `ended`) and the title of the course.
4. **`GET /courses?sort=featured`** gives the courses chosen for the home page, in their order. It is not in `courseSorts`, so the menu of the catalogue does not show it.
5. **The kind `dispute`** for lines of the ledger on the page of an order.
6. **`sold` and `revenueCents` can be null** in the figures of courses: 1 to 4 people bought it.
7. **`media_id` and `schedule_date`** are named when an import has a problem in them.
8. **`feedback` on a ticket** gives the student their own rating back.

## Choices to review

Sukhad asked not to be asked about choices that can be changed later. These are the ones we made.

1. A proposal can be accepted for one hour.
2. Without a weekly goal, the plan adds one session a week for each subject, besides what has a reason of its own.
3. A topic below 70% is suggested for practice.
4. The certificate check allows 300 codes an hour from one network.
5. Three reports by different people hide a post. Reports by people with a limit do not count.
6. "Limit" and "suspend" leave the case open, because the post still needs a decision.
7. A person is offered the least busy colleague first when they hand over a ticket.
8. A ticket's first queue follows its topic: payment and refund go to `payments`, access to `access`, the rest to `general`.
9. A question to someone else ends when the ticket is closed.
10. The first rating of a ticket can be sent at any time after an answer, and changed for 14 days.
11. A day of the game counts for a streak when the student finished it with at least one answer, also if midnight finished it.
12. A set of six becomes one of five when only five questions are left.
13. A hint is refused when it has the right option or the right number in it.
14. An answer uses transcripts and titles only, until the text of PDFs is read.
15. A question to the AI tutor stands alone. Earlier messages of the conversation are not sent.
16. A copy of a course takes everything but videos along.
17. While the site is only to read, nobody can register.
18. At the start, only announcements also come by email. Reminders can be turned on. Learning is on the site only.
19. Withdrawing an announcement that is only scheduled makes it a draft again. A sent one disappears for everyone.
20. Marketing sees all announcements to students, but not those for staff or for the students of one course.
21. An announcement by email is refused when it would write to more people than one day's room for such emails: 70 of the 280 a day.
22. A scheduled announcement of a tutor who no longer has the course becomes a draft.
23. A campaign can be without an end, and then runs until someone ends it. A start in the past means now.
24. The orders of a campaign are those after a press, and those with its coupon while it runs.
25. Content staff can add and change banners of a campaign that runs. Only Marketing and Super admins see the campaign itself.
26. A banner cannot move to another campaign.
27. A lost dispute takes all that is left of the payment, unless a refund of a part is already on its way.
28. The finance report and settlement are in HK dollars only. A payment in another currency is not in them.
29. A tutor bears a later refund by the rule of the day of the sale.
30. A settlement whose payout differs from the statement's own lines needs a note, also when every line was explained.
31. Money that belongs to no course, such as a second payment, is "other", also when it is paid back.
32. The figure `waitlist` counts who joined in these days and is still waiting. Whoever left the list is not in it.
33. `testsFinished` counts tests of a course only, without practice, mistakes and the daily game.
34. Tickets, essays, notes and chats are deleted with the account, not made anonymous.
35. Staff cannot delete an account while paid access runs, also when the person gives it up. They end the access first, so that both steps are on record.
36. An item of the yearly list that somebody keeps comes back after a year.
37. A renewal is charged one day before the paid time ends. A failed one is tried on the next two days, and then the subscription ends.
38. Nothing is charged for a period more than 3 days after the last one ended.
39. `POST /subscriptions/{id}/cancel` accepts an old `version`, because cancelling is never refused. Money that was already on its way still gives its period.
40. A refund, a lost dispute, or staff taking or moving a course of the newest period ends the subscription.
41. A subscription can have a course that the student already bought.
42. A friend gets HK$50 off a first order. The student gets a coupon of HK$50 for a year, 14 days later, if the money did not go back.
43. Finance can read the list of tutors, with what that page shows, and Marketing the pictures of the site. Neither can change them.
44. A tutor's month waits while a fee that the rule takes off first is in no accepted statement.
