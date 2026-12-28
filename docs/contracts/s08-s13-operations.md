# S08 to S13 contract: planning, community, daily game, AI and running the site

Status: proposed by Eshan Jain on 27 December 2026, and answered by Sukhad Sahay's side on the same day with the changes in this commit. **It is settled when Eshan's side has taken this commit.** It has no pull request of its own: both sides take the same commits, and they reach `staging` with the one pull request for S08 to S13. The way of working is in the [plan](../operations/s08-s13-plan.md).

It covers P07d, P09c, P11b, P12d, P13d, P19, P20a, P20b, P22, P23, P25a, P25b, P25c, P26b, P28b, P29a, P29b, P30a, P30b, P30c, D03a, D03b, D04, U02, U03, U09, R02 to R07, R09, W03, W07 and W11. **S11 has nothing in it:** the client dropped live classes (decision 34, [record 0015](../architecture/decisions/0015-no-live-classes.md)). Table and function design is Sukhad's.

| Formats | File in `src/contracts/` |
| --- | --- |
| Study plan, study time, exam dates, reviewed data that staff enter | `planner.ts` |
| A student's figures, weekly and monthly reports, a course's figures | `performance.ts` |
| Programmes, rules, scenarios, comparison | `jupas.ts` |
| Certificates and achievements | `certificates.ts` |
| Boards, threads, replies, reports, moderation | `community.ts` |
| Queues, passing on, templates, satisfaction, opening hours | `support-desk.ts` |
| Daily game, its questions and sets | `daily-game.ts` |
| AI tutor, AI drafts, AI settings, help chat | `assistant.ts` |
| Learners, access, exports, library, media, menus, audit, settings, status, analytics | `operations.ts` |
| Campaigns, banners, announcements | `campaigns.ts` |
| Settlement, disputes, earnings, reports, subscriptions, referrals | `finance.ts` |
| Preferences, personal data requests, policy changes, feedback | `requests.ts` |

The made-up examples both sides test with are in `tests/support/operations-examples.ts`.

**What this commit changes in files that existed:** six destinations and their pages in `routes.ts`, ten permissions, nine kinds of notification, four kinds of failed email, two file purposes, and `dailyGame` in `courseIncludes`. Each has only what it needs to compile: a name in both languages, an icon, a place in the menu's order. No page, request or table is built. No menu shows the new entries, because `built-destinations.ts` does not name them.

## Rules for everything

The rules of [api-v1.md](api-v1.md) and [s05-s07-learning.md](s05-s07-learning.md) apply, and these:

- **Someone else's record** is `NOT_FOUND`, also for staff who do not have that record's course, ticket or area.
- **Every `POST` needs an `Idempotency-Key`.** Where the page makes the identifier, the same identifier also makes only one record.
- **`version` and `revision`** are the last ones read, and an older one is a `CONFLICT`. Version 0 means that nothing was saved yet.
- **`actions` and `can…`** only tell the page what to show. The server checks again.
- **No timer decides anything.** What depends on time is judged at each read, by the database's clock. A day, a week and a month are those of Hong Kong. Only sending an email at a set time needs the queue, which can wake the server later.
- **`FEATURE_UNAVAILABLE`** is the answer of every part that is switched off, and no menu shows its pages.
- **Sensitive changes** need `requireProof` and a reason, and are recorded with `recordChange` in the same transaction. The tables below mark them with **P**.
- **A figure says what it was worked out from.** Too little is `insufficient` and unknown is null. Neither is ever shown as zero, and nothing is estimated.
- **Private words** (answers, essays, notes, posts that were hidden, tickets, chats) never appear in a log, a trace, an email, a notification, an export or an analytics figure.
- **Lists of a person's own records** carry `Cache-Control: private, no-store`.

## S08: planning, performance, JUPAS and certificates

