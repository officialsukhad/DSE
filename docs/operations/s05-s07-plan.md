# Plan for S05, S06 and S07 together

Asked for by Eshan Jain on 26 December 2026. The rules, requests and formats are in the [agreement](../contracts/s05-s07-learning.md). This page says who builds what, in which order, and how the two halves come together.

## What people can do at the end

- **A tutor** uploads videos and PDF notes, writes or imports questions, builds tests and writing tasks, and puts them in lessons. A Super admin sees all of it before approving the course.
- **A student** who bought the course watches, reads, takes notes, takes tests, learns from mistakes, revises with cards and writes essays, on any device, in English or Traditional Chinese.
- **Someone who did not buy it**, or whose access ended, gets none of it, also by a direct address.
- **If the client says yes to staff help:** students ask the tutor questions at a point in a video, and tutors mark work and send reports.

## How we work

1. **One shared start.** The agreement, its formats and its examples are in one commit. Both branches start from it, so both sides hold the same files, and no extra pull request is needed.
2. **Each side builds all three stages** on its own computer and its own branch, with one commit or more for each slice. No pull request is opened before the end.
3. **Branches are pushed** at the end of every slice and every working day. It is a backup, it lets the other side look, and it does not start GitHub's checks.
4. **After each stage, each side reads the other's pushed commits** and sends its findings. A single pull request for three stages is far too large to read well for the first time at the end. This is the most important safeguard in the plan.
5. **After each stage, one side joins both branches in a throwaway copy**, and runs types, build and the browser tests there. The copy is never pushed.
6. **At the end:** one pull request from Sukhad and one from Eshan. See "Bringing it together".

This differs from [record 0014](../architecture/decisions/0014-stage-batches.md) in two ways, only for these stages: the agreement has no pull request of its own, and three stages share one pull request for each side.

### Changing the agreement on the way

Both developers say yes in writing first. The one who asked makes **one commit that touches only shared files**: `src/contracts/`, `docs/contracts/`, `tests/support/learning-examples.ts` and `tests/unit/contracts/`. The other brings in exactly that commit with `git cherry-pick`. The files then stay the same on both branches and cause no conflict later.

### Who writes shared files

| File | Writer |
| --- | --- |
| `src/contracts/`, `docs/contracts/`, the shared examples | Nobody, except as above |
| `.env.example`, `src/server/env.ts`, `wrangler.jsonc`, `next.config.ts`, `CLAUDE.md`, `README.md` | Sukhad |
| `package.json` and the lockfile | Each adds only the packages named below. When the branches meet, keep both lists and run `pnpm install` to make the lockfile again. |
| `docs/product/requirements.md` | Eshan, in the last slice, for both sides |
| Everything else | As in [ownership.md](../ownership.md) |

| Package | Who | For |
| --- | --- | --- |
| `pdfjs-dist` | Eshan | The PDF reader |
| `tus-js-client` | Eshan | Uploading large videos that can continue after a break |
| `katex` | Eshan | Formulas |
| Whatever makes a PDF with Chinese text on Cloudflare | Sukhad, only in B3 | Reports. Prove it on Cloudflare's local runtime before choosing. |

## Before anyone starts

| What | Who | Must it wait? |
| --- | --- | --- |
| Pull requests 72 to 75 | Sukhad reviews, Eshan merges | No. They can merge at any time, and both sides then bring in `staging`. |
| **S04 part 6: tickets, coupons, waitlist** | Sukhad | **Yes, for Sukhad's side.** See below. Eshan's side need not wait. |
| Sukhad accepts the agreement | Sukhad | Yes, for both |
| The client's answer about staff help | Client | No. It is needed only before part B. |

**Why part 6 comes first.** Nothing in S05 to S07 uses tickets or coupons. But part 6 is already built on `feat/s04-6-tickets-final`, and changes the same places that these stages change: notifications, emails, the outbox, the limits and the database steps. Left open, it would become a third large set of conflicts at the end. It also finishes W01, whose coupon needs it. A plain merge with `staging` conflicts in six files, because part 5 was squash merged. Its own three commits, `91195ab..d814e2c`, fit on `staging` at `1010418` without a conflict. It stays its own pull request, because it belongs to S04.

