# Plan for S08 to S13 together

Asked for by Eshan Jain on 27 December 2026. The rules, requests and formats are in the [agreement](../contracts/s08-s13-operations.md). This page says who builds what, in which order, what can start before Sukhad has answered, what is blocked, and how the two halves come together in one pull request.

## What people can do at the end

- **A student** plans a week around exams and deadlines, sees honest figures of their own work, compares JUPAS programmes from dated sources, gets a certificate, talks with other students under a chosen name, plays a daily game, gets help from a chat that always leads to a person, and decides what they are told and what is kept about them.
- **A tutor** sees how a course goes, writes to its students, offers questions for the game, sees what they earned once rules exist, and can ask for AI drafts once AI is on.
- **Support, Finance, Marketing, Content and a Super admin** each have a whole workspace, with nothing from another one.
- **A visitor** can check a certificate, read the status page and see notices of policy changes. They never see a post or anything about a learner.
- **Every workspace works for the person who holds it**, without a role switcher.

**S11, live teaching, is not built.** The client dropped live classes on 27 December 2026 (decision 34, [record 0015](../architecture/decisions/0015-no-live-classes.md)). The stage numbers stay, so the order is S08, S09, S10, S12, S13. If the client changes their mind, it needs a new agreement, a video call company and a new privacy check.

## How we work

1. **One shared start.** The agreement, its formats and its examples are in the shared start with Sukhad's changes, `f8af131`. Both branches start from it.
2. **Each side builds everything on its own computer**, on its own branch: `feat/s08-s13-pages` and `feat/s08-s13-server`. One commit for each small working step.
3. **No pull request and no merge** before Eshan gives the command after S13. Then there is **one pull request for both sides together**. See "One pull request".
4. **Nothing is pushed and no file is passed between the sides before the end.** Eshan wants one file, after S13. Sukhad wants nothing on GitHub before then. Each side commits on its own computer, and keeps its own backup there after every stage.
5. **Each side tries every stage by itself**, the pages against the stand-in server. Both sides meet for the first time after S13, so joining them is a step of its own and will find faults. See "One pull request".
6. **A blocked part stops alone.** It is written down with its reason, and the next part that is not blocked begins.
7. **Work can stop at any moment and go on by itself.** See "Stopping and going on".

### Changing the agreement on the way

As in S05 to S07: both developers say yes in writing, the one who asked makes **one commit that touches only shared files**, and the other brings in exactly that commit with `git cherry-pick`. Shared files are `src/contracts/`, `docs/contracts/`, `tests/support/*-examples.ts` and `tests/unit/contracts/`.

### Who writes shared files

| File | Writer |
| --- | --- |
| `src/contracts/`, `docs/contracts/`, the shared examples and their tests | Nobody, except as above |
| `.env.example`, `src/server/env.ts`, `wrangler.jsonc`, `next.config.ts`, `CLAUDE.md`, `README.md` | Sukhad |
| `src/server/identity/permissions.ts` and `tests/support/test-users.ts` | In the shared start. After that, only as above. |
| `package.json` and the lockfile | No new package is planned on either side. Anything else, ask first. |
| `docs/product/requirements.md`, `docs/operations/decisions.md` | Eshan, at the end, for both sides |
| Everything else | As in [ownership.md](../ownership.md) |

## The order of work

**The agreement is accepted.** Sukhad's changes are commit `f8af13121eb7efbff067b13cde7cb9650d24542d`, directly after `0ee2d4a`. Both sides build on exactly that commit, and **red is open**. The groups now only give the order.

| Group | Meaning | What is in it |
| --- | --- | --- |
| **Green** | Uses only what is on `staging`, or needs no server. Sukhad's answer cannot change it. | All of slice 0, below |
| **Amber** | Pages on the proposed formats, against the stand-in server. A change to a format costs small repairs. | Web 8.1, 8.2, 8.3, 8.5, 9.1, 9.2, 9.4, 10.1, 12.1, 13.3, 13.4, 13.9 without data deletion |
| **Red** | Waited for Sukhad's yes, which is here. | Web 8.4, 9.3, 10.2, 12.2, 12.3, 13.1, 13.2, 13.5, 13.6, 13.7, 13.8, 13.10, and data deletion in 13.9 |

**The order:** all green, then amber from the top. Then red, in the order of the stages, and 13.10 last. Read each reply in one place for each area, and give the components small props of their own.

