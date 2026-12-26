# S05 to S07 contract: lessons, tests and marking

Status: proposed by Eshan Jain on 26 December 2026. Agreed when Sukhad Sahay says so in writing. It has no pull request of its own. Both sides start from the commit that adds it, and it reaches `staging` with their pull requests. The way of working is in the [plan](../operations/s05-s07-plan.md).

It covers P11a, P13a, P13b, P13c, P14, P15a, P15b, P15c, P16, P17, P18, P24, D02, the import part of D03b, U06, W02, W04, W05, W06 and W12. Table and function design is Sukhad's.

| Formats | File in `src/contracts/` |
| --- | --- |
| Files, documents, videos, and what a lesson holds | `materials.ts` |
| Lessons, progress, reading, notes, home, questions to a tutor | `learning.ts` |
| Question bank, import, tests, attempts, results, mistakes, revision tasks, flashcards | `assessment.ts` |
| Tasks, written work, marking, reports | `marking.ts` |
| What an approver sees of one material | `material-review.ts` |

The made-up examples both sides test with are in `tests/support/learning-examples.ts`.

## Staff help

The client has not decided whether tutors and assistants answer questions and mark work. So everything that needs it is apart, and comes last.

| Works without staff help (part A) | Needs staff help (part B) |
| --- | --- |
| Videos, notes, progress, notebook | Questions to a tutor (P24, W05) |
| Tests that the server marks. Written answers are compared with the marking scheme by the student. | Written answers marked by a person |
| Assignments and essays with a checklist, marking scheme and example answer, shown after submitting | Marks, comments, rewrites and reports (P17 and P18 in part, D02, W04, W12) |
| Mistake Book, flashcards, revision tasks | The team of assistants on a course |

- **One setting, `STAFF_HELP`**, is off when it is missing. `GET /learning-options` tells the pages. While it is off, every part B request answers `FEATURE_UNAVAILABLE`, no menu shows its pages, and `finish` refuses a test or task with `staff` as its marker (`VALIDATION_FAILED`).
- **Nothing in part A may depend on part B.** If the client says no, part B is not built, and nothing else changes.
- **Turning it off later** hides open questions and work that waits for marks. Released reports stay readable.

## Rules for everything

The rules of [api-v1.md](api-v1.md) apply, and these:

- **Access is checked on the server at each request**, with `app.has_course_access`. A student opens an item only if their access to its course is active **and** the course version they see names it. Anything else is `NOT_FOUND`.
- **The version they see** is the published one. For a withdrawn course it is the last published one, because its students keep it. So nothing that was not approved ever reaches a student.
- **When the access ends**, everything of the course is `NOT_FOUND` at the next request. The student's own words stay, as "Notes" says.
- **An item belongs to one course for ever.** That covers videos, documents, tests and tasks. Bank questions belong to their tutor and can be used in any of their courses.
- **A finished version never changes.** Documents, questions, tests and tasks have one draft and numbered versions. Attempts, submitted work and notes keep the number they were made with.
- **Learning content never appears in a public reply**, a search, a cache, a log, a trace, an email or a notification. Replies about it carry `Cache-Control: private, no-store`.
- **Answers and marking schemes** never leave the server before the attempt or work is submitted, not even as an empty field.
- **Someone else's record** is `NOT_FOUND`. That includes another tutor's course.
- **Every `POST` needs an `Idempotency-Key`.** Where the page makes the identifier, the same identifier also makes only one record.
- **`version` and `revision`** are the last ones read. An older one is a `CONFLICT`, and nothing is overwritten. A repeated save by the same person, with the same content, succeeds.
- **Every list has a limit** and each student's lists show only their own.
- **No timer.** What depends on time is judged at each read, by the database's clock. A day is a day in Hong Kong.

## Defaults that nobody has confirmed

Each is one setting on the server, so that a change is one line.

| Subject | Default |
| --- | --- |
| Playing at the same time | 2 videos for each student. A third is `CONFLICT` until another has been quiet for 60 seconds. |
| How long a player's address works | The length of the video and 30 minutes more, 1 hour at least |
| A lesson is done | When the student says so, or 90% of its video is watched |
| After the end of a timed test | 10 seconds are allowed for answers on their way |
| Largest files | In `filePurposes` |
| Files that were never finished or used | Removed after 7 days, at the next job |
| Notes, cards, folders | 5,000, 5,000 and 100 for each student |

