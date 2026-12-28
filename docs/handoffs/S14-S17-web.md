# S14 to S17, pages

## Where I am
- Last finished step: the pages are finished, and tested together with the server of pull request 86
- In work: nothing
- Next: Sukhad reviews the pull request with the pages
- Blocked, and why: nothing here. Nobody starts on the hosting until Sukhad says so.
- Start again with: `staging` and this pull request. Browser tests use three ports from `E2E_PORT` on. Node 24.24.0.
- Agreement: `docs/contracts/s14-s17-launch.md`, accepted by both sides

## What works

Everything here was tried with stand-ins for the server's answers. `e2e/launch-real.spec.ts` tries the main journeys with the real server and a database: an order of the old shop from the file to My Courses, a gift, places for a group, a school licence, a rehearsed alert, and the start of the pilot's preparation. The shop, the payment company and all people in it are made up.

| Slice | What | Tried with |
| --- | --- | --- |
| 14.1 to 14.4 | Shopify Migration: matching products, a batch from a file, rehearsal, decisions, import, comparison, taking back; the invitation to earlier purchases in My Courses | `e2e/migration.spec.ts` |
| 15.1 | Site health: figures with limits, alerts, who is told, rehearsals; open alerts on the Super admin's first page | `e2e/site-health.spec.ts` |
| 15.2 | Every page in both languages: axe on a phone and a computer, nine widths, nothing that jumps. The list is made from the folders, so a new page fails until it has an address. | `e2e/every-page.spec.ts` |
| 15.3 | Pictures for the site and for questions become WebP in the browser, at most 2,400 px, before they are sent | `smaller-picture.test.ts`, `e2e/site-admin.spec.ts` |
| 15.4 | Time until the largest part shows, on a slow phone | `e2e/speed.spec.ts`, only with `MEASURE_SPEED=1` |
| 15.5 | Lists for real devices, a screen reader and a native reader | `docs/operations/real-device-checks.md`. Nothing on them is done. |
| 16.1 to 16.3 | Pilot and launch: stage, scope, checks with proof, faults, agreements, pause, students of the pilot, releases and the record to print | `e2e/launch.spec.ts` |
| 16.4 | The client's acceptance, how faults are sorted, the guides for staff | `docs/operations/acceptance.md`, `docs/training/`. A test compares the words of the guides with the site. |
| 17.1 to 17.3 | Gifts, places for a group, school licences. Nothing mentions them while they are off. | `e2e/giving.spec.ts` |

## Search engines

The server tells them with `X-Robots-Tag` to stay away from every answer. Only in production, at the stage `open`, it says `all` for pages. So the main layout has no line of its own any more, and private pages keep theirs for good.

`/search` and `/compare` say `noindex, follow`: what they show depends on what a visitor chose, and the courses that they link to are listed themselves. `e2e/listing.spec.ts` checks the lines of 22 pages in both languages. A new public page needs none.

## What the check over every page found

- The footer jumped on almost every page while it loaded. It now starts below the screen.
- On 11 pages, a part that arrived pushed the next ones down. `src/components/states/in-order.tsx` now shows the parts of a page in order while it opens, for at most three seconds.
- No page had an accessibility fault that axe finds, and nothing was too wide.

## What the real server found

- Three forms made a new list of errors at every letter: inviting people to a group, the AI tutor's question, and the form for content. The error came back while someone corrected it, the cursor jumped, and the first press of the button was lost. They keep one list for each try now. `Form` says so in its comment: pass a new object after each submit, and never while rendering.
- A long list for Finance closed again after every explanation of a difference. The changed one is now replaced where it is, with `update` of `useOwnPages`.
- When the server knows of fewer free places than the page, the number now shows at the field.
- The first subjects of a student come from `GET /subjects`, so the page's own copy is gone.
- New fields of the server are shown: the state of a file, what stops a request about data, the record of changes as a file, and links to a student.

## Choices to look at

- S17 is not in the briefs. It was read as P07b.
- Pictures in questions are not loaded late (E03). A student whose connection drops in a test must have them already.
- What a student hands in is never changed, so photos of handwriting stay as they were taken.
- `/courses` and the page of a course are measured and not judged in `speed.spec.ts`, because there the browser has to ask for the courses. With the real server and 46 made-up courses they showed after 0.8 and 0.9 seconds on the same slow phone, five visits of six. One first visit to `/courses` took 3.3 seconds.

## Last full check, 28 December 2026

On Windows with Postgres 17, on both sides joined. The pages and the server's code in it are the same as in the pull requests:

- Lint, types, build and all 6,934 unit tests passed. `check:bundle` found no server setting.
- `test:built`: 29 of 29.
- `test:integration`: 1,353 of 1,354 at once. One in `jobs.test.ts` got `86398s` where it allows 86399 at the least, and passed when the computer was less busy. The test allows more now.
- After the patch for the visitor's address: the 16 files of `test:integration` that touch limits passed again, 651 tests, `limits.test.ts` with 20 among them.
- Browser tests, pages and real server together: 696 passed, 4 failed, 8 skipped (the measurements of speed). The 4 ran out of time while the computer was busy, and passed when they ran again three times each.
- All 53 tests with the real server again, after the patch for the visitor's address: 52 passed. The other one chose a wrong made-up tutor, because all of them have the same name. It finds its own by number now, and passed 12 times.
- The three test files that Sukhad's last patch changes passed.

## Not checked

- The hosting, which is not set up.
- The pilot and the public opening from start to end on the real server. The server's own tests do that.
- A real order export of Shopify, a real payment, real devices, a screen reader and a native reader of Chinese.
- INP, which needs real visitors.

## Before a switch goes on

Both come from the review of pull request 86, and Sukhad's side builds them.

- `GROUP_PLACES`: the server refuses a buyer who invites their own email. The page already has the words for it.
- `SUBSCRIPTIONS`: renewals stop while sales are paused.

## Set aside

What waits for whom is in `docs/operations/s14-s17-plan.md`.
