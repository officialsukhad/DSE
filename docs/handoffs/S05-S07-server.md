# S05 to S07 server handoff

| Item | Value |
| --- | --- |
| Stage and owner | S05 Lessons, S06 Tests, S07 Written work, server side, Sukhad Sahay |
| Contract | `docs/contracts/s05-s07-learning.md`, with the shared commits `aa6c8c4` and `571bdb4` |
| Branch | `feat/s05-s07-server`. It starts at `f5ea09c` and holds `staging` at `0af9bf9`. |
| Pull request | One for all three stages, into `staging`. The pages have their own, which merges after it. |

## S1: files

`GET /learning-options`, `POST /files`, `POST /files/{id}/complete`, `GET /files/{id}` and `GET /files/{id}/content` work as agreed.

- **The way of a file:** the browser sends the bytes to an address for one file, one type and one size. `complete` copies them to a new place that no address ever wrote to, and checks that copy. So a file cannot be swapped after its check.
- **Large files go straight to storage.** On Cloudflare the whole body of a request is held in memory before our code runs. Three uploads of 25 MB at once took about 204 MB, and the limit is 128 MB. The local folder has an address on our own site, `PUT /files/{id}/bytes`, that only exists while `LOCAL_FILES_DIR` is set.
- **Who may read a file** is one database function, `app.file_access`. What uses a file is one table, `app.file_uses`.
- **Unused files** are removed 7 days after their last use, by the job that also sends emails. The record is locked against new uses first, then the bytes go, then the record.

### Choices to review

| Choice | Why |
| --- | --- |
| R2 is called with our own signing code of about 60 lines | No package was approved for it. It gives the signature of Amazon's published example. |
| A PDF must begin with `%PDF-` and have its end mark | It refuses files that broke off or were renamed. Reading more is the harmful-file checker's job. |
| 300 files an hour for each person | A tutor can send the pictures of many questions in one evening |
| A picture keeps its hidden details, such as where it was taken | Removing them needs a package. **Decide before students send pictures online.** |

### Before it works online

- An R2 bucket that is private, a key for only that bucket, and its four settings.
- A rule on the bucket that lets a browser `PUT` from our address, with the header `Content-Type`.
- A rule on the bucket that removes everything under `incoming/` after 2 days.
- A real checker for harmful files. Until there is one, production answers `FEATURE_UNAVAILABLE`.

## S2: videos, documents and the materials of a course

The requests under "Videos", "Documents", "Materials in a course" and "Approval" work as agreed.

- **Items:** documents, questions, tests and tasks share the tables `app.course_items` and `app.item_versions`. A finished version never changes. Each later stage adds only its rules.
- **What lessons hold** stays in the content of the course. The database keeps a table made from it, `app.course_materials`, for its checks. `app.public_courses` no longer holds materials, so no public query can reach them.
- **The copy at submission:** `app.course_version_videos` keeps the title, chapters and captions of each video. The approver and students read that copy, the tutor the newest.
- **The state of a video** never comes from a message. A signed message only makes the server ask the company, at most once in 30 seconds when a page asks.
- **Captions** reach the company after publication, by the job that also sends emails. One job at a time sends a caption.
- **Found while testing:** Postgres spent about 1.8 seconds on compiling the checks of a course. The function now turns that off, and takes about 10 ms.

### Choices to review

| Choice | Why |
| --- | --- |
| A signed address of a player works for a limited time, also after access ends | The company offers nothing shorter. Our own server gives no new one. |
| Captions that the company refused wait for the next job | Every order, publication and refund wakes the jobs |

### Before it works online

- A Bunny Stream library with token authentication on, its four settings, and its webhook set to `/api/v1/video-messages`.
- Never tried with the real company. First test there: can a signed upload address replace a video that is already ready? The server logs `video.changedAfterReady` if so.

## S3: lessons and progress

The outline, a lesson, playing, reading, the first page and the usage for refunds work as agreed.

- **One question for access:** each function asks `app.has_course_access`, and then whether the course version that the student sees names the item.
- **Watched parts** are kept for each playback and joined for each video. The refund page counts only the playbacks since that purchase.
- **Double speed:** a playback can report at most twice the time since it started. The rest is cut off.
- **An older version of a document** opens, with its file, for a student who opened it before, while the course still has the document.

### Choices to review

| Choice | Why |
| --- | --- |
| "Continue" goes to the lesson opened last, or to the next one after it that is not done | The agreement leaves it open |
| A video that was watched to its end starts from the beginning again | Otherwise it would open at its last second |
| A lesson that the student marked as not done stays so, also at 90% | The student's own word counts more |
| A report for a playback that was replaced changes nothing and still succeeds | The last report of the old player often comes late |
| 120 presses of play an hour for each student | Each gives a new address |
| Downloading an older version of a document follows the setting of the newest | The tutor's latest decision |