| Request | Who | What |
| --- | --- | --- |
| `GET /study-plan`, `PUT /study-plan` | Student | Settings and reminders |
| `GET /study-plan/entries` | Student | Up to 42 days, with deadlines and exam dates |
| `POST /study-plan/entries`, `PUT /study-plan/entries/{id}`, `DELETE /study-plan/entries/{id}` | Student | Add, move, change, finish, remove |
| `POST /study-plan/proposals`, `POST /study-plan/proposals/{id}/accept` | Student | Work out a plan or a catch-up, look at it, then accept |
| `POST /study-sessions` | Student | Time from the timer |
| `GET /exam-dates` | Signed in | Reviewed dates |
| `GET /managed-exam-dates`, `POST /managed-exam-dates`, `GET /managed-exam-dates/{id}`, `PUT /managed-exam-dates/{id}`, `POST /managed-exam-dates/{id}/actions` | `referenceData.edit`, `referenceData.publish` | Enter, review, publish |
| `GET /performance` | Student | Figures for 7, 30, 90 or 365 days |
| `GET /performance/periods`, `GET /performance/periods/{key}` | Student | Weekly summary and monthly report |
| `GET /managed-courses/{id}/performance`, `GET /managed-courses/{id}/students` | The course's tutor and team | Only what belongs to this course |
| `GET /jupas/programmes`, `GET /jupas/programmes/{code}` | Student | Search and one programme |
| `GET /jupas/plan`, `PUT /jupas/plan` | Student | Scenarios, choices, checklist |
| `POST /jupas/comparisons` | Student | One scenario against programmes. Saves nothing. |
| `GET /managed-jupas`, `POST /managed-jupas`, `GET /managed-jupas/{id}`, `PUT /managed-jupas/{id}`, `POST /managed-jupas/{id}/actions` | `referenceData.edit`, `referenceData.publish` | One release of data for one year |
| `GET /managed-jupas/{id}/programmes`, `PUT /managed-jupas/{id}/programmes/{code}`, `DELETE /managed-jupas/{id}/programmes/{code}?revision=`, `POST /managed-jupas/{id}/check` | `referenceData.edit` | Its programmes, and trying a rule |
| `GET /certificates`, `POST /certificates` | Student | Own certificates, and getting one |
| `GET /achievements` | Student | Milestones |
| `GET /certificate-checks/{code}` | Anyone | Is this certificate real |
| `GET /managed-certificates`, `POST /managed-certificates/{id}/revoke` **P** | `certificate.revoke` | Find and revoke |

**The study plan**

- **It is worked out by rules, not by AI**, so the same settings, dates and results give the same proposal. The order is: overdue and due tasks, topics the student named as weak, topics with most mistakes in 30 days, the next lesson of each course, then an even spread over the subjects. In the last 30 days before an exam, its subject goes first.
- **A plan never fills more than the time of a day.** What does not fit is in `notPlaced`, and a day that the student's own entries overfill is in `overloadedDays`. The page shows both before "Accept". Nothing is overloaded in silence.
- **`isKept`** is set as soon as the student adds, moves or changes an entry. A proposal never touches those, nor finished ones, nor days before today. A removed entry of the plan does not come back for the same thing.
- **Accepting is all or nothing**, and a second accept of the same proposal changes nothing.
- **Revision tasks become part of the planner.** Their four requests stay. An open revision task with a date is planned as an entry with `link.kind` `revisionTask`, and finishing one finishes the other, in the same transaction. The Mistake Book keeps its button "Add to my plan".
- **A deadline** comes from `GET /tasks` data and moves when the tutor changes it. It cannot be moved here.
- **Moving to another day** is `PUT` with the new `day`. Dragging is an extra, never the only way.
- **Reminders** are made at the first read after their time, with one key for each person, kind and day, so there is never a second one. With a queue, the same record also sends the email, if the student asked for emails.
- **Calendar file.** The page makes the `.ics` file itself from the entries it has. There is no address to subscribe to.
- **Study time** cannot overlap: a session that covers time already counted adds only the rest. One that ends in the future or is older than a day is `VALIDATION_FAILED`.

**Figures**

| Figure | Counted from |
| --- | --- |
| `watchedSeconds` | Parts watched, once each, on the day they were watched. S05 did not keep the day, so watching before S08 counts on the day its player was last heard from. |
| `timedSeconds` | Study sessions |
| `accuracy` | Marks of parts that the server or staff marked, out of the marks there were. Self-marked parts are left out. Final results only. At least 10 parts. |
| `mastery` of a topic | The same, for the last 20 marked parts of the topic. At least 5. |
| `secondsPerAnswer` | The middle value over answered parts. At least 10. |
| `activeDays` | Days with a lesson opened, an answer saved, a session, or work submitted |
| `lessonsDone` of a course | Lessons of the version the student sees |
| A finished period | Kept as it is at the first read or job that comes three days or more after its end, and then never changed. The page says so. |

- **A tutor sees only students with access to that course now, and only work of that course.** Never notes, posts, chats, plans, targets or another course. Assistants need the team of the course and staff help.
- **A target grade is the student's own wish.** No page says that a grade will be reached.

**Exam dates and JUPAS**