## Files

1. `POST /files` says what is coming. The reply has the address to send it to.
2. The page sends the bytes with one `PUT`, and shows real progress (U06).
3. `POST /files/{id}/complete`. The server checks the size, looks at the real content, and checks for harmful files. The state becomes `checking`, then `ready` or `refused`.
4. The page asks `GET /files/{id}` until it is final, for 2 minutes at most, and then offers to look again.

- **Only a `ready` file can be used**, and only for its purpose. Any other is `VALIDATION_FAILED`.
- **`GET /files/{id}/content`** is on our own site and checks access each time. It supports parts of a file (`Range`), sends `nosniff`, and never a storage address. A document's file with `?download=1` needs `canDownload`, otherwise it is `ACTION_FORBIDDEN`. Someone who can read a file on a screen can always copy it, so the page never promises that they cannot.
- **Who may read it:** its sender; a student whose course, attempt or task shows it now; the course's owner and approver; and in part B the owner and team, for work and questions in their course.
- **Names** are shown to people but never used as a place in storage.
- **Storage** is one private bucket, behind one interface. **The local stand-in** is the folder `LOCAL_FILES_DIR`. It refuses to run in production.
- **The check for harmful files** is a second interface. Its stand-in accepts everything except a file that holds the standard EICAR test text. In production, uploads are `FEATURE_UNAVAILABLE` until both are real.

## Videos

- **States:** `waiting` for the file, `processing`, `ready`, or `failed` with a new try by `POST /videos/{id}/upload`.
- **The page uploads straight to the video company**, by the way that `upload` says. Our server never carries a real video.
- **`ready` comes only from the company**: a signed message, or its answer when our server asks. `GET /videos/{id}` asks at most every 30 seconds while a video is not final. The entrance for its messages is Sukhad's to design. It checks the signature over the raw body first, and has no page.
- **A video is never replaced in place.** The tutor uploads a new one and puts it in the lesson, so that approval sees it.
- **Captions** are WebVTT text. The page shows them as the transcript. They work with the player only once the company has them too.
- **The local stand-in** keeps the uploaded file, calls it ready when asked, and serves it from this site. It refuses to run in production, and its results are never called tests of the real company.

## What a lesson holds

`materials` in a lesson of the course draft names a video, and numbered versions of documents, tests and tasks.

- **`submit`, `approve` and `publish`** also check that each belongs to this course, is not archived, and is ready or finished. If not, the reply is `VALIDATION_FAILED` on that lesson's `materials`.
- **A course can still be published without materials**, as in S03. The course page counts nothing that is not there.
- **A change of any material is a change of the course.** The tutor finishes a new version, names it in the lesson and submits the course again. Until it is approved, students keep the old one.
- **The approver opens each one** with `GET /managed-courses/{id}/materials/{materialId}`, answers included.
- **An item that a working or published course version names** cannot be archived (`ACTION_FORBIDDEN`).
- **The body limit** for a course draft stays 256 KB.

## Watching and progress

- **`POST …/playback`** checks access and gives a short-lived player. **`PUT /playbacks/{id}/progress`** checks access again. When it is `NOT_FOUND`, the page stops the video. An address that was already given can still work until it ends. That is a limit of the video company, and the handoff must say so.
- **Watched parts are joined together**, so watching the same minute twice counts once.
- **The place to resume** belongs to the playback that started last. An older tab or device adds what it watched, but never moves the place.
- **More watched time than time that has passed, at double speed,** is cut down.
- **For refunds:** "no more than half of the course watched" uses `watchedPercent` in `GET /managed-refunds/{id}/usage`. The browser reports watching, so someone could hide it. That is why staff also see lessons opened, documents opened and tests started, which the server knows by itself. Nothing is refused or paid back by itself.

## Reading and notes