## The slices

Part A comes first through all three stages. Part B is last, so it can be left out without touching the rest.

### S05: lessons

| Eshan, pages | Sukhad, server | Proof |
| --- | --- | --- |
| **E1** Files, video library, documents, and choosing them in the course builder. Upload button that shows real progress (U06). What an approver sees. | **S1** Files: private storage, `POST /files` to `content`, the two stand-ins, removing unused files | A wrong type, a renamed file, a too large file and the EICAR text are refused. A second student gets `NOT_FOUND` for a file by its direct address. |
| **E2** Student home, course outline, lesson page and player: chapters, transcript, speed, theatre mode, keyboard, resume | **S2** Videos and documents, messages from the video company, materials in a course version, the approver's view. **Read closely.** | A course with a video that is not ready cannot be submitted. A new document reaches students only after approval. A forged message from the company changes nothing. |
| **E3** PDF reader: pages, search, zoom, highlights, notes, going back to the last page, "there is a newer version" | **S3** Lessons, playback, progress, student home, usage for refunds. **Read closely.** | An old tab does not move the place. The same minute twice counts once. After a refund, the next request is refused. |
| **E4** Notebook, folders, Saved Resources, Digital Notes, usage on the refund page | **S4** Notes, folders, reading place, `documentUpdated` | Two devices change one note: one wins and one gets a `CONFLICT`. After the access ends, only the student's own words are left. |

**The stage is ready when W02 passes:** a tutor adds a video and notes, is approved, and a student who bought the course uses them while a second student is refused.

### S06: tests

| Eshan, pages | Sukhad, server | Proof |
| --- | --- | --- |
| **E5** Question bank with formulas and pictures, import with its report, test builder | **S5** Question bank, versions, tests, correcting an answer key | A used question cannot change. A correction marks old attempts again once. |
| **E6** Exam page: palette, flags, "Saved", lost connection, two tabs, end of time. Practice and results. | **S6** Attempts, answers, the end of time, marking, results. **Read closely.** | No answer in any reply before submitting. Ten submits at once give one score. An answer after the end is refused. |
| **E7** Mistake Book, revision tasks, flashcards | **S7** CSV import, mistakes, revision tasks, flashcards | The same file twice adds nothing. One wrong answer gives one mistake. A card rated on two devices moves once. |

**The stage is ready when W06 passes:** a student takes a mock test through a lost connection and in two tabs, gets one score, sees the mistakes and makes a revision task.

### S07: written work

| Eshan, pages | Sukhad, server | Proof |
| --- | --- | --- |
| **E8** Task editor for tutors. Assignments and Writing Studio for students: plan, timer, counts, autosave, files, checklist, marking scheme, two versions side by side. | **S8** Tasks, drafts, submitted versions, self-check | The marking scheme is in no reply before submitting. Version 1 is the same after version 2. Two tabs lose no text. |

### Part B: staff help, only after the client says yes

| Eshan, pages | Sukhad, server | Proof |
| --- | --- | --- |
| **EB1** Ask a question in the player and the reader. Questions for tutors and assistants. The team of a course. | **SB1** Team, questions, private notes, passing on | W05: the reply opens the right second of the right version. An assistant of another course is refused. |
| **EB2** Marking page with paragraph comments, for tasks and written test answers. Asking for another look. | **SB2** Marking, release, corrections. **Read closely.** | W04: an assistant prepares and only the tutor releases, also by direct request. |
| **EB3** Send report, the student's report, rewrite | **SB3** Reports, PDF with Chinese text, email, resend | W12: a double press sends one email. A corrected report replaces the old one. |

**If the client says no:** part B is not built, `STAFF_HELP` stays off, W04, W05 and W12 are marked as superseded, and the course options "Marking" and "Essay marking" are hidden. Everything else is finished as planned.

**If there is no answer when part A is done:** open the two pull requests with part A only. Part B then gets its own later. Finished work should not wait for it.

## Bringing it together