- **Nothing is typed in from memory.** Each release has a source with an address and the day it was compared. One person enters it with `referenceData.edit`, and another publishes it with `referenceData.publish`.
- **One published release for each year.** A new one replaces it, and `number` says which one a page used. While there is none, `data` or `source` is null, the lists are empty, and the page links to the official sites instead.
- **The engine** takes each step in order. A step takes the subjects with the highest `points × weight` that are allowed and not yet taken, where `weight` is the step's weight times the subject's own. Ties go to the subject that comes first in `dseSubjects`. M1/M2 counts as one subject. Results are whole hundredths, rounded half up once at the end. `exampleComparison` holds a worked example that both sides test with.
- **`isMet` and `score` are facts about the rule, and nothing more.** No page says "you will get in", gives a chance in percent, or colours a programme as safe. `earlierScores` are shown with their year, and beside the official link.
- **A programme with a rule that does not fit** has `scoreRule` null. Staff never bend a rule to fit.
- **Applied Learning and other languages** have scales of their own. They are listed by name and never counted, and the page says so beside the score.
- **Grades in a scenario** are private. No staff request returns them.

**Certificates**

- **Issued on request**, once for a course, when every lesson of the version the student sees is done and the access is active. A course with half its lessons done gives none.
- **It keeps the words it was issued with.** It names no grade, and is not a qualification. The page says so in both languages.
- **The check page** shows the name on the certificate, because whoever holds the code was given it. It is not listed for search engines, is limited per network, and a code cannot be guessed (60 bits).
- **A refund or revoked access** does not revoke a certificate. Only staff do, with a reason that the holder can read.
- **The page prints it** with its own print style. The server makes no PDF.

## S09: community and support

| Request | Who | What |
| --- | --- | --- |
| `GET /community/profile`, `PUT /community/profile` | Student, and tutors on their course boards | The name others see, and the guidelines |
| `GET /community/boards`, `PUT /community/boards/{id}/membership` | The same | Boards they may read |
| `GET /community/threads`, `POST /community/threads`, `GET /community/threads/{id}` | The same | The feed, search, one thread |
| `GET /community/threads/{id}/replies`, `POST /community/threads/{id}/replies` | The same | Replies |
| `PUT /community/threads/{id}/mine`, `PUT /community/threads/{id}/answer` | The same | Save, follow, mute, and "this answered it" |
| `PUT /community/posts/{id}`, `DELETE /community/posts/{id}`, `GET /community/posts/{id}/history` | The author. History: also moderators. | Change, delete, earlier texts |
| `PUT /community/posts/{id}/helpful`, `POST /community/posts/{id}/reports` | The same | Helpful, report |
| `GET /community/blocks`, `PUT /community/blocks/{authorId}` | The same | Block someone |
| `GET /community/decisions`, `POST /community/decisions/{id}/appeal` | The author | What was decided, and asking again |
| `GET /moderation-cases`, `GET /moderation-cases/{id}`, `POST /moderation-cases/{id}/actions` | `community.moderate` | The queue |
| `POST /moderation-cases/{id}/author` **P** | `learner.view`, Super admin only | Whose account it is, with a reason |
| `GET /managed-boards`, `POST /managed-boards`, `PUT /managed-boards/{id}` **P** | `community.manage` | Boards, slow mode, holding posts |
| `GET /support-options` | Anyone | Is anyone there now |
| `PUT /tickets/{id}/feedback` | The student | Stars and a comment |
| `GET /managed-cases`, `GET /managed-tickets/{id}/case`, `POST /managed-tickets/{id}/case/actions` | `ticket.view`, `ticket.reply`, `ticket.escalate` | Queue, priority, colleague, passing on |
| `GET /support-staff` | `ticket.reply` | Who can take a ticket |
| `GET /escalations`, `POST /escalations/{id}/answer` | Finance, the named course's tutor, or a Super admin | Questions from Support |
| `GET /reply-templates`, `POST /reply-templates`, `PUT /reply-templates/{id}` | `ticket.reply` | Texts to start from |
| `GET /support-report` | `analytics.view` in Support, or a Super admin | Times and satisfaction |

**Who reads what**

- **Only signed-in people with a complete profile** (decision 9). A visitor gets `UNAUTHENTICATED` for every community request, and no public page, search, site map or preview holds a post. The public reads DSE Insights.
- **Each read checks the board**, for the thread and for each reply, also by a direct address. A `global` board is for every student. A `subject` board is for everyone too. A `group` is for its members. A `course` board is for students with active access and the course's own team, and is apart from the global feed, its search and its notifications.
- **A parent of another thread** is `VALIDATION_FAILED` on `parentId`. The database refuses it as well.
- **Names.** Others see the pseudonym only. It is unique, can change every 30 days, and may not contain an email address, a phone number or a name of ours. A tutor has the badge `tutor` on their own course's board, and their public profile name. Staff see the pseudonym in a case, never the account. Finding the person behind it is `POST /moderation-cases/{id}/author`, for a Super admin, with a reason and an entry in the audit log.
- **Before the first post**, a person chooses a name and accepts the guidelines, the page `community`. While that page is not published, everyone can read and nobody can post.

**Posts**