### Gaps to settle when both sides are joined

Sukhad's commit is taken exactly as it is, because a change on one side alone would break the joining. No side changes these formats alone. If one has to change, it is one shared commit that both developers agree to.

| Part | Gap | Until then |
| --- | --- | --- |
| 13.7 | An earning cannot say "fees not known yet". The agreement says that they are unknown until a statement is accepted. Only the finance report can say it. | Show the sums as they come. Never add a sum or rule of our own. Offer only the actions that the server names. |
| 13.9 | Giving up paid access has no field of its own: the person writes it in the request's message. When deleting is refused, no field says why. | The form for deleting asks people who still have paid access to write in the message that they give it up. Staff read that message before they delete. Say a refusal in general words. |
| 13.5 | A visitor's banner does not carry the daily limit of its campaign. | The page shows one banner at most 3 times in one browser session. |

### Slice 0: green

| Part | Build | From |
| --- | --- | --- |
| **0.1** | A separate working copy, database and port, so that nothing of Eshan's running site is touched | New |
| **0.2** | The six open points of the review of pull request 82: a link to a page of a document wins over the place that was open; the approver sees a task's instructions, attempts, shuffling and who marks; a question's pictures survive saving during an upload and moving options; extra time shown to the second; more than 20 topics are no longer cut in silence; one way of writing 題 and 版本 in Chinese | Review by Sukhad |
| **0.3** | Super admin's Notifications page: emails that failed, and sending one again. `GET /failed-emails` exists since S04, and no page uses it. | P30b |
| **0.4** | The chat launcher: six topics in both languages, help articles from `GET /faqs`, and a ticket with `POST /tickets`. Not on the exam page, checkout or the player in full screen. It says that the answers are prepared. | P25c, W07 |
| **0.5** | Shared parts, each in the gallery with keyboard and reduced motion: hold to confirm (U02), magnetic button (U03), velocity tilt (U09), a calendar grid for day, week and month, a focus timer, a bar and a line chart with a table beside them, and a figure that can say "not enough yet" | U02, U03, U09, P19, P20a |
| **0.6** | The calendar file as a pure function with tests: Hong Kong time, long lines, commas and Chinese text | P19 |
| **0.7** | Settings pages for students and tutors that lead to the account pages that exist. The tutor's My Courses from `GET /managed-courses`. Support's Help Centre from `GET /faqs`. | P30a, R03, R07 |
| **0.8** | The skeleton of the stand-in server for S08 to S13, checking every request and reply against the shared schemas. It is amber, but everything after it needs it. | New |

## The slices

"Read closely" means that the other side reads these commits line by line.

### S08: planning, figures, JUPAS, certificates

| Web | Server | Proof |
| --- | --- | --- |
| **8.1** Planner: first setup, day, week and month, add, change, finish, move with a menu or by dragging (U09), catch-up, a proposal with what does not fit, timer, reminders, calendar file. The Mistake Book's revision tasks open here. Today's plan on the student's home page. | **8.1** Plan, entries, proposals, revision tasks joined to entries, study time, reminders. **Read closely.** | Working it out again keeps what the student moved. Accepting twice adds nothing. Two reads after 18:30 give one reminder. |
| **8.2** Exam calendar with a countdown in days. For staff: exam dates, their source, review and publishing. | **8.2** Exam dates and releases | Nobody publishes what they entered. Without a release the page has no dates and links to the official site. |
| **8.3** Performance, weekly summary, monthly report, printing. For tutors: students and performance of a course. The week on the student's home page. | **8.3** Figures and frozen periods, a course's figures. **Read closely.** | Nine answers say "not enough", ten show a share. A tutor of another course gets `NOT_FOUND`. A finished month is the same after a correction. |
| **8.4** JUPAS: search, programme, scenarios, 20 choices in order, comparison, checklist. For staff: programmes, the rule editor, trying a rule. | **8.4** Programmes, engine, releases. **Read closely.** | The worked example gives 22.05 on both sides. A programme without a rule shows no score. Year, number and source are on every result. |
| **8.5** Certificates, a page to print, the public check page, achievements. For a Super admin: find and revoke. | **8.5** Issuing, checking, revoking, achievements | One lesson missing gives none. A revoked one says so on the check page. |

**Ready when W11 passes:** goals become a plan, one entry is finished, one is missed and moved, the plan is worked out again, and what the student moved is still there.

### S09: community and support

