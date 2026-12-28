# Plan for S14 to S17 together

Asked for by Eshan Jain on 28 December 2026. The rules, requests and formats are in the [agreement](../contracts/s14-s17-launch.md). This page says who builds what, in which order, what is blocked, and how the two halves come together.

## What people can do at the end

- **A Super admin** brings the orders of the former Shopify shop over without opening a door to the wrong person, sees at a glance whether the site is healthy, and takes it from "being built" to a pilot and to everyone, one agreed step at a time.
- **A student who bought in the old shop** finds the course waiting in My Courses, accepts it with their own account, or says that it is not for them.
- **Finance and Admin** see gifts, groups and school licences, once the client has written their terms.
- **A student** can then give a course to one person, or buy places for a group.
- **Both developers** have dated proof for every requirement that can be proven without the client, a device or a company.

## What S17 is

The briefs end at S16. The client's list has one requirement that no stage closes: P07b, "gifts, group places, school licences", which decision 27 puts after the first sale and refund. S17 is read as that. All three stay off until the client's terms exist, so nothing of it can be seen by mistake.

## How we work

1. **One shared start.** The agreement, formats, examples and their tests are one commit on Eshan's computer. It stands on the pages (`31ebf56`) joined with the server (`13fc1bb`), which is what `staging` will hold after pull requests 83 and 84. Sukhad's side takes exactly that commit, or answers with changes in one commit of its own that touches only shared files.
2. **Each side builds everything on its own computer**, in a folder, a branch and ports of its own. One commit for each small working step.
3. **Nothing goes to GitHub.** No push, no branch, no pull request, before Eshan says so. S08 to S13 (pull requests 83 and 84) are merged first, and by others.
4. **Each side tries every stage by itself**, the pages against the stand-in server in `e2e/support/`.
5. **A blocked part stops alone.** It is written down with its reason, and the next one begins.
6. **Work can stop at any moment and go on by itself.** The first lines of the handoff, "Where I am", always say what is finished, what is half done, and what comes next.

Who writes which file is as in [ownership.md](../ownership.md) and in the [plan for S08 to S13](s08-s13-plan.md). No new package is planned on either side.

## The slices

"Read closely" means that the other side reads these commits line by line.

### S14: moving from Shopify

| Web | Server | Proof |
| --- | --- | --- |
| **14.1** Overview: the shop, the connection, the cutoff, the batches, adding a file. Products: which is which course, with what access. | **14.1** File purpose, reading the export, products, checking as a job. **Read closely.** | Checking changes nothing else. A file without a column is refused. Two currencies are never added. |
| **14.2** One batch: its orders by outcome and by what to look at, deciding, checking again, progress, pause and go on | **14.2** Decisions, the hash, importing in steps. **Read closely.** | Stopped in the middle and started again, and run twice: the same orders once. A change after looking is a `CONFLICT`. |
| **14.3** Comparison with explanations, opening, what a reversal would do, reversing, the report | **14.3** Comparison, opening, reversal, report. **Read closely.** | Nothing opens with an unexplained difference. A reversal leaves a course that was bought here. |
| **14.4** "Waiting for you" in My Courses: accept, or "this is not for me" | **14.4** Invitations, accepting, access with the source `former`, erasing and copying a person's data | A parent's email in the file opens nothing. Two people cannot accept one order. |
| | **14.5** The connection: `2026-10` of the Admin API, only reading. **Off** without a key. | Without `read_all_orders` it says `limited`. |

**Ready when W08 passes:** a dry run with a duplicate, a parent as the buyer and an order that fits no product; each is settled, the batch is imported twice, one student is checked, and the batch is taken back without touching what came later.

### S15: hardening

| Web | Server | Proof |
| --- | --- | --- |
| **15.1** Site health: every figure with its limit, alerts, who is told, rehearsals. Open alerts on the Super admin's first page. | **15.1** The figures, alerts, emails, rehearsals (E32) | A missing figure is "not known", never good. A rehearsal reaches the same people. |
| **15.2** Every built page of every workspace in one test: both languages, axe, nine widths, layout shift | **15.2** Security: a written threat model, permissions of every request once more, headers, limits, a search for secrets, known faults of packages | No page is left out of either list, because the lists are made from the routes. |
| **15.3** Pictures: loaded when they are near (E03), and made smaller before they are sent (E04) | **15.3** Load: 50 students for 10 minutes, on two servers at once (E20) | Nothing counted twice. Limits of the figures held. |
| **15.4** Speed as a phone sees it: LCP and layout shift of the public pages and the student's first pages | **15.4** Backup of the database and of files, and getting both back in a separate place (E26) | Counts, permissions, three files and the totals of orders are the same. |
| **15.5** Lists to work through on real devices and with a screen reader, and for the native Chinese reader | **15.5** Going back once by itself, with a lock and a message to both people (E31); traces from checkout to receipt (E28); a company that fails (E24) | One release with a broken check goes back once and then stops. |