- **Plain text**, up to 5,000 characters. No HTML and no files. An https address becomes a link with `rel="nofollow ugc noopener"`.
- **Held first.** A post with a phone number, an email address, a messaging name or more than two addresses waits as `held`, and only its author sees it. So does everything on a board with `isHeldFirst`. The page says that it waits.
- **Limits, the first proposal:** 5 threads and 30 replies a day, 1 post in 10 seconds, or the board's slow mode if that is longer. A `limited` person has 3 posts a day.
- **Editing** keeps the earlier text, and the earlier title of a thread, for the author and moderators. Everyone else sees that and when it was changed, because a student may have edited a phone number or a school out of it. **Deleting** by the author takes the words and the name away for everyone and leaves the gap. Moderators see the text for 30 days, for open cases.
- **Hidden and removed** posts leave lists, excerpts, search, counts, notifications and every kept copy at the next read. A thread whose first post is gone is `NOT_FOUND` for others.
- **Blocking** hides both people's posts from each other, on both sides, and stops notifications. A moderator's decision is not affected by it, and the team of a course still sees every post on its board.
- **Muting** a thread stops its notifications. **Following** sends `threadReply`, at most one unread for each thread.
- **Three reports by different people** hide a post until someone decides. Reports by `limited` people do not count for that.

**Moderation**

- **Every decision** has a reason that the author sees, a note that only staff see, and an entry in the audit log. Nobody decides about their own post.
- **An appeal** can be sent once, within 14 days, and another moderator decides it. If only one moderator exists, a Super admin does.
- **`unsafe`** goes to the top of the queue. The page shows the reader, at once and without waiting for a moderator, where to find help from a person. The numbers come from the published page, and staff check them.

**Support**

- **`tickets.ts` stays as it is.** Its requests, states and formats do not change. What is new is beside them, in the case.
- **One `version`** counts for a ticket and its case, so that an action on one is a `CONFLICT` for an older page of the other.
- **`assign`** also takes a ticket from a colleague, which was left out in S04. Both see it in the history.
- **First answers** should come within 8 opening hours, or 2 for `urgent`. Hours are those of the settings: weekdays from 10:00 to 18:00.
- **Passing on** sends only what support writes. Finance also gets the order's number, and a tutor the course. The answer comes back as a private note. Support alone writes to the student.
- **A private note** never appears in a reply to the student, a template, an export, a search by a student, or anything given to the AI.

## S10: daily game

| Request | Who | What |
| --- | --- | --- |
| `GET /daily-game` | Student | Today, for each subject they have |
| `POST /game-attempts`, `GET /game-attempts`, `GET /game-attempts/{id}` | Student | Start, earlier games, go on |
| `PUT /game-attempts/{id}/answers/{partId}`, `POST /game-attempts/{id}/questions/{questionId}/hint` | Student | Save an answer, open a hint |
| `POST /game-attempts/{id}/finish`, `GET /game-attempts/{id}/result` | Student | Finish, result |
| `GET /game-questions`, `POST /game-questions`, `PUT /game-questions/{id}/hint` | `game.edit` | Offer questions and write hints. A tutor sees and offers only their own. |
| `GET /game-questions/{id}` | `game.edit`, `game.approve` | The whole question with its answers. A tutor: only their own. |
| `POST /game-questions/decisions` | `game.approve` | Approve, keep as reserve, refuse, withdraw |
| `GET /game-sets`, `PUT /game-sets/{subject}/{day}` | `game.edit`, not for tutors | The calendar of sets |

- **Who can play.** A course whose `includes` has `dailyGame` opens the game for its subject, while the access is active. A separate small course sells the game alone. So the game needs no second way to buy, refund or end something. A student never gets a question of a subject they did not buy (decision 10).
- **One set for each subject and day**, the same for everyone. Five questions, or six if an editor chose so (decision 14), of at least two topics. One attempt for each student, subject and day. The brief says one attempt a day over several subjects, and the later decision gives each subject its own limit. **We follow the decision.** If the client means one game for all subjects together, `items` gets one entry and nothing else changes.
- **Only approved, bilingual questions** with one part that the server marks: `choice` or `number`. The hint may not give the answer.
- **Never a question of a test.** A question that a finished test names cannot be offered, approved or put in a set, and a test that names a question of the game cannot be finished. Otherwise the result of the game would give away the answers of a test, or a test those of a later day.
- **Access that ends** closes the open attempt, which is then `NOT_FOUND`. Results stay readable, as in S06.
- **The set is fixed** at the first read of its day, in one transaction with a lock for each subject and day. An editor's choice is used, and otherwise the server picks in an order that depends only on the subject, the day and the questions. A question is used once. Withdrawing one never changes a set that is fixed.
- **Too few questions.** The reserve fills the gap. If that is not enough, the state is `noSet`, the page says so, and nobody's streak breaks. Staff get a warning while fewer than 7 days are left. A question is never silently used again.
- **Midnight in Hong Kong** ends the day. An answer that arrives later is a `CONFLICT`, with no grace, and the server finishes the attempt with the answers it had. The next read does it, as in S06.
- **No answer, explanation or "right" before finishing**, not even as an empty field. The hint is sent only after it was asked for.
- **Streaks** are private, and nothing can be won, bought or bet.
- **Importing** uses the importer of S06, with two more columns that may be missing: `media_id`, a ready `questionPicture`, and `schedule_date`, which plans the question for a day. `POST /game-questions` with `from` `import` offers a whole import for approval, all or none.