| Web | Server | Proof |
| --- | --- | --- |
| **9.1** Choosing a name and accepting the rules, the feed, a thread with its replies, writing, editing, earlier texts, search, tags | **9.1** Profiles, boards, threads, replies, holding, limits, search. **Read closely.** | A visitor, a student without access and a blocked person get nothing of a course board by a direct address. HTML stays text. A parent from another thread is refused. |
| **9.2** Subject boards, groups, course boards, saved, followed, muted, blocked, reporting, an answer that helped, own decisions and an appeal | **9.2** Membership, saves, follows, blocks, reports, notices | Blocking works in both directions. One unread notice for each thread. |
| **9.3** The moderators' queue, decisions, appeals, boards and slow mode | **9.3** Cases, decisions, appeals, audit. **Read closely.** | A hidden post is gone from the list, search, counts and every kept copy at the next read. Nobody decides on their own post or their own decision. |
| **9.4** Support desk: queues, priority, giving to a colleague, passing on, templates, satisfaction, report. Escalations for Finance, tutors and a Super admin. The student's stars. | **9.4** Cases beside tickets, opening hours, templates, escalations, report | A private note is in no reply to the student. Finance sees only the question. Minutes count opening hours over a weekend. |

**Ready when D04 passes** on the real server, and a private post is refused by every direct address.

### S10: daily game

| Web | Server | Proof |
| --- | --- | --- |
| **10.1** Today's game, one question at a time, hints, saving, midnight, result with explanations, history and streak | **10.1** The set of a day, attempts, midnight, marking, streak. **Read closely.** | Two devices at once give one attempt and one score. At 23:59:59 an answer counts, at 00:00:00 it does not. No answer in any reply before finishing. |
| **10.2** For editors: offered questions, approving, hints, the calendar of sets, the reserve, warnings, a whole import. The course option "Daily game". | **10.2** Offering, approving, planning, the reserve, two more columns in the importer, access to the game | 5 and 6 questions, two topics, a used question, one language missing, a withdrawn question, too few questions, the same file twice |

**Ready when D03 passes.**

### S11: not built

Nothing. See above.

### S12: AI and help chat

| Web | Server | Proof |
| --- | --- | --- |
| **12.1** AI tutor: place, style, language, sources that open the right second or page, the states off, busy and limit reached, rating, flashcards from an answer. It says that it is AI and can be wrong. | **12.1** The gateway, the stand-in, access before and after, limits, costs, the pause, deletion. **Read closely.** | A source of another course never appears. Ten questions at once stay below the limit. An open test stops it on another device. |
| **12.2** AI drafts for tutors: questions, lesson plan, explanation, translation, keeping a draft | **12.2** Drafts, keeping them as bank drafts | A draft is in no bank, course or test until the tutor keeps and finishes it. Text in a document that gives commands changes nothing. |
| **12.3** Super admin: switches, limits, costs, answers to look at | **12.3** Settings, reports | With no provider it cannot be turned on. |
| **12.4** The help chat's ticket, with the messages the student chose | **12.4** `POST /help-chats/ticket` | AI off, and AI that fails: a person is still reached. |

**Ready when W07 passes with AI off, and again with the stand-in failing.**

### S13: running the site