- **A note belongs to one version of a document.** After a new version, old notes still open on the old one, and `update` says that there is a newer one. Nobody moves a note by guessing.
- **`documentUpdated`** is sent once for each student and version, when a course version with a newer document is published, to those who opened the old one.
- **Notes are private.** No staff request returns them.
- **After the access ends**, `text` stays readable and can be deleted. `quote` is null, and the place does not open.
- **A bookmark** is a note of kind `bookmark`. "Saved Resources" lists those, and "My Notebook" the rest.

## Question bank and tests

- **`finish`** needs one complete language in every part, the rights, and right options that exist. In a `number` part, the tolerance is not negative.
- **A test names numbered questions.** `finish` freezes that list. It needs at least one question, and all of them finished.
- **A `practice` test** in an active course can be started as a test, and also feeds "Practice", where the student chooses a topic.
- **`correct`** repairs a wrong answer key. It needs `requireProof` and a reason, and is recorded. Submitted attempts that used the wrong version are marked again by a job. The result shows the marks before, and the student gets `resultCorrected`. Nothing else in the question may change with it: the text, options and marks stay.
- **Math** is LaTeX inside the text. The page shows it with KaTeX, with trust off, and never puts text into the page as HTML.

### Importing

- **A CSV in UTF-8**, with `importColumns` as its first row, 500 rows at most. One row is one question with one part, in one language. Rows with the same `translation_group` are one question in two languages.
- **Values:** `locale` is `en` or `zh-HK`. `type` is `choice`, `number` or `written`. `subject` is a subject's key, `domain` is the topic. `options_json` is `["…"]`. `answer_json` is `{"correct":[1]}` counted from 1, `{"value":"12","tolerance":"0","unit":""}`, or `{"guide":"…"}`. All take `"marks"`, which is 1 if missing. `source_rights` is a value of `rightsKinds`, a colon and a note. `status` is `draft` or `ready`.
- **Checking saves no question.** `commit` saves all of them or none, and only if nothing was rejected.
- **The same `external_id` from the same tutor** is a duplicate and is skipped. So the same file twice changes nothing.
- **Cells are only ever text.** One that starts with `=`, `+`, `-` or `@` is a warning, and the error report writes it so that no spreadsheet runs it.

## Attempts and results

- **Starting** freezes the questions, their order, the marks and the end time. One attempt of a test can be open at a time. A second start is a `CONFLICT`.
- **The server owns the end.** There is no pause. An attempt whose time has ended is submitted by the next request that touches it, with the answers it has.
- **An answer has a `revision`.** The page saves after each change, shows "Saved" only after the reply, and keeps trying with the same content after a lost connection. Two tabs with different answers give one `CONFLICT`, and the page shows both.
- **An answer after the end** is `ACTION_FORBIDDEN`. An answer to an attempt that was submitted is a `CONFLICT`.
- **`submit` happens once.** A second one gives the same result.
- **Marking:** `choice` needs exactly the right options. `number` accepts a difference up to the tolerance, counted exactly and never in binary fractions. Nothing gives negative marks.
- **Written answers** are marked by the student against the scheme (`selfMarks`), counted apart. In part B they wait for staff, and the result is `provisional` until then.
- **Extra time** of 25% or 50% is the student's own choice, and the result says so. We never ask why, because the reason may be about someone's health.
- **Before the result**, `GET /attempts/{id}` has no answer in it. After submitting, it is a `CONFLICT` and the page goes to the result.
- **After the access ends**, the list still shows the marks. The questions do not open.

## Mistakes, revision tasks and flashcards

- **A wrong or missing answer** to a `choice` or `number` part puts it in the Mistake Book when the attempt is submitted, once for each part, with every later try. A right answer later does not remove it. The student resolves it.
- **Trying again** starts an attempt from the chosen mistakes, on the latest version of each question.
- **A revision task** is a line with a date. The study planner in S08 takes them over. This is the task that W06 updates.
- **A card's box** decides when it comes back (`cardBoxDays`). `again` moves it to box 0, `hard` keeps it, but at least in box 1, `good` moves it up one, and `easy` two. `dueOn` is today in Hong Kong and the days of the new box. A new card is in box 0 and due today.

## Tasks and written work