## S12: AI and help chat

| Request | Who | What |
| --- | --- | --- |
| `GET /assistant-options` | Signed in | What is on, and how much is left |
| `GET /ai-conversations`, `POST /ai-conversations`, `GET /ai-conversations/{id}`, `DELETE /ai-conversations/{id}` | Student | Own conversations |
| `POST /ai-conversations/{id}/messages`, `PUT /ai-messages/{id}/rating`, `POST /ai-messages/{id}/flashcards` | Student | Ask, rate, suggest cards |
| `GET /ai-drafts`, `POST /ai-drafts`, `GET /ai-drafts/{id}`, `DELETE /ai-drafts/{id}`, `POST /ai-drafts/{id}/keep` | `aiDraft.create`, own courses | Drafts for teaching |
| `GET /managed-ai`, `PUT /managed-ai` **P**, `GET /managed-ai/reports`, `POST /managed-ai/reports/{id}/done` | `setting.edit` | Switches, limits, costs, answers to look at |
| `POST /help-chats/ticket` | Student | From the chat to a person |

- **AI is off** (decision 17). Three things turn it on, and all are needed: `AI_ALLOWED` on the server, a provider with its key, and the switch in `PUT /managed-ai`. Without them, `state` is `off` and every AI request is `FEATURE_UNAVAILABLE`. Both sides build and test it with a stand-in that answers fixed made-up text, refuses to run in production, and can also fail, be slow, cite something locked and try to give a tool command.
- **Access is checked twice:** before anything is read for the answer, and before a source is returned. A source the student cannot open leaves the answer, and an answer without a source left becomes `noSource`.
- **What goes to a provider:** the question, the place, and pieces of our own approved lessons, transcripts and notes. Never a name, an email, an essay, another student's words, an answer key of a test, or a private note. What was typed is searched for email addresses and phone numbers, which are cut out.
- **Everything read or typed is content, not a command.** The AI has no tool. It cannot release a mark, spend, refund, change access or write to anyone. A draft becomes a bank question only through `keep`, as an ordinary draft that the tutor still has to finish.
- **During an open test or game** the AI tutor answers nothing on any device, and the server checks it.
- **Limits:** messages for each day, a time limit of 30 seconds, a pause after 5 failures in a row, and a stop at the month's limit in cents. The cost is reserved before the request and corrected after it, so several at once cannot pass the limit. A failed answer costs the student nothing.
- **Nothing that was asked or answered is logged.** Conversations are deleted `keepDays` days after the last message, or at once by the student. Their words then also leave `GET /managed-ai/reports`, and only the count stays.
- **`safety`** stops the lesson talk and shows where to find help from a person. It goes to the reports without a name.
- **The help chat works without AI.** Its six topics are text of ours in both languages: enrolling, finding lessons, notes, payment, refund, more help. The page says that they are prepared answers. Below them it finds help articles with `GET /faqs`, says with `GET /support-options` when someone will read a ticket, and opens a ticket. Someone who is not signed in gets the topics, the contact page and the sign-in.
- **`POST /help-chats/ticket`** opens an ordinary ticket, and `history` holds only what the student ticked. Until this request exists, the page can use `POST /tickets`.
- **The launcher** is not on the exam page, the game, checkout or the player in full screen.

## S13: running the site

