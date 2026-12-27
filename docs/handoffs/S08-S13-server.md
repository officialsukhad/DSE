# S08 to S13: the server

**Where I am:** S08 and S09 are finished and tested. S10 is next. Everything is only local, on `claude/project-thread-qmzdlt`, on top of the shared agreement `f8af131`. The one pull request for both sides is opened when Sukhad says so.

The formats and rules are in `docs/contracts/s08-s13-operations.md`. This page only says what is not there.

## S08: planning, figures, JUPAS and certificates

Code: `src/server/planning/`. Migrations: `20261229100000_study_plan.sql`, `20261229110000_performance.sql`, `20261229120000_programmes.sql`. Tests: `planning`, `performance` and `jupas` in `tests/integration/`.

Replies that the agreement does not state:

| Request | Reply |
| --- | --- |
| `POST /study-plan/proposals/{id}/accept` | The study plan. A second time gives the same. |
| `POST /study-sessions`, `DELETE /study-plan/entries/{id}` | 204 |
| `POST /managed-jupas/{id}/check` | One item of a comparison |
| `POST /jupas/comparisons` while no data is published | `NOT_FOUND` |
| A 31st entry on one day | `ACTION_FORBIDDEN` |
| `POST /managed-certificates/{id}/revoke` | The certificate, with its new version |

- An entry of the plan is a row of `app.revision_tasks`. Removing the entry of a revision task only takes its date away.
- Titles in a plan are in the language of the account, because the request has none.
- A page of `GET /managed-jupas/{id}/programmes` takes `q` with one letter or more.
- The daily and weekly reminders are made by the jobs. They are only on the site, not in emails (see "Proposed changes").
- `app.marked_parts` is the only place where answers are counted. Something new that is marked is added there.

## S09: community and support desk

Code: `src/server/community/` and `src/server/support/cases.ts`. Migrations: `20261230100000_community.sql`, `20261230110000_support_cases.sql`. Tests: `community` and `support-cases` in `tests/integration/`.

| Request | Reply |
| --- | --- |
| `PUT /community/threads/{id}/mine`, `PUT /community/threads/{id}/answer` | The thread |
| `PUT /community/boards/{id}/membership`, `PUT /community/posts/{id}/helpful`, `POST /community/posts/{id}/reports`, `PUT /community/blocks/{authorId}`, `DELETE /community/posts/{id}` | 204 |
| `POST /community/decisions/{id}/appeal` | The decision |
| Writing without a name, or without the newest guidelines | `ACTION_FORBIDDEN` |
| Writing too soon or too much | `RATE_LIMITED`, with the seconds to wait |
| `PUT /tickets/{id}/feedback` | 204 |
| `PUT /managed-boards/{id}` for a course board | The name of the course stays, whatever is sent |

- **The id of an author** is another one for each reader, so that two readers cannot compare. It works in `PUT /community/blocks/{authorId}` for the reader who got it.
- **A post that is gone, or by someone who is blocked,** stays as a gap (`body` and `author` null) only while it has a visible reply below it.
- **The feed without `boardId`** leaves course boards out.
- **A moderator who wrote the post** gets `NOT_FOUND` for its case.
- **The history of a ticket** is kept as private notes in both languages, because the ticket has no other place for it.
- **`app.site_settings`** is one row with the opening hours, holidays and switches. Its page comes with S13.

## Proposed changes of shared files

Nothing of this is done. Both sides agree first, and it can wait.

1. Reminders of the study plan by email need a kind in the list of emails that failed.
2. A programme cannot be taken out of a JUPAS draft. It needs `DELETE /managed-jupas/{id}/programmes/{code}`.

## Choices to review

Sukhad asked not to be asked about choices that can be changed later. These are the ones we made.

1. A proposal can be accepted for one hour.
2. Without a weekly goal, the plan adds one session a week for each subject, besides what has a reason of its own.
3. A topic below 70% is suggested for practice.
4. The certificate check allows 300 codes an hour from one network.
5. Three reports by different people hide a post. Reports by people with a limit do not count.
6. "Limit" and "suspend" leave the case open, because the post still needs a decision.
7. A person is offered the least busy colleague first when they hand over a ticket.
8. A ticket's first queue follows its topic: payment and refund go to `payments`, access to `access`, the rest to `general`.
9. A question to someone else ends when the ticket is closed.
10. The first rating of a ticket can be sent at any time after an answer, and changed for 14 days.
