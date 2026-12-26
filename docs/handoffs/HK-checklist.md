# Hong Kong checklist handoff

| Item | Value |
| --- | --- |
| Issue and owner | Hong Kong rollout checklist, pages and staff steps, Eshan Jain. No GitHub issue exists yet. |
| Branch and base | `claude/project-thread-0az7on`, from `staging` at `3676ec1` |

## What now exists

- **Registration** says why we need the details, who sees them, what is optional and what rights people have, before the form is sent.
- **News and offers**, at registration and in the account, says what we use and for what. It is still off at first.
- **The parent contact** asks the student to tell the parent first.
- **The account page** has "Your data": how to ask for a copy, a correction or a deletion.
- **[hong-kong-checklist.md](../operations/hong-kong-checklist.md)** sorts all 65 checks.
- **[privacy-and-incidents.md](../operations/privacy-and-incidents.md)** has the steps for privacy requests, data leaks and a student in danger.
- **Registration and the account** send `marketingShown`: the name of the text about news that was shown, from `currentMarketingWording`, and the page's language. This is the pages' half of check L2, after Sukhad's pull request 66. The next step in the contract is that the server requires it.

## Limits

- The words match the draft privacy policy, which has no contact person yet. Registration stays closed in production until that policy is published.
- The page that asks for a missing name or phone has no notice yet, because pull request 59 changes it.
- "Your data" sends students to support tickets, which need the server part of S04.
- A native reader has not checked the new Chinese wording. No lawyer has read any of it.

## Checks

Run on 26 December 2026 on Linux.

| Check | Result |
| --- | --- |
| Lint, typecheck, build | Passed |
| Unit tests | 1,984 passed |
| Browser tests for sign-in and account, with the simulated server | All 49 passed. The two new registration tests failed at first, because they did not start the simulated server, and passed once corrected. |

**Not run here:** `check:bundle`, the other browser tests, the real server and Windows. CI runs its own set.

## Data, migration, queue and environment impact

None.

## Next action

1. Sukhad reviews.
2. The client answers the open questions, and the rows marked Client change.