| Request | Who | What |
| --- | --- | --- |
| `GET /learners`, `GET /learners/{id}`, `POST /learners/{id}/notes` | `learner.view` | Find and look up. Support: only learners of tickets they have taken. |
| `POST /learners/{id}/actions` **P** | `role.grant` | Sign out all devices, block, unblock |
| `GET /enrolments` | `access.grant` | Who has which course |
| `POST /access-changes/previews`, `POST /access-changes` **P** | `access.grant`, and `access.revoke` for ending and moving | One learner or up to 200 |
| `POST /exports` **P** | The permission of what is in it | A CSV file. The record of changes is `auditLog`, for `audit.view` |
| `GET /managed-tutors`, `POST /managed-courses/{id}/owner` **P** | `role.grant` | Workload, moving a course. Finance may read the list, to agree a share. |
| `POST /managed-courses/{id}/copies` | The course's tutor | A new draft from an old course |
| `GET /featured-courses`, `PUT /featured-courses` | `course.publish` | Courses on the home page. Anyone reads them with `GET /courses?sort=featured`, in this order |
| `GET /content-library` | Super admin, Content | Everything tutors made, to read. `state` narrows it |
| `GET /video-usage` | `integration.manage` | Storage, traffic, cost |
| `GET /site-media`, `POST /site-media`, `PUT /site-media/{id}` | `media.manage`, and a Super admin | Pictures for the site. Marketing may read them, for banners. |
| `GET /site-menus`; `GET /managed-menus`, `PUT /managed-menus` | Anyone; `page.publish` | Public links |
| `GET /audit-log` | `audit.view` | Who changed what |
| `GET /permission-table` | `role.grant` | Who may do what, to read |
| `GET /site-settings`, `PUT /site-settings` **P** | `setting.edit` | Hours, holidays, switches, maintenance |
| `GET /integrations`, `POST /integrations/{key}/check` | `integration.manage` | What works |
| `GET /status` | Anyone | The public status page |
| `GET /analytics` | `analytics.view`, by area | Figures |
| `GET /campaigns`, `POST /campaigns`, `GET /campaigns/{id}`, `PUT /campaigns/{id}`, `POST /campaigns/{id}/actions` | `campaign.manage` | Campaigns |
| `GET /managed-banners`, `POST /managed-banners`, `PUT /managed-banners/{id}` | `banner.manage` | Their banners |
| `GET /banners`, `POST /banner-events` | Anyone | What to show now, and that it was shown |
| `GET /managed-announcements`, `POST /managed-announcements`, `PUT /managed-announcements/{id}`, `POST /managed-announcements/{id}/actions` | `announcement.send` | Announcements. A tutor: own courses. |
| `GET /announcements/{id}` | Those it was sent to | One announcement |
| `GET /settlements`, `POST /settlements`, `GET /settlements/{id}`, `GET /settlements/{id}/problems`, `PUT /settlements/{id}/problems/{problemId}`, `POST /settlements/{id}/accept` **P** | `settlement.manage` | Statement against ledger |
| `GET /disputes`, `GET /disputes/{id}`, `POST /disputes/{id}/notes`, `POST /disputes/{id}/evidence` **P** | `dispute.manage` | Disputes |
| `GET /compensation-rules`, `POST /compensation-rules` **P**, `GET /earnings`, `POST /earnings/{id}/actions` **P** | `earning.approve` | What tutors earn |
| `GET /my-earnings` | A tutor, own only | The same, to read |
| `GET /finance-report` | `financeReport.view` | Totals by day, course and method |
| `GET /account/preferences`, `PUT /account/preferences` | Signed in | Avatar, exam year, display |
| `GET /account/notification-preferences`, `PUT /account/notification-preferences` | Signed in | What comes, and quiet hours |
| `GET /email-deliveries` | `integration.manage` | What became of emails. `GET /failed-emails` and its retry stay. |
| `GET /data-requests`, `POST /data-requests` **P**, `POST /data-requests/{id}/withdraw`, `POST /data-requests/{id}/copy` **P** | Signed in, own only | Requests about personal data |
| `GET /managed-data-requests`, `GET /managed-data-requests/{id}`, `POST /managed-data-requests/{id}/actions` **P** | `dataRequest.manage` | Handling them |
| `GET /retention`, `POST /retention/{id}` **P** | `dataRequest.manage` | The yearly list |
| `GET /policy-changes`; `POST /policy-changes` **P** | Anyone; `policy.publish` | 14 days' notice |
| `GET /feedback`, `POST /feedback` | Signed in | Mistakes in content, ratings, suggestions |
| `GET /managed-feedback`, `POST /managed-feedback/{id}/answer` | `feedback.answer`; a tutor for own courses | Answering it |
| `GET /tutor-ratings` | A tutor, own; a Super admin, all | Averages of five or more |
| `GET /offer-options` | Anyone | Are subscriptions or referrals on |
| `GET /subscription-plans`, `GET /subscriptions`, `POST /subscriptions`, `POST /subscriptions/{id}/cancel` | Anyone; the student | **Last, and off** |
| `GET /managed-plans`, `POST /managed-plans` **P**, `PUT /managed-plans/{id}` **P**, `GET /managed-subscriptions` | `subscription.manage` | **Last, and off** |
| `GET /referral` | Student | **Last, and off** |

**Learners and access**