| Web | Server | Proof |
| --- | --- | --- |
| **13.1** Students, one learner, changing access with its preview, enrolments, many at once, export. For Support: only learners of their tickets. | **13.1** Learners, previews, access, blocking, export. **Read closely.** | 200 at once or none. A change between preview and confirming is a `CONFLICT`. Support gets `NOT_FOUND` for anyone else. |
| **13.2** Tutors and their workload, moving, copying and featuring courses, content library, video management. Content's Digital Notes, and its Review page, which gathers mistakes that readers reported and items that failed. | **13.2** The same, and the video company's figures | A copy is a draft without students. An unknown figure says so. |
| **13.3** Audit log, permissions, integrations, system settings, the maintenance notice, emails and what became of them, `/status` | **13.3** The same. **Read closely:** read only. | No key and no private word in any reply. In read-only mode an answer in a test is still saved. |
| **13.4** Media library, public menus, earlier versions of site content | **13.4** Site media, menus | A withdrawn page leaves the menu. A picture has no place it was taken in it. |
| **13.5** Campaigns, banners, the strip, announcements, and what each person sees on the public home, the catalogue, notes, mock tests and the student's home | **13.5** Campaigns, showing, counting, announcements | W03: the wrong person, a pause, an end, and the same showing twice |
| **13.6** Settlement, disputes, reports, export | **13.6** Matching, disputes, reports. **Read closely.** | The ledger, the report and the file give the same total. A repeated message changes nothing. |
| **13.7** Earnings for Finance and for tutors | **13.7** Rules, months, approving. **Read closely.** | Without a rule no sum is shown. Rounding adds up. A refund after approval is in a later month. |
| **13.8** Analytics, and the first page of each staff workspace with its real figures | **13.8** Figures | Each area only for its people. Small groups are not shown. |
| **13.9** Settings: avatar, exam year, display, what comes and quiet hours. Personal data: own requests, and staff's work on them, the yearly list. Notices of policy changes. Feedback and tutor ratings. | **13.9** Preferences, delivery, data requests, deleting, the yearly list, policy notice, feedback. **Read closely:** deleting. | A copy holds nothing about another person. Deleting keeps the money records. 13 days' notice is refused, 14 is not. One notice for each person. |
| **13.10** Subscriptions and referrals. **Last**, off, only after everything else. | **13.10** The same, with the simulated company. **Read closely.** | Cancelling stops the renewal and keeps the access until it ends. A repeated renewal charges once. |

**Ready when W03 passes, and every workspace works for its own person and is refused to every other.**

### Joining

| Web | Server |
| --- | --- |
| **J.1** The pages on the real server, all journeys in both languages, on a phone's width, with a second person who must be refused. Menus, links and wording checked once more. `requirements.md` for both sides. | **J.1** Rehearsing the migrations on a copy with S05 to S07 data, the size of the Cloudflare build, limits, the handoff |

## Everything in the requirements, and where it is

| Rows | Slice |
| --- | --- |
| P19, U09, W11 | 0.5, 0.6, 8.1, 8.2 |
| P20a | 8.3 |
| P20b | 8.4 |
| P11b | 8.5 |
| P23, D04 | 9.1, 9.2, 9.3 |
| P26b, R07 | 9.4, 13.1, 13.8 |
| P22, D03a, D03b | 10.1, 10.2 |
| P21a, P21b, P21c, W10 | Dropped by the client |
| P25a, R02 | 12.1 |
| P25b, R03 | 12.2, 0.7, 8.3 |
| P25c, W07 | 0.4, 12.4 |
| P28b, R04 | 13.1, 13.2, 13.3, 13.8 |
| P13d | 13.2 |
| P29a, R09 | 13.2, 13.4 |
| P29b, W03, R06 | 13.5, 13.8 |
| P09c, R05 | 13.6 |
| P12d | 13.7, 8.3 |
| P30a, P30b, P30c | 0.3, 0.7, 13.3, 13.9 |
| P07d | 13.10 |
| U02, U03 | 0.5, used in 13.2 and on the home page |
| P27 | Dropped by the client |

## What is blocked, and what we do in the meantime