- **An `essay` is in the Writing Studio** and an `assignment` under Assignments. The rules are the same.
- **`dueAt`** is counted from the start of the student's own access. `refuse` makes a late submission `ACTION_FORBIDDEN`. The other two accept it, and `acceptAndMarkLate` sets `isLate`.
- **`submit`** makes version 1, 2 and so on, with the time from the server. An empty one is `VALIDATION_FAILED`. The draft stays, so the student can improve it. With `self`, they can submit again at any time.
- **The marking scheme and example answer** appear after the first submission, never before.
- **Words** are counted by the page, for the student only.
- **No automatic judgement of writing.** The page counts and compares. It never gives a mark or says that the grammar is good.
- **A picture of handwriting** is kept as a file. Nothing reads its text.

# Part B: staff help

## Who may see what

- **The owner of a course** and the assistants they chose see its questions and work. Nobody else does, Super admins included.
- **Nobody answers or marks their own.** It is `ACTION_FORBIDDEN`.
- **Removing someone from the team, or their workspace,** takes effect on their next request.
- **Staff see the student's name**, and no email, phone or order.

## Questions to a tutor

- **A question keeps its place**: the lesson and time, or the document's version and page, and the course version. The reply's notification opens that place. If it is gone, `canOpenPlace` is false and the page says so.
- **During an open test**, a question about its part is `ACTION_FORBIDDEN`.
- **States** work as for tickets. `escalate` passes it to the owner, and only an assistant is offered it. A private note never reaches a student.

## Marking and reports

| State | Who acts | Next |
| --- | --- | --- |
| `waiting` | Anyone in the team | `take` |
| `inProgress` | The person who took it | `giveBack`; an assistant uses `sendToTutor`; the owner uses `release` or `askRewrite` |
| `ready` | The owner | `take`, then as above |
| `released` | The owner | `correct` |

- **`submission.mark`** is needed for everything, and **`grade.release`** for `release`, `askRewrite` and `correct`. So an assistant never releases a mark, whatever they send.
- **`release`** needs marks for every criterion, up to its maximum. It makes the report, the notification and the outbox row together, or none of them. For a test it makes the result `final`, sends `resultReady`, and there is no report.
- **`askRewrite`** also makes a report, with `asksRewrite`. The student submits a new version, which waits for marks by itself.
- **A newer submission** does not replace an older one. Each version is marked, or left, by itself.
- **A report never changes.** `correct` makes a new one with the next number. The old one then says that it was replaced, and what was still queued for it is `revoked`.
- **A student can ask for another look** once for each report, with a message. The work then shows as disputed.
- **"Send report"** releases it, which always tells the student on the site. The tutor can also have an email sent. `POST /managed-reports/{id}/send` does that later, or again on purpose.
- **Only the student gets it** (decision 13), at the address of their account. No request names an address. The email holds no mark, comment or title of the work, and links to the page behind sign-in. There is no secret link, so none can expire or leak. This replaces the "expiring link" of the brief.
- **One email for each report**, unless `isResend` is true. A double press sends one. Access is checked again when it is sent.
- **`delivered`** is only used if the mail company tells us. Until Brevo is connected, an email stops at `sent`.
- **The PDF** holds the same report in the chosen language, with real text and Chinese letters. It is made on request, behind the same check.

# Requests

Every address starts with `/api/v1`. The usual errors are not repeated. "Course" means active access to it. `?locale=` is `localeQuerySchema`.

## Anyone signed in

| Request | Sends | Success |
| --- | --- | --- |
| `GET /learning-options` | None | `learningOptionsSchema` |
| `POST /files` | `newFileRequestSchema` | 201, `newFileResponseSchema`. `FEATURE_UNAVAILABLE`, `RATE_LIMITED`. A student: `studentWork`, and `doubtPicture` in part B. `course.edit`: the others, except `questionImport`, which needs `bankQuestion.import`. |
| `POST /files/{id}/complete` | None | `fileSchema`, also when repeated. `CONFLICT` if the bytes are not there. |
| `GET /files/{id}` | None | `fileSchema` |
| `GET /files/{id}/content` | `?download=1` | The bytes |

## A student: lessons and reading