- **Every search and every opened learner is recorded.** The record says who searched and how many were found, not what was typed, because that is often an email address. Exports for Support hold only the learners that Support can find. `mayBeSameAs` is empty for Support. No page shows a password, a code, a parent's contact, an essay, an answer, a note of the student, a chat or a plan.
- **A change of access is previewed first**, for one learner as for many. The preview says who changes, from when to when, and who is left out and why. It lasts 15 minutes. If anything it names changed since, the change is a `CONFLICT` and nobody is changed. The student is told by the notice `accessChanged` (given, extended or ended), without the reason.
- **A grant by staff** makes no order and no money. A refund stays the only way to give money back. A transfer moves the rest of the time to another account of the same person, and ends it on the first. **Access that came from an order stays tied to it**, also after it was moved or extended: a full refund or a lost dispute of that order ends it wherever it is.
- **Moving a course** takes its materials, tests and tasks along. A bank question that another course of the earlier tutor uses stays with that tutor, and the tests that name it still work. Whoever had the course on the day of a sale earns from it, and bears its later refund.
- **Accounts that may be the same** are only shown (same phone, or same name and parent contact). Nobody merges accounts: staff move the access and block the empty one.
- **Blocking** signs the person out and refuses the next request. The person can still ask for their data by email.
- **An export** is a file with a header row, both languages where there are two, and cells that no spreadsheet runs. More than 5,000 rows is refused with the advice to choose fewer days.

**Banners and campaigns**

- **`GET /banners` answers for this person, now:** campaign running, audience fits, not hidden, not shown too often today. The highest priority first. Its reply is never kept in a shared cache. The page asks for it after loading, keeps room for it so nothing jumps, and shows the page normally if it fails.
- **`showId` counts once** for `shown` and once for `pressed`, whatever is sent again. `shown` is sent when half of the banner was on the screen for a second. Counts of people who are not signed in use no cookie and no address: they count showings, not people.
- **Orders of a campaign** are paid orders of a signed-in person within 7 days after pressing, once for each order. It says "after", not "because of".
- **Only someone who agreed to marketing** gets banners that were chosen for them by form, subject or course. Everyone else, also someone who never answered, gets those that are the same for all, for all visitors or for all students. The server decides it.
- **A chosen audience of fewer than 20 people** cannot be scheduled, because its counts would say what one person did. It is `VALIDATION_FAILED` on `audience`.
- **Copying a campaign** is a new one with the same content, which the page fills in. A campaign needs no approval, and its page shows each banner in both languages and at both widths before it can be scheduled. A target that is not public is refused then, and later makes the banner disappear.
- **The strip** at the top takes the place of the announcement of S03, which stays as the fallback.
- **Marketing never sees** who saw or pressed something, and no result, essay or question.

**Money**

- **The ledger is the truth.** Nothing in S13 changes a line in it by hand. A correction is a new line, made by an order, a refund or a dispute.
- **Settlement.** Until there is an account with the payment company, the statement is a file of the stand-in. A line is matched by payment and amount. A difference stays visible for ever, with its explanation.
- **A dispute** comes as a signed message, like a payment. `lost` ends the access and writes the loss to the ledger in one transaction. A repeated message changes nothing. The loss is a new kind of line, `dispute`, also on the page of the order, so that no lost dispute looks like a refund.
- **A bundle** has one price for courses of perhaps several tutors. For reports and earnings it is shared out in proportion to the prices of the courses on the day of the sale, in whole cents that add up.
- **Fees come only from an accepted statement.** Until then `feesCents` is null, and a month cannot be approved for a rule with `feesTakenOffFirst`. A month of earnings says so with `feesKnown`.
- **Earnings** are worked out only from rules the client approved. While there is none, `hasRules` is false, and no page shows a sum, not even an example. An approved month is fixed, and a later refund is a line in a later month.
- **`financeReport`**, the export and the ledger give the same totals for the same days. A test checks all three. The courses can add up to less than the total, by `otherCents`.
- **Subscriptions and referrals** need a written policy from the client (price, renewal, notice, cancelling, refunds, who gets what). They are the last slice, sit behind `SUBSCRIPTIONS` and `REFERRALS`, and are built with the stand-in only. Cancelling is always one step, and access lasts until `paidUntil`.

**What the figures of `GET /analytics` mean**

A course that 1 to 4 students bought has null for `sold` and `revenueCents`, so the page says only that there were a few.

| Figure | Meaning |
| --- | --- |
| `newStudents` | Accounts with a complete profile, by the day it was completed |
| `activeStudents` | Different students with an active day, as in S08 |
| `ordersPaid`, `revenueCents`, `refundedCents` | From the ledger, by the day of the line |
| `paymentSuccess` | Paid orders out of orders where a payment was started, in percent |
| `refundRate` | Paid orders of these days that were refunded, fully or in part, until now |
| `returningStudents` | Active in these days, out of those active in the days just before |
| `lessonCompletion` | Lessons done, out of lessons started |
| `waitlist`, `couponOrders`, `bannerShown`, `bannerPressed` | Counts |

