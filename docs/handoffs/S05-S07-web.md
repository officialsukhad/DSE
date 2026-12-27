# S05 to S07, the pages

Branch `claude/project-thread-kmyt8e`. It stands in for `feat/s05-s07-pages`. All of it goes into one pull request, as Eshan asked.
The server is built apart. The pages were tested against stand-ins in `e2e/support/`, and on 27 December 2026 also joined with the real server on this computer. Bunny and a real file service were never tried.

## What works

| Slice | Pages |
| --- | --- |
| E1 | Video Library and one video (upload, chapters, captions, preview). Digital Notes for tutors (upload, preview, numbered versions). Materials of each lesson in the course builder. A Super admin opens each material before approving. |
| E2 | Student home, the outline of a course from My Courses, the lesson page and the player (chapters, transcript, speed, large view, keyboard, goes on where it stopped, next lesson). |
| E3 | The reader: a page at a time, search, zoom, full screen, highlights, notes and bookmarks on a page, the last page, newer versions, download only where the tutor allowed it. |
| E4 | My Notebook with folders and search, Saved Resources, Digital Notes for students, notes at a moment of a video, and how much was used on the refund page. |
| E5 | Question Bank with formulas and pictures, the preview as a student sees it, repairing a wrong answer, CSV import with its report, the test builder, and tests with answers for the approver. |
| E6 | Mock Tests and Practice for students, the exam page with its clock, flags and saving, handing in, and results with explanations and self-marking. |
| E7 | Mistake Book with reasons and trying again, revision tasks, and flashcards that are written by hand or made from a note or a mistake. |
| E8 | The task editor for tutors (essay or assignment, points, marking scheme, example answer, files, due days), its view for the approver, Assignments and the Writing Studio (plan, timer, count, saving by itself, files, versions, own check, two versions beside each other), and a student's own text after the access ended. |

## Choices to review

- **What is new in a version of the notes** is asked beside "Finish". The server keeps `change` with the draft, but its reply does not have it, so a field in the form could not show what is saved.
- **The approver sees the kind and version of each material first**, and its title after opening it. The course holds no titles. The page counts what was opened and does not block approval.
- **An upload goes on** while the tutor looks at other pages or changes the language. It stops when the tab closes or on sign-out. Nothing about it is kept on the computer.
- **PDF pages are counted in the tutor's browser**, again for every save, because the reply does not have the number.
- **`public/pdf/`** holds the letter tables and fonts of the PDF reader, 3 MB, loaded only when a file needs them.
- **The video company is asked for nothing before the student presses play.** The transcript comes with the player's address, so it shows only then.
- **What was watched** is sent every 15 seconds, on pause, at the end and on leaving. Skipped parts are left out. If a report fails, the page says so and sends the same parts with the next one.
- **At the end of a video** the next lesson is offered. It never starts by itself.
- **The first page of a student** is called "My learning". Revision tasks on it lead to the Mistake Book, where they are kept.
- **The reader shows one page at a time.** Searching looks through every page and leaves out spaces, because a PDF breaks lines and words anywhere.
- **Highlighting without a mouse** works through the search: what it found can be highlighted.
- **Full screen** is left at once when the session ends, so that signing in again can be seen.
- **After the access ends** a note shows the student's own words and where it was written, without the quote and without a link.
- **The refund page** says that the student's browser reports the watching time, so it can be left out.
- **A new question** starts without a chosen right answer or rights, so that nobody saves a guess.
- **With one part**, the question has one field for its words. They are saved in the part, where the server and the import have them too.
- **A chosen language without text** is saved as an empty list, and a language that was not chosen as null.
- **"Look at it" in the test builder** shows the saved draft of a question, because no request gives a tutor an older version. The page says so.
- **The menu of the workspace is hidden during a test**, and comes back with the result. The header of the site stays.
- **An answer is sent 0.7 seconds after the typing stops**, and again after 2, 4, 8 and then every 15 seconds while the server cannot be reached.
- **When the time is up**, the page hands the test in by itself. What did not arrive within 10 seconds of the end is lost, and the page says how many answers that is.
- **Handing in waits** while an answer is not saved, or while the student still has to choose between two answers.
- **Self-marking** offers half marks.
- **The revision tasks are on the Mistake Book page**, because the menu has no entry for them before S08.
- **"Try these again"** takes the chosen mistakes, or the first 50 that are shown when none is chosen.
- **A card for "Not at all"** comes back at the end of the same round.
- **After a `CONFLICT`** on a mistake, a revision task or a card, the page looks for the newest version in its list, because there is no request for a single one.
- **A paragraph ends at an empty line.** It keeps its identifier while it is edited, so two versions are compared paragraph by paragraph. Inside a changed paragraph, the changed words are not marked. Spaces at the start of a paragraph are not kept, because the agreement trims them.
- **The count** is words for an English text, and characters with and without punctuation for a Chinese one.
- **A draft is sent 1.5 seconds after the typing stops.** The page then reads the task again, because the reply to a save does not say whether the work can be handed in. It can stop doing that once `savedWorkSchema` has `canSubmit`.
- **The first handing in asks once more**, because the marking scheme shows after it. Later versions go at once.
- **The timer** is only for practice, lives in the open tab and stops nothing.
- **A new task** starts with one point, "Content", worth 10 marks, because the agreement wants at least one.
- **A task can be finished** on the page once the prompt and the marking scheme are there in every chosen language. The server also takes a task without a marking scheme. The page is stricter, because students check their own work with it.
- **Home links every due task to its page under Assignments**, also an essay, because the reply does not have its kind. The page is the same.
- **What was typed when the access ended** and could not be saved stays on the page to copy, until the tab closes.