| Blocked | By whom | In the meantime |
| --- | --- | --- |
| A real AI provider, and turning AI on | Client and privacy work (decision 17) | Everything is built with the stand-in, and stays off. The help chat works without AI. |
| Real exam dates and JUPAS data | Someone has to enter and check them against the official sites | The pages, the engine and the editor, with an invented university. The published rules of [HKU](https://admissions.hku.hk/sites/default/files/2026-09/HKU-JUPAS-Admissions-Information-2027.pdf) and [PolyU](https://www.polyu.edu.hk/study/ug/admissions/jupas/jupas-frequently-asked-questions-admission-score-calculation) need steps, weights and a points table, and the format has them. The dates are at the [Education Bureau's page for S6](https://s6.edb.edcity.hk/en/key_dates.php). Nobody types real figures into the code. |
| What tutors earn | Client: the share, and whether fees come off first | The rules can be entered, and the pages say that nothing is agreed. |
| Subscriptions and referrals | Client: a written policy | Last slice, off, with the simulated company. If anything has to be left out, it is this one. |
| Settlement and disputes for real | No account with a payment company | A statement file and dispute messages of the stand-in |
| Traffic and cost of videos | No account with Bunny | "Unknown" until there is one |
| Emails to many people | No account with Brevo, and a free limit of 300 a day | Written to a folder. Announcements by email are refused when the day has no room. |
| Pictures and files in the cloud | No account with Cloudflare R2, and no file checker chosen | A folder on the computer. Uploads stay closed in production. |
| Emails at a set time | No account with Upstash | The queue's stand-in, which the tests wake |
| Personal data texts, how long things are kept | Client and a lawyer | Built with the defaults of the agreement. Not for real people. |
| Community rules and moderators | Client: the text, and at least two people | The page `community` is empty until then, so nobody can post in production. |
| Numbers for people in need | The client confirms what the page names | The page has a place for them and no number typed from memory |
| Staff help: marking, reports, doubts (part B of S05 to S07) | Client | `STAFF_HELP` stays off. Its pages are not part of this job. The assistant's workspace stays as it is. |
| Gifts, group places, school licences (P07b) | An agreement of its own, which Sukhad proposes | Not in this job |
| W01 and W09 with real payments | Account with a payment company | They pass with the stand-in |
| Reading the Chinese | A native reader | Collected in one list for each stage |

**Leftovers of the server from S05 to S07**, which Sukhad's side can do at any time before S13: refused captions that hold up later videos, an unusual character in a written test answer that gives `INTERNAL`, a leftover piece of a too large file on Windows, a corrected answer key that never finishes with 25 or more hand-marked attempts, and hidden details in pictures that students send.

## Stopping and going on

Tokens, a limit, a restart or a power cut can stop the work at any time. So:

1. **A step is small:** one thing that works, with its check, in one commit. Nothing is left uncommitted for longer than one step.
2. **`docs/handoffs/S08-S13-web.md` and `S08-S13-server.md` begin with "Where I am":** the last finished step, the step in work, the next one, what is blocked and why, and how to start the servers again. It is part of the same commit.
3. **Going on** is always the same: read "Where I am", run `git status` and `git log -5`, finish or drop the half-finished step, and carry on. Nothing has to be asked.
4. **A limit is no question.** The session waits until it is over and goes on by itself. If it cannot wake itself, the project's coordinator wakes it.
5. **A backup after every stage:** a git bundle in a second folder on the same computer. It is for a mistake, and nobody has to carry it.

## One pull request

Eshan wants one pull request for everything, and no other. In S05 to S07 each side had its own. Now both come in one:

1. Both sides say that everything is done. Each has merged the newest `staging` and run every check. Each makes **one file**, a bundle of its whole branch. One side joins both in a copy that is never pushed, tries the journeys on the real server, reads the other's commits, and settles the gaps above. Faults go back to their owner until the copy passes.
2. **Eshan gives the command.** Before that, no pull request is opened, not even a draft.
3. One side makes `feat/s08-s13` from the newest `staging`, and merges first Sukhad's branch and then Eshan's, with merge commits. So the pull request still shows who wrote what.
4. All checks run on that branch: on both computers, and then on GitHub.
5. One pull request into `staging`. **Sukhad approves the pages and Eshan approves the server.** Faults are repaired on the same branch.
6. The merge itself is a second command, also Eshan's. Sukhad agrees to it, because it is Sukhad's repository too.
7. Both computers then run `pnpm install`, `pnpm run db:bootstrap` if the handoff says so, and `pnpm run db:migrate`, after a backup.

**What this costs:** one fault anywhere holds back everything, and undoing it undoes all of it. Because the sides meet only at the end, faults between them are also found only then. Plan time for the joining, and do not count it as done before it has run.

## Not for real people yet

The legal work is not done, so all of this is tried with made-up people only. Do not open these to real students before it is: the community, the AI tutor, exam scenarios and grades, tutor ratings, campaigns chosen by what someone bought, and deleting by staff. Each holds or uses personal data of people who are often under 18.

## Risks

| Risk | What we do |
| --- | --- |
| It is the largest piece so far, and in one pull request | Reading and joining after each stage, commits with one purpose, a list of slices and commits in the pull request |
| Sukhad's answer changes a format after pages exist | Settled: the answer is commit `f8af131`. A later change is one shared commit. |
| Private posts, chats or grades reach the wrong person | The tests of each slice include a second person at every direct address |
| A wrong JUPAS score sends a student the wrong way | A source and a year on every result, two people for each release, no chances, a worked example |
| Something in S13 changes money or access of many people at once | Preview, all or none, proof, a reason, the audit log |
| The app becomes too large for Cloudflare | Sukhad looks at the size after each stage with `build:cloudflare` |
| Both sides need the same computer or port | Own copy, own database, own port, and browser tests one at a time |
