# S08 to S13: the server

**Where I am:** S08 is finished and tested. S09 is next. Everything is only local, on `claude/project-thread-qmzdlt`, on top of the shared agreement `f8af131`. The one pull request for both sides is opened when Sukhad says so.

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