## Known limits

- The Bunny player and the resumable upload follow the companies' documents. Neither was tried with the real company.
- A player address that was already given can still work until it ends. That is a limit of the video company.
- **Every page loaded all texts of the site**, through the last error page. It now loads only its own three sentences, from `src/i18n/messages/crash.ts`.

## Size of the pages

JavaScript of the first load, compressed, from two builds on the same computer.

| Page | `staging` | This branch |
| --- | --- | --- |
| Courses | 369 kB | 335 kB |
| Student home | 372 kB | 344 kB |
| Course builder | 382 kB | 350 kB |

The PDF reader, the player and the formulas are not in the first load of these pages.

## Checks

Run on 27 December 2026 on Eshan's computer, after the last slice.

| Check | Result |
| --- | --- |
| Lint, types, `pnpm audit` | Passed |
| Unit tests | 3,027 passed |
| Integration tests, on a local Postgres 17 | 729 passed |
| Build, `check:bundle` | Passed |
| `test:built` | 11 passed |
| Browser tests of the pages, against stand-ins | 279 passed |
| Browser tests against the real server, of the earlier stages | 30 passed |
| `db:rehearse` | Nothing new to apply. This branch has no migration. |

Not run: Bunny, a real file service, `build:cloudflare`, a real phone or a real screen reader.
The browser tests check names, roles and contrast with axe, both languages, phone width and the keyboard.
No test zooms to 200%. Each new spec file checks its main pages at 320 px, which is narrower than a 1280 px window at 200%.

## Joined with the server

Tried on 27 December 2026 on a local branch that was not pushed: first with `feat/s05-s07-server` at `1acee11`, then with its files at `a1ae4fc`, which has the second shared commit `571bdb4`. The results are of the second.

| Check of the joined code | Result |
| --- | --- |
| Lint, types, build, `check:bundle` | Passed |
| Unit tests | 3,082 passed |
| Integration tests, on Postgres 17 | 909 passed, 1 failed (second fault below) |
| `db:rehearse` and `db:migrate` | All ten new migrations work |
| `test:built` | 11 passed |
| Browser tests of the pages | 279 passed |
| Browser tests on the real server | 32 passed, 2 of them new in `e2e/learning-real.spec.ts` |

**This branch does not have `571bdb4` yet.** The pages for it (`pages` of a draft, `canSubmit` after a save) are written and were part of these checks. They come with that commit.

**Faults for the server:**

1. **A test with unlimited tries shows "0 attempts left"** and no button to start it. In `app.my_tests` (`20261228110000_attempts.sql`, line 591), `greatest(0, null)` is 0 in Postgres. It has to stay null when the test has no limit.
2. **On Windows, a file that is too large leaves a piece behind** in `LOCAL_FILES_DIR/incoming`. `receiveLocally` seems to remove it before it is really there. The test "refuses more bytes than were announced, and fewer" fails each time. Only the local folder is affected.
3. **Before Part B:** `app.mark_again` never finishes a correction when staff marked a part of that question by hand, because `mark_answers` leaves `marked_with` of such a part as it is.

**Repaired on the pages:** a question with one part could not be finished, and the message after repairing an answer key did not stay.

**Empty paragraphs:** the Writing Studio leaves them out before it saves, so the format can stay.

## Not built, and waiting

- **Part B, staff help** (EB1 to EB3: marking, reports, doubts). It waits for the client's answer. No page offers it or promises that a tutor marks or answers.
- **Sukhad's repairs** above, and his pull request. His work came as a file so far.
- **The second shared commit, `571bdb4`.** It comes with Sukhad's pull request. The pages work without it.
- **A report to download** for a result, in row P15c, is not in the agreement for these stages.

## What is next

1. Sukhad repairs the first two faults. The third can wait for Part B.
2. His one pull request (S05 to S07) goes into `staging` first. Without it, the new pages get no data.
3. This branch then takes in `staging`, adds the waiting page changes for `571bdb4`, and runs every check again. Then its one pull request is merged, as Eshan asked.
4. `.github/workflows/ci.yml` needs `LOCAL_FILES_DIR`, or `e2e/learning-real.spec.ts` is skipped there.
5. Eshan looks at the pages and at the choices above.

## The database job that failed by itself

On 27 December 2026 the job failed with "terminating connection due to administrator command", though every test passed. `pool.end()` returns before its connections have closed, and `remove()` in `tests/integration/test-database.ts` then deleted the database by force. It now waits for them, 5 seconds at most.

With connections slowed by 20 ms, the old way was cut off 5 times in 15 rounds and the new way never.
