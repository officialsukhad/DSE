# S08 to S13, pages

## Where I am
- Last finished step: the server as corrected after its review (`13fc1bb`) is joined in, and every check ran on it
- In work: nothing
- Next: merge this after the pull request of the server, both into `staging`
- Blocked, and why: the pages wait for the pull request of the server
- Start again with: branch `feat/s08-s13-pages-final`, in the folder `DSE-s08-s13-final-check` beside `DSE`, with the database `dse_final_e2e` (5442) and Node 24.24.0 from `.tools`
- Agreement: accepted in commit f8af131, taken unchanged, with all eight later changes of the server's side

## What works

| Slice | What | Tried with |
| --- | --- | --- |
| 0.2 | The open points 5 to 10 of the review of pull request 82 | Browser tests with the stand-in |
| 0.3 | Failed emails, `/admin/notifications` | `e2e/operations.spec.ts` with the stand-in |
| 0.4 | Help chat on every page but the checkout, an open test and a game | `e2e/help.spec.ts` with the stand-in |
| 0.5 | Hold to confirm, magnetic link, tilt while dragging, day/week/month calendar, study timer, bar and line chart with a table, "not enough yet" | Gallery, `e2e/controls.spec.ts`, `tests/unit/planning/` |
| 0.6 | The calendar file | `tests/unit/planning/calendar-file.test.ts` |
| 0.7 | Settings for students and tutors, the tutor's My Courses, Support's Help Centre | `e2e/operations.spec.ts` with the stand-in |
| 0.8 | `e2e/support/operations-server.ts`, the stand-in for S08 to S13 | Used by every browser test |
| 8.1 | Study Planner: setup, day/week/month, add, change, finish, move, drag, catch-up, proposal, timer, reminders, calendar file, today on the home page | `e2e/planner.spec.ts` with the stand-in |
| 8.2 | Exam Calendar with days left; exam dates entered, sourced and published by two people | `e2e/exam-dates.spec.ts` with the stand-in |
| 8.3 | Performance, week and month reports, printing, a course's students and figures for its tutor | `e2e/performance.spec.ts` with the stand-in |
| 8.4 | JUPAS Planner: programmes, grades, scores counted by published rules, order of choices, checklist; staff enter, try, compare and publish the data | `e2e/jupas.spec.ts` with the stand-in, `score.test.ts`, `programme-form.test.ts` |
| 8.5 | Certificates, the public check page, achievements, finding and revoking one | `e2e/certificates.spec.ts` with the stand-in |
| 9.1, 9.2 | Community: name and rules, feed, threads, replies, editing, tags, boards, saving, following, muting, blocking, reporting, own decisions and an appeal | `e2e/community.spec.ts` with the stand-in |
| 9.3 | Moderation: queue, decisions, second look, whose account it is, boards and slow mode | `e2e/moderation.spec.ts` with the stand-in |
| 9.4 | Support desk: queues, colleagues, passing on, texts, stars, report; questions for Finance, tutors and a Super admin | `e2e/support-desk.spec.ts` with the stand-in |
| 10.1 | Daily Game: today's set for each subject, hints, saving, an answer from two devices, midnight, result, earlier games | `e2e/daily-game.spec.ts` with the stand-in |
| 10.2 | Daily Game for staff: offering from the bank or a whole import, hints, approving, reserve, calendar of sets, warnings, the course option | `e2e/staff-game.spec.ts` with the stand-in |
| 12.1 | AI Tutor: questions from a subject, lesson, notes or mistake, style and language, sources, rating, flashcards, deleting; off, busy, limit, open test, no source, danger | `e2e/ai-tutor.spec.ts` with the stand-in |
| 12.2 | AI Teaching Assistant: drafts from own lessons and notes, putting questions into the bank | `e2e/ai-staff.spec.ts` with the stand-in |
| 12.3 | AI settings on System Settings: switches, limits, costs, answers to look at | `e2e/ai-staff.spec.ts` with the stand-in |
| 12.4 | The help opens its ticket with `POST /help-chats/ticket` and only what the student ticked | `e2e/help.spec.ts` with the stand-in |
| 13.1 | Students, one student, changing access for one or many with a preview, enrolments, files to take out, Support only for its own tickets | `e2e/learners.spec.ts` with the stand-in |
| 13.2 | Tutors and their courses, moving and copying a course, courses on the home page, content library, video management, Content Digital Notes and Review | `e2e/library.spec.ts` with the stand-in |
| 13.3 | Audit Logs, Permissions, Integrations, all emails, System Settings with holidays and the notice about repairs, `/status` | `e2e/site-admin.spec.ts` with the stand-in |
| 13.4 | Media Library, the menus of the site | `e2e/site-admin.spec.ts` with the stand-in |
| 13.5 | Campaigns with their banners, copying one, banners and the strip on the public pages and the student home, announcements for staff and their page | `e2e/campaigns.spec.ts` with the stand-in |
| 13.6 | Settlement: adding a statement, explained differences, accepting; disputes; reports by day, course and method | `e2e/money.spec.ts` with the stand-in |
| 13.7 | Agreed rules and months for Finance, own months for tutors | `e2e/money.spec.ts` with the stand-in |
| 13.8 | Analytics by area, and the first page of each staff workspace with what waits and its figures | `e2e/analytics.spec.ts` with the stand-in |
| 13.9 | Drawing, studies and display on `/account`; notices and quiet hours; requests about own data; feedback; staff side of requests and feedback, yearly list; notice before a policy changes | `e2e/own-choices.spec.ts` with the stand-in |
| 13.10 | Subscriptions and referrals, off: plans, who has them, start with agreement, cancel in one step, own code | `e2e/offers.spec.ts` with the stand-in |