| Request | Sends | Success | Errors besides the usual |
| --- | --- | --- | --- |
| `GET /student-home?locale=` | None | `studentHomeSchema` | None |
| `GET /my-courses/{courseId}?locale=` | None | `studentCourseSchema` | `NOT_FOUND` |
| `GET /my-courses/{courseId}/lessons/{lessonId}?locale=` | None | `studentLessonSchema` | `NOT_FOUND`, also while access is upcoming |
| `PUT /my-courses/{courseId}/lessons/{lessonId}/done` | `lessonDoneRequestSchema` | 204 | `NOT_FOUND` |
| `POST /my-courses/{courseId}/lessons/{lessonId}/playback` | None | 201, `playbackSchema` | `NOT_FOUND`, `CONFLICT` for too many at once, `FEATURE_UNAVAILABLE`, `RATE_LIMITED` |
| `PUT /playbacks/{id}/progress` | `progressRequestSchema` | `progressResponseSchema` | `NOT_FOUND` |
| `GET /documents` | `documentsQuerySchema` | `documentsResponseSchema` | None |
| `GET /documents/{id}` | `documentQuerySchema` | `studentDocumentSchema` | `NOT_FOUND` |
| `PUT /documents/{id}/place` | `documentPlaceRequestSchema` | 204 | `NOT_FOUND` |
| `GET /notes` | `notesQuerySchema` | `notesResponseSchema` | None |
| `POST /notes?locale=` | `createNoteRequestSchema` | 201, `noteSchema` | `NOT_FOUND` for the place, `ACTION_FORBIDDEN` when full |
| `PUT /notes/{id}?locale=` | `saveNoteRequestSchema` | `noteSchema` | `NOT_FOUND`, `CONFLICT` |
| `DELETE /notes/{id}` | None | 204, also when repeated | None |
| `GET /note-folders` | None | `foldersResponseSchema` | None |
| `PUT /note-folders/{id}` | `saveFolderRequestSchema` | `folderSchema` | `ACTION_FORBIDDEN` when full |
| `DELETE /note-folders/{id}` | None | 204, also when repeated | None |

## A student: tests and revision

| Request | Sends | Success | Errors besides the usual |
| --- | --- | --- | --- |
| `GET /tests` | `testsQuerySchema` | `testsResponseSchema` | None |
| `GET /practice-topics?locale=` | None | `practiceTopicsResponseSchema` | None |
| `GET /attempts` | `attemptsQuerySchema` | `attemptsResponseSchema` | None |
| `POST /attempts?locale=` | `startAttemptRequestSchema` | 201, `attemptSchema` | `NOT_FOUND`, `CONFLICT`, `ACTION_FORBIDDEN` when none are left |
| `GET /attempts/{id}?locale=` | None | `attemptSchema` | `NOT_FOUND`, `CONFLICT` once submitted |
| `PUT /attempts/{id}/answers/{partId}` | `saveAnswerRequestSchema` | `savedAnswerSchema` | `NOT_FOUND`, `CONFLICT`, `ACTION_FORBIDDEN` after the end |
| `POST /attempts/{id}/submit?locale=` | None | `resultSchema`, also when repeated | `NOT_FOUND` |
| `GET /attempts/{id}/result?locale=` | None | `resultSchema` | `NOT_FOUND`, `CONFLICT` while open |
| `PUT /attempts/{id}/self-marks/{partId}?locale=` | `selfMarkRequestSchema` | `resultSchema` | `NOT_FOUND`, `ACTION_FORBIDDEN` for a part that is not self-marked |
| `GET /mistakes` | `mistakesQuerySchema` | `mistakesResponseSchema` | None |
| `PUT /mistakes/{id}?locale=` | `saveMistakeRequestSchema` | `mistakeSchema` | `NOT_FOUND`, `CONFLICT` |
| `GET /revision-tasks` | `revisionTasksQuerySchema` | `revisionTasksResponseSchema` | None |
| `POST /revision-tasks` | `createRevisionTaskRequestSchema` | 201, `revisionTaskSchema` | `NOT_FOUND` for what it is about |
| `PUT /revision-tasks/{id}` | `saveRevisionTaskRequestSchema` | `revisionTaskSchema` | `NOT_FOUND`, `CONFLICT` |
| `DELETE /revision-tasks/{id}` | None | 204, also when repeated | None |
| `GET /flashcards` | `flashcardsQuerySchema` | `flashcardsResponseSchema` | None |
| `POST /flashcards` | `createFlashcardRequestSchema` | 201, `flashcardSchema` | `NOT_FOUND` for the note, `ACTION_FORBIDDEN` when full |
| `PUT /flashcards/{id}` | `saveFlashcardRequestSchema` | `flashcardSchema` | `NOT_FOUND`, `CONFLICT` |
| `POST /flashcards/{id}/ratings` | `rateFlashcardRequestSchema` | `flashcardSchema` | `NOT_FOUND`, `CONFLICT` |
| `DELETE /flashcards/{id}` | None | 204, also when repeated | None |

