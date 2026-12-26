# S05 to S07, the pages

Branch `claude/project-thread-kmyt8e`. It stands in for `feat/s05-s07-pages`. No pull request yet.
The server is built apart. Everything here was tested against stand-ins in `e2e/support/`, never against the real server, Bunny or a real file service.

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
- **With one part**, the question is saved as the shared text and the part has no text of its own. Sukhad: `finish` and the import must accept that.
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

## Known limits

- The Bunny player and the resumable upload follow the companies' documents. Neither was tried with the real company.
- A player address that was already given can still work until it ends. That is a limit of the video company.