### S16: pilot and launch

| Web | Server | Proof |
| --- | --- | --- |
| **16.1** The launch page: stage, scope, checks with proof, what is in the way, agreements, pause | **16.1** Stages, checks, agreements, and closing registration and sales. **Read closely.** | Nobody outside the list can pay during the pilot, by any request. One name cannot agree twice. |
| **16.2** Faults found while trying, students of the pilot | **16.2** Faults, students of the pilot | A blocking fault stops the next stage. |
| **16.3** Releases, the three looks, and the record to print | **16.3** Writing a release down when it goes live, from the job that deploys | The record of an old release does not change when a check changes. |
| **16.4** The script for the client's acceptance, how faults are sorted, guides for each kind of staff in both languages | **16.4** How to release, go back and repair, step by step. Nothing in it is run. | Someone who did not write it can follow it. |

### S17: gifts, group places and school licences

| Web | Server | Proof |
| --- | --- | --- |
| **17.1** "For someone else" on the course page and the form for a gift, own gifts in Purchases, taking one back | **17.1** Quotes, gift orders, invitations, refunds. **Read closely.** | The giver gets no access. A repeated payment message gives one gift. An email without an account gets the same answer. |
| **17.2** Buying places, a group's page: inviting and taking back | **17.2** Places and invitations. **Read closely.** | Two pages inviting at once never pass the number of places. |
| **17.3** For Finance and Admin: every group, a new school licence, confirming a payment, ending | **17.3** Licences, one ledger entry for each course | The ledger has exactly the amounts that were entered. |

### Joining

| Web | Server |
| --- | --- |
| **J.1** The pages on the real server, in both languages, on a phone's width, with a second person who must be refused | **J.1** The migrations on a copy with S04 to S13 data, forwards and back, the handoff |

## The order

14.1 to 14.4, then 15.1, 16.1 to 16.3, 17.1 to 17.3, then 15.2 to 15.5 and 16.4, because the sweep over every page should include the new ones. The server can follow the numbers.

## What waits for someone, and what is built all the same

| Waits for | Who | Until then |
| --- | --- | --- |
| Pull requests 83 and 84 | Both | This branch stands on their content. It is not pushed. |
| A real, redacted export of the old shop, and the shop's address | Client | Built and tried with made-up files in the shape that Shopify describes. The names of the columns are one list, to be confirmed. |
| A key for the shop, with `read_all_orders` and approval for customer data | Client, Shopify | The connection stays off. Files do the same work. |
| How long access from the old shop lasts, and from when | Client | The page asks for each product and suggests nothing. |
| Whether the old shop's privacy policy lets its data move here | Client's lawyer | No real file is sent anywhere. |
| The hosting, a paid Neon project, file storage and Upstash (decisions 5 and 25) | Eshan, client | Load, Brotli (E07), balancing (E23), backups and going back are tried on this computer, and are not evidence for the hosting. |
| Real phones, tablets, Safari and a screen reader | Eshan | Lists to work through are ready. Nothing is ticked for them. |
| A native reader of Chinese (decision 26) | Eshan's reader | A list of every page. |
| The payment company (decision 8) | Client | No real payment. W01 and W09 stay without sandbox evidence. |
| The Education Bureau's answer (decision 31), legal texts (30, 33), proof of ownership (29), tutor agreements | Client, lawyer | Checks on the launch page that nobody has passed |
| Terms of gifts, groups and licences | Client, lawyer | S17 stays off. |
| Which course the pilot has (decision 11) | Client | The launch page has no scope yet. |
| A second person who is independent, for the security review | Client | Sukhad's side does the first one. |

## Every requirement, and where it is

| Requirement | Slice | What still cannot be proven here |
| --- | --- | --- |
| P10, W08 | 14.1 to 14.5 | A rehearsal with the client's own data |
| P07b | 17.1 to 17.3 | A sale, because the terms do not exist |
| E03, E04 | 15.3 | |
| E08 to E13, U01 to U10, R10 | 15.2, 15.4 | Real devices |
| E07, E23 | 15.4, 15.5 server | Needs the hosting |
| E20 | 15.3 server | The size of the hosted database |
| E26 | 15.4 server | A restore of the hosted database and of the file storage |
| E31, E32 | 15.1, 15.5 server | The hosting's own way back |
| E01, E14, E18, E21, E22, E24, E25, E28, E29 | 15.2 to 15.5 server | Whatever needs Upstash or the hosting |
| W01 to W12 without W10 | 16.1, with their proof | W01 and W09 with the payment company |

## Checks before anything is handed over

Each side runs these, and the handoff says the result of each, also when it is bad: formatting rules and lint, types, unit tests, integration tests, the production build, `check:bundle`, the built server's tests, and every browser test in both languages. A check that could not run is named with its reason.