## A student: tasks

| Request | Sends | Success | Errors besides the usual |
| --- | --- | --- | --- |
| `GET /tasks` | `tasksQuerySchema` | `tasksResponseSchema` | None |
| `GET /tasks/{id}?locale=` | None | `studentTaskSchema` | `NOT_FOUND` |
| `PUT /tasks/{id}/draft?locale=` | `saveWorkRequestSchema`, 256 KB | `savedWorkSchema` | `NOT_FOUND`, `CONFLICT` |
| `POST /tasks/{id}/submit?locale=` | `submitWorkRequestSchema` | `studentTaskSchema` | `NOT_FOUND`, `CONFLICT`, `ACTION_FORBIDDEN` when late or being marked |
| `PUT /tasks/{id}/versions/{number}/self-check?locale=` | `selfCheckRequestSchema` | `studentTaskSchema` | `NOT_FOUND` |

## A tutor, for their own courses

| Request | Needs | Sends | Success | Errors besides the usual |
| --- | --- | --- | --- | --- |
| `GET /managed-courses/{id}/materials` | `course.edit` | None | `availableMaterialsSchema` | `NOT_FOUND` |
| `GET /managed-courses/{id}/materials/{materialId}` | `course.edit`, or `course.approve` for one that the working or live version names | `materialReviewQuerySchema` | `materialReviewSchema` | `NOT_FOUND` |
| `GET /videos` | `video.manage` | `courseItemsQuerySchema` | `managedVideosResponseSchema` | `NOT_FOUND` for the course |
| `POST /videos` | `video.manage` | `createVideoRequestSchema` | 201, `videoUploadResponseSchema` | `NOT_FOUND`, `FEATURE_UNAVAILABLE`, `PROVIDER_UNAVAILABLE` |
| `GET /videos/{id}` | `video.manage` | None | `managedVideoSchema` | `NOT_FOUND` |
| `PUT /videos/{id}` | `video.manage` | `saveVideoRequestSchema` | `managedVideoSchema` | `NOT_FOUND`, `CONFLICT` |
| `POST /videos/{id}/upload` | `video.manage` | None | `videoUploadResponseSchema` | `NOT_FOUND`, `CONFLICT` once processing or ready, `PROVIDER_UNAVAILABLE` |
| `POST /videos/{id}/actions` | `video.manage` | `videoActionRequestSchema` | `managedVideoSchema` | `NOT_FOUND`, `CONFLICT`, `ACTION_FORBIDDEN` |
| `PUT /videos/{id}/captions/{language}` | `video.manage` | `captionsRequestSchema`, 1 MB | `managedVideoSchema` | `NOT_FOUND`, `PROVIDER_UNAVAILABLE` |
| `DELETE /videos/{id}/captions/{language}` | `video.manage` | None | `managedVideoSchema` | `NOT_FOUND`, `PROVIDER_UNAVAILABLE` |
| `POST /videos/{id}/preview` | `video.manage`, or `course.approve` as above | None | `videoPreviewSchema` | `NOT_FOUND`, `CONFLICT` until ready |
| `GET /managed-documents` | `course.edit` | `courseItemsQuerySchema` | `managedDocumentsResponseSchema` | `NOT_FOUND` for the course |
| `POST /managed-documents` | `course.edit` | `createDocumentRequestSchema` | 201, `managedDocumentSchema` | `NOT_FOUND` |
| `GET`, `PUT /managed-documents/{id}` | `course.edit` | `saveDocumentRequestSchema` | `managedDocumentSchema` | `NOT_FOUND`, `CONFLICT` |
| `POST /managed-documents/{id}/actions` | `course.edit` | `courseItemActionSchema` | `managedDocumentSchema` | `NOT_FOUND`, `CONFLICT`, `ACTION_FORBIDDEN` |
| `GET /bank-questions` | `bankQuestion.edit` | `bankQuestionsQuerySchema` | `bankQuestionsResponseSchema` | None |
| `POST /bank-questions` | `bankQuestion.edit` | `createQuestionRequestSchema`, 256 KB | 201, `bankQuestionSchema` | None |
| `GET`, `PUT /bank-questions/{id}` | `bankQuestion.edit` | `saveQuestionRequestSchema`, 256 KB | `bankQuestionSchema` | `NOT_FOUND`, `CONFLICT` |
| `POST /bank-questions/{id}/actions` | `bankQuestion.edit`, and proof for `correct` | `questionActionRequestSchema` | `bankQuestionSchema` | `NOT_FOUND`, `CONFLICT`, `ACTION_FORBIDDEN` |
| `GET /question-imports` | `bankQuestion.import` | `pageQuerySchema` | `questionImportsResponseSchema` | None |
| `POST /question-imports` | `bankQuestion.import` | `startImportRequestSchema` | 201, `questionImportSchema` | `NOT_FOUND` |
| `GET /question-imports/{id}` | `bankQuestion.import` | None | `questionImportSchema` | `NOT_FOUND` |
| `POST /question-imports/{id}/commit` | `bankQuestion.import` | `commitImportRequestSchema` | `questionImportSchema` | `NOT_FOUND`, `CONFLICT`, `ACTION_FORBIDDEN` |
| `POST /question-imports/{id}/reverse` | `bankQuestion.import` | `reverseImportRequestSchema` | `questionImportSchema` | `NOT_FOUND`, `CONFLICT`, `ACTION_FORBIDDEN` |
| `GET /managed-tests` | `course.edit` | `courseItemsQuerySchema` | `managedTestsResponseSchema` | `NOT_FOUND` for the course |
| `POST /managed-tests` | `course.edit` | `createTestRequestSchema` | 201, `managedTestSchema` | `NOT_FOUND` |
| `GET`, `PUT /managed-tests/{id}` | `course.edit` | `saveTestRequestSchema` | `managedTestSchema` | `NOT_FOUND`, `CONFLICT` |
| `POST /managed-tests/{id}/actions` | `course.edit` | `courseItemActionSchema` | `managedTestSchema` | `NOT_FOUND`, `CONFLICT`, `ACTION_FORBIDDEN` |
| `GET /managed-tasks` | `course.edit` | `courseItemsQuerySchema` | `managedTasksResponseSchema` | `NOT_FOUND` for the course |
| `POST /managed-tasks` | `course.edit` | `createTaskRequestSchema`, 256 KB | 201, `managedTaskSchema` | `NOT_FOUND` |
| `GET`, `PUT /managed-tasks/{id}` | `course.edit` | `saveTaskRequestSchema`, 256 KB | `managedTaskSchema` | `NOT_FOUND`, `CONFLICT` |
| `POST /managed-tasks/{id}/actions` | `course.edit` | `courseItemActionSchema` | `managedTaskSchema` | `NOT_FOUND`, `CONFLICT`, `ACTION_FORBIDDEN` |