1. Both sides bring in the newest `staging` and run every check on their own computer.
2. Eshan's side joins both branches in a throwaway copy, connects the pages to the real server, and runs W02 and W06, and W04, W05 and W12 if part B was built. In both languages, at phone width, and with a second student who must be refused.
3. Each side fixes its own faults on its own branch. Repeat until the copy passes.
4. Both pull requests are opened into `staging` on the same day. **Sukhad's merges first.** Pages without their requests would show errors.
5. Eshan brings in `staging`, solves the conflicts, connects the pages, runs everything again and merges second.
6. Both computers run `pnpm install`, `pnpm run db:bootstrap` if the handoff says so, and `pnpm run db:migrate`.

Each pull request merges with a squash, after the other developer approves it.

**Conflicts to expect:** the lockfile, the English and Chinese texts, the menus and the notifications page if `staging` moved. The server and the pages share no other file. A long branch drifts, so both sides bring in `staging` after every stage.

## Stand-ins, and the accounts that are needed

Every slice can be built and tested without an account. **A test with a stand-in is never reported as a test of the real service.**

| Service | Stand-in | Needed for real use | Cost found on 26 December 2026 |
| --- | --- | --- | --- |
| Video: Bunny Stream | The uploaded file is kept in a folder and played from our own site | An account in the client's name, a test library with token authentication, and its keys in Cloudflare | [At least $1 a month](https://bunny.net/docs/stream/pricing.md). Storage $0.01 for each GB, watching in Asia $0.03 for each GB, standard encoding free. |
| Private files: Cloudflare R2 | A folder on the computer | The client's Cloudflare account, with one private bucket for staging and one for production | [10 GB free](https://developers.cloudflare.com/r2/pricing/), then $0.0185 for each GB a month from January 2027 |
| Checking files for viruses | Accepts all but a harmless test file | A service still has to be chosen. Until then, uploads stay closed in production. | Not checked |
| Email: Brevo | Emails written to a folder | Already planned. New templates in both languages for part B. | Free up to 300 a day |
| Queue: Upstash | Work is done at once | Already planned | Not checked again |

Files need their own backup, because the database's history does not cover them (E26). Sukhad's side writes the steps and tries them locally. The real drill needs the accounts.

**What the video company cannot do for us:** its own player keeps the buttons for quality and captions, because [its controls for other pages](https://bunny.net/docs/stream/playback-api.md) do not list them. A link that was already given may work until it ends, so a refund stops the next video, and perhaps not one that is playing.

## Not for real people yet

The legal work is paused, so nothing here waits for it and none of it is planned here. These can be built and tried with made-up people only. **Do not open them to real students before that work is done:**

| What | Why it waits |
| --- | --- |
| Students' files, essays, answers, notes and questions | They are personal data of people who are often under 18. The privacy texts must name them, how long they are kept, and the companies that store them. |
| Storing videos and files with Bunny and Cloudflare | Two more companies hold data, perhaps outside Hong Kong. |
| Real past papers, textbook questions and videos | Someone must hold the rights. The question bank asks for them, but cannot check them. |
| Marking and answering questions (part B) | It looks more like teaching than a video does, which matters for the question to the Education Bureau. |
| Emails about reports | They tell someone about a student's work. |
| Using "half of the course watched" in a refund decision | It works after S05, but the client's refund terms are not final. |
| Staff deleting old student work | The client decided that staff do it. Its pages come with the privacy work. |

## Risks

| Risk | What we do |
| --- | --- |
| Two very large pull requests. S02 had 8,000 to 9,000 changed lines on each side, and this is three stages. | Each stage is read on its pushed branch when it is ready. The slices marked "Read closely" are read alone. |
| The two halves do not fit | One set of formats and examples, a joined copy after each stage |
| A mistake in the agreement is found late | Sukhad reads it before anyone builds. A change is one small shared commit. |
| The real video company behaves differently from the stand-in | One interface, and a list in the handoff of what was never tried with it |
| Large files are too much for one request on Cloudflare | Sukhad tries the largest allowed file on Cloudflare's local runtime in S1. The page does whatever `upload` says, so the way can change without changing pages. |
| `staging` stays without S05 to S07 for a long time | Fixes to finished stages still go into `staging` as usual, and both sides bring them in |
