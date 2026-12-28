# Leftover server work

## Where I am

- **Last finished step:** everything that the server side still owed from S01 to S13 and that needs no client, account or money.
- **In work:** nothing.
- **Next:** Eshan says yes or no to the commit under "Needs Eshan's yes". Then this goes into the server's pull request of S14 to S17, only when Sukhad says so.
- **To start again:** branch `claude/project-thread-g56g44`. It stands on the server of S14 to S17, `ac688db`. Nothing of it is on GitHub. Its copy is `leftover-server-work.bundle`.

No package was added.

## What was already closed

Read in the code before anything was built: faults 2 to 5 of the review of pull request 81, both tests that compared two clocks, closing an account, the copy of one person's data, and hidden details in pictures. All came with S08 to S13.

## What was built

| Subject | What it does | Code |
| --- | --- | --- |
| Database commands online | `db:bootstrap`, `db:rehearse` and `db:migrate` take `--hosted`. They ask for the address, show where it leads, and need a yes. The first makes only roles that are missing, with new passwords in `.env.hosted`, which git ignores. It never changes a password, and stops if a role has too many rights. | `scripts/db/`, `docs/operations/online-database.md` |
| A staff member's second step online | `staff:reset-second-step … --hosted` | `scripts/staff.ts` |
| An answer to a dispute that the payment company refuses | The words are free again and the page gets `VALIDATION_FAILED`. Before, they stayed locked. | `src/server/finance/disputes.ts`, `20261231140000_leftovers.sql` |
| A copy of personal data that a stopped server left behind | It is removed 10 minutes after the last try. | `20261231140000_leftovers.sql` |
| Small gaps between pages and server | See "Needs Eshan's yes" | `20261231150000_small_gaps.sql` |
| Privacy steps and the Hong Kong checklist | Say what the site does now | `docs/operations/` |

## Needs Eshan's yes

It is a commit of its own, so it can be left out.

**`d659c1e`, additions to the shared formats.** Every new field is optional and nothing was renamed or removed, so the pages work as they are. Eshan's pages at `889b1bb` join without a conflict and pass the type check.

| Request | New |
| --- | --- |
| `POST /exports` | The kind `auditLog`, for a Super admin |
| `POST /data-requests` | `givesUpAccess`, only for `deletion` |
| `GET /managed-data-requests/{id}` | `givesUpAccess`, and `blockedBy`: what still stands in the way of a deletion |
| `GET /retention` | The kind `oldDataRequest`, 4 years after a request ended |
| `GET /managed-orders`, `GET /managed-tickets/{id}` | `id` of the student, for a link to the learner's page |
| `GET /content-library` | The filter `state` |
| `GET /subjects?locale=` | New: every subject that is not hidden. It can replace `src/components/planning/first-subjects.ts`. |

It adds two words to each language file, because the type check asks for them. Please check them: `exports.kinds.auditLog` is 更改記錄 and `kept.oldDataRequest` is 舊資料要求.

## Choices to review

1. Whoever gives up paid access says so in the request. Staff still end the access first, as a change with a reason. The server does not end it by itself.
2. In the file with the record of changes, choosing a course gives the changes of that course itself, not those of its orders or lessons.
3. The passwords of a new online database are written to a file on the computer of whoever runs the command. They are never shown. Delete the file once they are in the hosting and GitHub.
4. An old request about personal data goes only when a Super admin says so, like everything on the yearly list.

## What was tested

On 28 December 2026, on Linux with Postgres 17.12, with made-up data:

- `lint`, `typecheck` and 6,167 unit tests.
- 1,353 tests with a real database. The server of S14 to S17 before this work also passed there, 1,344 of 1,344. It had been tried on Postgres 16 only.
- The version before passes the same 1,344 tests with both new migrations. So they carry the line that lets a bad release go back.
- `build`, `check:bundle`, `test:built` (21 tests) and `pnpm audit --prod`: all pass.
- 49 browser tests against the real server and a fresh database, and 415 of the pages with stand-ins. One of the 415 failed once in the full run and then passed 20 times: `planner.spec.ts:106`. Probably the test alone: it changes the entry on its stand-in while the page may still be loading the entries again after "saved". It is Eshan's file, so it was left.
- The online commands, from an empty database to the first Super admin and a reset second step, against a local Postgres that takes encrypted connections only and whose owner is no superuser, as at Neon. A wrong login, a certificate that nobody vouches for, a role with too many rights and a missing yes are all refused.
- Joined with Eshan's pages at `889b1bb`: no conflict, the type check and the unit tests pass. The browser tests were not run on the joined code.

**Not tried:** the hosting, a real Neon or payment account.

## Left on purpose

| Subject | Why |
| --- | --- |
| A banner's limit of 3 a day for visitors | The browser counts it. The agreement allows the server to keep nothing about a visitor. |
| The account behind a post, only for a Super admin | Agreed so |
| Files in the copy of a person's data, by name only | Agreed so |
| A table of active days for the figures of a year | Only needed with several thousand active students |

## Waits for others

| For | Subject |
| --- | --- |
| Client | When the 7 refund days start, refunds when a course is cancelled, the seller's legal details, who leads when data leaks, whether staff answer and mark, AI, gifts and subscriptions, legal advice on students under 18, the Education Bureau and the business registration |
| Sukhad and the client | Accounts: Neon, the hosting, Brevo, Upstash, file storage, Bunny, a file checker, a payment company. Then the first real run of the commands above, and a real restore. |
| Sukhad | The secrets and variables for the release job, the export of the old Shopify shop |
| Eshan | Points 5 to 10 of the review of pull request 82, the pages for S14 to S17, showing the new fields above, and staff who open a link to one article and must sign in land on the list |
| People | The Chinese reader, real phones, a screen reader, a security review by someone independent |