## S4: notes and folders

Notes, highlights, bookmarks, folders and `documentUpdated` work as agreed.

- **A note's identifier** counts for its student only. So a request about someone else's note never says that it exists.
- **`documentUpdated`** is sent by the job, because a course can be published at a set time. The server wakes at that moment.
- **Old and new versions:** a note stays with its version of the document, which its student can still open.

### Choices to review

| Choice | Why |
| --- | --- |
| `quote` is also null when the document is no longer in the course | It is a piece of the course, and the document does not open any more |
| Words of the course in `quote` are searched only while the course is open | Otherwise the search would tell what they say |
| A note may still be edited and moved to a folder after the access ends | They are the student's own words |

## S5: question bank and tests

Questions with versions, tests, and the correction of an answer key work as agreed.

- **A correction** is a new version. Each older version that it repairs points to it, and is marked and explained with it from then on. The database compares everything else in the question, and refuses a correction that changes more.
- **What each finished test names** is also a table, `app.test_questions`, so that nothing depends on reading the content again.

### Choices to review

| Choice | Why |
| --- | --- |
| A language that has any text must be complete before `finish` | The agreement says "a language that is there is complete" |
| `licensed` and `publicDomain` need a note about the rights. `ownWork` does not. | Otherwise nobody can check the claim |
| An archived question stays in the tests that have it, and cannot be put in others | Archiving hides it from the bank. Students keep what they had. |
| The search of the bank does not look in explanations and marking schemes | It matches what a question asks |
| An approver sees a corrected answer key, also under the old number | It is what students are marked with |

## S6: attempts and results

Starting, saving, submitting, results, self-marks and practice work as agreed. The answer key is in `app.attempt_paper` only as
"more than one right option", because the page needs that.

- **The end of time** has no timer. Every request that shows attempts first submits those of the student that ended, in a
  transaction of its own, so that a refusal afterwards does not undo it.
- **After a correction**, the job marks submitted attempts again, 25 at a time. An attempt that is still open gets the
  corrected key when it is submitted.
- **Numbers** are read and compared by Postgres as `numeric`. Full-width digits, commas between thousands and every kind of
  minus are read.

### Choices to review

| Choice | Why |
| --- | --- |
| 60 starts an hour for each student | Each keeps a paper of up to 150 questions |
| Practice is titled "Practice: Mathematics" and "練習：數學", with the subject's name | The agreement asks for a title and gives none. The Chinese reader should check it. |
| Practice asks each question once, in its newest version among the student's courses | The same question can be in two tests |
| `extraPercent` is 0 in a test without a time limit | Extra time means nothing there |
| An attempt that ended by time says it was submitted at `endsAt` | Otherwise it would show when somebody looked |
| The first page names an open attempt and a result only while they can be opened | A link that answers `NOT_FOUND` helps nobody |

## S7: importing questions, Mistake Book, revision tasks, flashcards

All of it works as agreed.

- **An import** is checked in one request. If the server stops in between, the next `GET` of it checks the file again.
  `commit` saves exactly what was checked, in one transaction. 500 rows take less than the database's 5 seconds here.
- **The Mistake Book** is made from the submitted attempts, so its tries always match the results. Only the student's reason,
  note and "resolved" are kept beside them.

### Choices to review

| Choice | Why |
| --- | --- |
| An `external_id` that is twice in one file rejects the second row | The agreement names the problem, and nobody can know which row is meant |
| Both rows of a pair must agree in everything but their words, also in `domain`, and both or neither have an explanation | A question has one topic, and a finished language is complete |
| Half of a pair that was imported before is rejected, and not added to the old question | It would change a question that may be in use |
| "Used" also means that a finished test names the question, not only that someone answered it | Reversing would otherwise archive questions of a published test |
| Reversing is `ACTION_FORBIDDEN` when every question was used or changed | There is nothing to reverse |
| A resolved mistake opens again when the same part goes wrong again | The student has to see it. The agreement leaves it open. |
| A mistake shows the newest wrong answer | It is the one to learn from |
| A task about a mistake that is done can be opened again only if no other is open for it. Otherwise it is a `CONFLICT`. | The agreement allows one open task for each |
| Practice from mistakes is titled "Trying mistakes again" and "再做錯題" | The Chinese reader should check it |

## S8: tasks and written work

Tasks, drafts, submitted versions, the self-check and the student's own writing after the access ends work as agreed.

- **Whether a draft can be submitted** is one database function, `app.can_submit`. A save and `GET /tasks/{id}` both ask it.
- **A draft whose task the course no longer names** gets the last version that the course named while the student had access,
  also if they never saved with it. `app.last_named` finds it. Someone who only read the task cannot open it any more.