## Finance and Super admins

| Request | Needs | Success | Errors besides the usual |
| --- | --- | --- | --- |
| `GET /managed-refunds/{id}/usage` | `refund.approve` | `refundUsageSchema` | `NOT_FOUND` |

## Part B

All answer `FEATURE_UNAVAILABLE` while `STAFF_HELP` is off, except reading a released report and its PDF.

| Request | Needs | Sends | Success | Errors besides the usual |
| --- | --- | --- | --- | --- |
| `GET /doubts` | Student | `doubtsQuerySchema` | `doubtsResponseSchema` | None |
| `POST /doubts?locale=` | Student, course | `askDoubtRequestSchema` | 201, `doubtSchema` | `NOT_FOUND`, `ACTION_FORBIDDEN`, `RATE_LIMITED` |
| `GET /doubts/{id}?locale=` | Student | None | `doubtSchema` | `NOT_FOUND` |
| `POST /doubts/{id}/messages?locale=` | Student, course | `doubtMessageRequestSchema` | `doubtSchema` | `NOT_FOUND`, `RATE_LIMITED` |
| `POST /doubts/{id}/close?locale=` | Student | None | `doubtSchema`, also when repeated | `NOT_FOUND` |
| `POST /tasks/{id}/versions/{number}/dispute?locale=` | Student, course | `disputeRequestSchema` | `studentTaskSchema` | `NOT_FOUND`, `ACTION_FORBIDDEN` |
| `GET /reports/{id}` | Its student | None | `reportSchema` | `NOT_FOUND` |
| `GET /reports/{id}/pdf?locale=` | Its student, or the course's owner | None | A PDF | `NOT_FOUND` |
| `GET`, `PUT /managed-courses/{id}/team` | `course.edit`, the owner | `saveTeamRequestSchema` | `courseTeamSchema` | `NOT_FOUND`, `CONFLICT` |
| `GET /teaching-assistants` | `course.edit` | `pageQuerySchema` | `teachingAssistantsResponseSchema` | None |
| `GET /managed-doubts` | `doubt.answer` | `managedDoubtsQuerySchema` | `managedDoubtsResponseSchema` | None |
| `GET /managed-doubts/{id}?locale=` | `doubt.answer` | None | `managedDoubtSchema` | `NOT_FOUND` |
| `POST /managed-doubts/{id}/messages?locale=` | `doubt.answer` | `staffDoubtMessageRequestSchema` | `managedDoubtSchema` | `NOT_FOUND`, `ACTION_FORBIDDEN` |
| `POST /managed-doubts/{id}/actions?locale=` | `doubt.answer`, and `doubt.escalate` for that | `doubtActionRequestSchema` | `managedDoubtSchema` | `NOT_FOUND`, `CONFLICT`, `ACTION_FORBIDDEN` |
| `GET /marking` | `submission.mark` | `markingQuerySchema` | `markingResponseSchema` | None |
| `GET /marking/{id}` | `submission.mark` | None | `markingSchema` | `NOT_FOUND` |
| `PUT /marking/{id}/draft` | `submission.mark`, and has taken it | `saveMarkingRequestSchema`, 1 MB | `markingSchema` | `NOT_FOUND`, `CONFLICT`, `ACTION_FORBIDDEN` |
| `POST /marking/{id}/actions` | `submission.mark`, or `grade.release` | `markingActionRequestSchema` | `markingSchema` | `NOT_FOUND`, `CONFLICT`, `ACTION_FORBIDDEN` |
| `GET /managed-reports/{id}` | `report.send`, the owner | None | `managedReportSchema` | `NOT_FOUND` |
| `POST /managed-reports/{id}/send` | `report.send`, the owner | `sendReportRequestSchema` | `managedReportSchema` | `NOT_FOUND`, `CONFLICT`, `ACTION_FORBIDDEN` for a replaced one |

`release` and `correct` need `recordChange` in the same transaction. `correct` also needs `requireProof`.

## Page addresses

The menu destinations exist already in `src/contracts/routes.ts`. The commit that adds this contract adds the pages that are opened from links. A course that a student owns is addressed by its identifier, because a withdrawn course has no public address.

## Left out

| Left out | Where it goes |
| --- | --- |
| Live classes, attendance, replays | Never, by decision 34 |
| Countdown to the exam, study plan, weekly performance, certificates | S08. The exam dates need a checked source. |
| Reminders by email, quiet hours | S13 |
| Release dates for lessons, bundles of extra files | Not asked for yet. A small addition to the course version later. |
| Generated captions, offline reading, watermarks | Each costs money or needs its own decision |
| XLSX import, dragging answers, drawing answers | CSV and pictures cover the first need |
| Reading handwriting, automatic feedback on writing | S12, with AI |
| Extra time that staff give to one student | It would record something about their health. It needs the privacy work first. |
| Video figures, storage and cost, all videos in one list for Super admins | S13 |
| Notes published by a Content manager | S13. In these stages the tutor's course is the only way to a document. |