## Choices to look at

- A link with `?page=` wins in the reader. Turning the page takes `page` out of the address, so that a change of language keeps the place.
- Chinese counts questions with 條 and versions with 第 N 版. The version of a legal text that is still a draft keeps 版本, because it may be no number.
- The help button is in the strip at the top. Only on screens of 1,440 px and wider is it at the bottom right, beside the page, so it never covers anything.
- Accepting a proposal and saving study time have no reply format, so the page reads none.
- The planner shows the revision tasks too. They stay in the Mistake Book as well.
- An exam in the calendar file has a start and no end, because nobody says how long it is.
- The AI pages show 999 and the government hotline 18111 beside an answer about danger. 18111 was looked up in the press releases of info.gov.hk of 27 December 2023 and 4 November 2025. Please check it again before the launch.
- No page of its own is agreed for the drawing, studies and display, so they stand on `/account`.

## What joining showed

Every request that the browser tests make was also checked with the formats that the server's own routes read. These were wrong on the pages and are repaired, in the stand-ins too:

- `POST /game-attempts/{id}/questions/{questionId}/hint`, `POST /game-attempts/{id}/finish`, `POST /managed-feedback/{id}/answer` and `POST /managed-jupas/{id}/check` need `?locale=`. The last answers one item, not a whole comparison.
- Accepting a settlement whose payout differs needs a note. The form now asks for it.
- The planner offered only subjects that a published course has, so a student could not plan for the others, or set up a plan on a new site. It now also offers the subjects that the site starts with, from `src/components/planning/first-subjects.ts`. A test compares that list with the migration.
- The AI Tutor offered only subjects with practice questions. It now takes the subjects of all open courses.
- Access that ends at midnight was shown with the day after its last one.

## Gaps that are left

No side changes these formats alone. None of them stops a journey. The final version settled four others, listed in `S08-S13-server.md` under "Joining both sides".

- No public request lists every subject. A subject that a Super admin adds later is missing in the planner until a course has it, and a hidden one is still offered there.
- 13.9: giving up paid access has no field, so the form asks for it in the message. A refused deletion has no reason, so the page says it in general words.
- 13.5: a visitor's banner does not carry its daily limit. The page shows it 3 times at most in one browser session.
- 13.1: a ticket and an order name their student without an identifier, so neither can link to the student's page.
- 13.2: `GET /content-library` has no filter for what failed, so Content's Review reads the videos and notes and picks them out.
- 13.3: `exportKinds` has no kind for the audit log.
- 9.3: finding the person behind a post is guarded by workspace. The page shows it to a Super admin only.

## Checked, and not checked

Run on 28 December 2026 (Hong Kong time) on both sides joined, on Windows with Postgres 17:

- Lint, types, 6,063 unit tests, the search of the build for server settings, all 1,195 server tests with a real database, the build, and 11 tests of the built server passed. On an empty database, `db:rehearse` ran and undid every migration, and `db:migrate` then ran them for good. `pnpm audit` knew of no fault on the version before.
- Of 465 browser tests, 464 passed in one run: the pages with stand-ins, and the real ones with the server and its database. The last one was new, and left out a step that the page rightly asks for. It passed 3 times after that was corrected.
- A moderator reads the earlier texts and titles of a post on the page of its case. An answer to a dispute that the company did not confirm can only go out again with the same words. Both have a browser test.
- `e2e/operations-real.spec.ts` has the journeys W03, W07, W11, D03 and D04, and one of money and access. In each, a second person is refused. It also opens every page in the menu of all seven workspaces, in both languages.

Not checked:

- **Only stand-ins were used** for AI, video, payment, email and file companies.
- `build:cloudflare`, Safari, Firefox, a real phone and a screen reader.
- The words were written by a developer. Nobody else has read the Chinese yet.