- **Deleting old student work** (decision 15) is not built. The tables leave room for it: a work's versions go with it, and
  its files are then removed by the job once nothing uses them.
- **For the pages:** the agreed format trims each paragraph and refuses an empty one. So the page leaves empty paragraphs out
  before it saves a draft. Otherwise the whole save is `VALIDATION_FAILED`.

### Choices to review

| Choice | Why |
| --- | --- |
| A task needs a prompt, and is complete in every language that it has, as a question is | The agreement leaves `finish` of a task open |
| A task may have no marking scheme and no example answer. `guide` is then an empty list after submitting, and `exampleAnswer` null. | The criteria are always there |
| "The same as the newest version" compares the words and files, not the identifiers of paragraphs | A student sees no difference |
| Tasks are listed by date, then those without one, the newest first | The agreement names no order |
| The first page leaves out a late task that can no longer be submitted | There is nothing left to do |
| A date follows the access that ends last, if a student bought a course twice | It is the access that counts for everything else |

## Backups of files (E26)

The database's history does not cover files. A finished file never changes and its place is never used again, so the steps
are short:

1. **Copy `kept/` to a second private bucket every day**, after the database's backup. Only add. Never copy a removal.
2. **Remove a file from the copy** once it has been gone from the first bucket for longer than the database's history goes
   back. `incoming/` needs no copy.
3. **To restore:** put the database back to a moment, then copy back every file that is missing. Files that came later do no harm.
4. **Check:** every row of `app.files` with the state `ready` has a file `kept/<place>` with exactly `bytes` bytes.

Tried on this computer with the local folder: a database with three files was copied, the folder deleted, both restored under
another name, sizes compared, and a file read again through the site. The real drill waits for the accounts. A file that a
person asks to have deleted stays in the copy until step 2, which belongs to item F3 of the Hong Kong checklist.

## Checks

Run on 27 December 2026, Hong Kong time, on this branch.

| Check | Result |
| --- | --- |
| `lint`, `typecheck` | Clean |
| `test:unit` | 2,110 passed |
| `test:integration` | 911 passed, on Postgres 16. GitHub's checks use 17. |
| `db:rehearse` | All ten new migrations work and can be undone |
| `build`, `check:bundle`, `test:built` | Work. No server setting in the browser's files. 11 passed. |
| `test:e2e` | 250 passed, 30 of them against the real server and database. |
| `build:cloudflare` | Works |
| `pnpm audit` | No known vulnerabilities |
| A test with 150 questions and 450 parts | Start, submit and result take less than 0.5 seconds each here |

**Not run:** anything on Bunny Stream, Cloudflare R2, a harmful-file checker or a hosted site. The stand-ins prove nothing about
those. The pages for these stages were not joined, because no copy of them has arrived.

## What comes next

1. Sukhad reads the choices above.
2. After the merge, Eshan's side brings in `staging`, joins the pages and tests both together. Each computer then needs `LOCAL_FILES_DIR` in
   `.env.local`, `pnpm run db:bootstrap` and `pnpm run db:migrate`. If the pages' browser tests on GitHub send files,
   `.github/workflows/ci.yml` needs `LOCAL_FILES_DIR` too.
3. Staff help (SB1 to SB3) waits for the client's answer. While `STAFF_HELP` is off, no test or task with staff as its marker can
   be finished.

## Known faults, for a later pull request

Found by Eshan's side in their review of pull request 81.

| Fault | Where | When it matters |
| --- | --- | --- |
| A video whose captions the company refuses holds up the captions of the videos after it | `sendCaptions` in `src/server/videos/videos.ts` | Once Bunny Stream is connected |
| `\u0000` or half an emoji in a written test answer gives `INTERNAL`, not `VALIDATION_FAILED` | The written answer in `src/contracts/assessment.ts`, a shared file | Rare, from the first test on |
| On Windows, a piece of a file that is too large can stay in the local folder | `receiveLocally` in `src/server/files/local-storage.ts` | Never online |
| With 25 or more attempts marked by hand, a correction never finishes | `app.mark_answers` and `app.mark_again` | Before staff help |

## Questions

| For | Question |
| --- | --- |
| Eshan | An empty paragraph makes a whole draft `VALIDATION_FAILED`. Does the page leave empty ones out, or should the format allow them? |
| Client | Do staff answer questions and mark work? |
| Sukhad | Accounts for Bunny Stream, R2 and a harmful-file checker. Which checker? |
| Sukhad | Pictures keep hidden details such as the place where they were taken. Remove them before students send pictures online? |
| Chinese reader | "練習：數學", "再做錯題" |