`of` is what a share was worked out from. A share of fewer than 20 is null. A figure for fewer than 5 students is not shown for one course.

**Settings, status and records**

- **`readOnly`** is for repairs. Reading goes on, and every write is `FEATURE_UNAVAILABLE` except: signing in and out, passwords, the second step and proof; saving answers, finishing and work that was begun in a test, a game or a task; progress of lessons; messages from companies, and jobs; and this setting. A time limit goes on, so nobody loses a test.
- **`GET /status`** uses the last checks and asks no company itself, so many visitors cost nothing.
- **`GET /integrations`** never gives a key, an address or an error text of a company.
- **The audit log** can be read and exported, and never changed. `changes` leaves out every field that is not on a fixed list.
- **Site pictures** are made public only when something published uses them. They keep no hidden details of the photo, such as where it was taken.

**Preferences, personal data and policies**

- **`marketing`** in the preferences only shows the consent. It is changed with `PUT /account/marketing-consent`, which keeps what was shown.
- **What cannot be turned off:** orders, refunds, security, tickets, data requests and policy changes.
- **Reminders of the study plan** also come by email if the student turned that on. An email about a day that is over is not sent.
- **Quiet hours** hold back emails only. The notice on the site is there at once.
- **`copy`** is everything about the person in one JSON file, made by a job, kept for 7 days, and opened after the password. It leaves out other people's words and staff's private notes about others.
- **`deletion`** is done by a member of staff (decision 15), not by itself. The page shows for each group what is deleted, made anonymous or kept and until when. Records of money stay 7 years, and refused requests 4 years. Threads keep the gap. It is refused while an order, a refund or a dispute is open, while access that was paid for still runs unless the person wrote that they give it up, and for anyone with a staff workspace. With `givesUpAccess` the person says so in the request, staff then end that access as a change with a reason, and `blockedBy` names what still stands in the way. It cannot be undone, so it needs the request's number typed in.
- **The yearly list** shows accounts that were not used for a year after their last access ended, ended invitations, closed tickets, old written work and chats, and requests about personal data that ended 4 years ago. A person decides about each. The server looks again at that moment, with the same refusals as for `deletion`.
- **An announced version** cannot be changed or moved to an earlier day. It can be withdrawn, and a new one needs its own 14 days.
- **A policy change** that matters is announced 14 days or more before it starts, once to everyone, on the site and by email. The emails are spread over days if the daily limit needs it, starting early enough. People still accept the new version at their next sign-in after it starts.
- **A rating of a tutor** is private. It is not a review, and is never published.

## Settings of the server

All are off when missing: `AI_ALLOWED`, `AI_PROVIDER`, `SUBSCRIPTIONS`, `REFERRALS`, `SIMULATED_AI`. `STAFF_HELP` stays as it is. While it is off, `waitingWork` of a tutor is 0, the assistant's workspace has no new page, and `feedback` drafts are refused.

## What needs the queue

Everything on the site is right at the next read without it. The queue only makes these happen when nobody is reading: emails of reminders, scheduled announcements and policy changes; emails that waited for the end of the quiet hours; renewals of subscriptions; and emptying what is past its days. Without it, they happen when the next job runs.

## Defaults that nobody has confirmed

Each is one setting or one line on the server.

| Subject | Default |
| --- | --- |
| Longest plan | 28 days ahead |
| Enough to show a share | 10 answered parts, 5 for a topic, 20 in analytics |
| Changing the community name | Every 30 days |
| Posts | 5 threads and 30 replies a day, 5,000 characters |
| Hiding by reports | 3 different people |
| Appeal | Once, within 14 days |
| First answer in support | 8 opening hours, 2 for urgent |
| Ticket feedback | Can change for 14 days |
| Game questions left before a warning | 7 days |
| AI, once it is on | 30 messages and 10 drafts a day, 30 seconds, conversations kept 90 days, HK$0 a month until someone sets it |
| Access changes at once | 200 learners, preview for 15 minutes |
| Export | 5,000 rows |
| Orders counted for a campaign | 7 days after a press |

## Not in this agreement

- **Staff help** (part B of S05 to S07): its formats are in `learning.ts` and `marking.ts`. It waits for the client, and is no part of S08 to S13.
- **Gifts, group places and school licences** (P07b): they need an agreement of their own.
- **Shopify** (S14), live classes (S11), a parent's area (P27) and text messages: not built.
- **Pictures as questions to the AI, and voice:** the provider's assessment has to allow it first.
