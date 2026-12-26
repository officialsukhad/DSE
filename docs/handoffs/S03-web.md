# S03 pages handoff

| Item | Value |
| --- | --- |
| Issue and owner | S03 Publishing, pages, Eshan Jain. No GitHub issue exists yet. |
| Branch and base | `claude/project-thread-ytbnuf`, from `staging` |
| Contract | `docs/contracts/s03-publishing.md`, unchanged |

## What now exists

Everything is in English and Traditional Chinese.

- **For visitors:** home, course list with filters and search, course page, compare, tutors, upcoming batches, reviews, articles, FAQs, About, Contact and the legal pages. Nothing can be bought yet.
- **For students:** wishlist and waitlist.
- **For tutors:** a course builder with a preview, a list of what is missing, and the reasons when a course is returned.
- **For Super admins:** course approvals, courses, subjects and the site content.
- **For content editors:** the website's pages, articles, FAQs, batches and reviews, with a preview and earlier versions.

## Choices to review

| Choice | Why |
| --- | --- |
| Text that is typed and not saved is kept in the page's memory until it is saved, dropped or the person signs out | It survives another page, another language and an ended session. Nothing is written to the computer, so a reload loses it after a warning. |
| A save over someone else's change is refused, and the typed text stays | The person can compare, then keep theirs or take the newer one |
| The buttons come from `actions` in each reply | The server alone decides who may do what |
| Browser tests now run in two groups | `*-real.spec.ts` uses the real server and database. The rest uses a second server without a database, because those tests answer the browser themselves. This solves the 11 failures in `S03-server.md`. |

## Limits of this work

- `terms` and `privacy` (issue 38): the sign-up and sign-in steps link to each published page and name its version, and staff are warned that publishing asks everyone to accept again. The server still has to offer `publish` for them. Showing the version on the page itself waits for `version` in `publicPageSchema`, which the server's pull request adds.
- Subjects' result levels stay hidden from visitors until an academic reviewer confirms them.
- There are no pictures or files yet. Artwork is one of the built-in drawings.
- Automated checks look at accessibility. Nobody has tried the pages with a screen reader.

## Data, migration, queue and environment impact

None from the pages. They need the three migrations of `S03-server.md`, so run `pnpm run db:migrate` after updating.

## Next action

1. Sukhad reviews. The checks that were run are in the pull request.
2. Both sides then agree on the S04 plan before anything is built.
