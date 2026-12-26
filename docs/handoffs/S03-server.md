# S03 server handoff

| Item | Value |
| --- | --- |
| Issue and owner | S03 Publishing, server side, Sukhad Sahay. No GitHub issue exists yet. |
| Branch and base | `feat/s03-server`, from `staging` at `2b4f618`, with `staging` at `0cf7ab4` merged in. It also holds `feat/s02-9-package-warning`, see [S02.9](S02.9.md). |
| Contract | `docs/contracts/s03-publishing.md`, unchanged |

## What now exists

- **Every request in the contract**, in both languages where a visitor reads it.
- **Courses:** a tutor writes, submits and takes back. A Super admin with no part in the course approves, returns, publishes, schedules and withdraws. The live version stays while a new one is reviewed.
- **Site content:** pages, articles, FAQs, tutor profiles, batches and reviews can be edited, ordered, scheduled, published, withdrawn and restored.
- **Catalogue:** the list with filters, sorting, paging and search, course details, related courses, batches and a combined search.
- **Student lists:** wishlist and waitlist, for the student alone.
- **`src/server/public-reads.ts`** now reads the database, for the pages that Next.js builds on the server.
- **A cache** for public replies, off unless both Upstash settings exist. **A limit** of 300 searches a minute for each network.

## Where the rules are

The tables cannot be read or changed by the web app's login. It reads views, which show visitors only what is public and staff only what they may see. It changes things only through functions, which check the person again, lock the record, and write the history and the audit log in the same transaction. All of this is in the two `20261226200…_publishing_…` migrations.

## Choices to review

| Choice | Why |
| --- | --- |
| The draft is one JSON document, with the columns for filters worked out from it | A version is copied, compared and restored whole, and a column can never disagree with it |
| One pair of tables for the six kinds of site content | They share every state and rule. What differs is checked by their schemas. |
| Everyone who edited a version counts as its author | Otherwise two Super admins who are also tutors could approve their own words |
| A repeated action returns the record as it is now | The first reply may be long out of date |
| Searches are counted in Postgres, and refused if they cannot be counted | The same rule as for every other limit. So search needs `AUTH_DATABASE_URL` and `AUTH_SECRET`. |
| Searches are never cached | Few people type the same words, so the copies would only fill the cache |
| After the cache fails, it is left alone for 30 seconds | A broken cache would otherwise slow every request by up to 0.3 seconds |

## Proposed changes to the shared files

Not made here, because both of us have to agree.

1. **`PUT /site-content/{kind}/order` cannot hold what its schema allows.** Two lists of 500 identifiers are about 39 KB, and the limit is 16 KB, so it stops working at about 200 items. The smallest change is one line under "Bodies" in `s03-publishing.md`: this request may be up to 64 KB.
2. **`docs/contracts/api-v1.md`** still says that none of the S03 requests is built.
3. **`docs/product/requirements.md`:** P12a, P06a, E05 and E06 are built and tested on the server. P05 waits for the academic review, and P12b and P29a for the staff pages. E01 is built, and not tested against Upstash itself.
4. **`CLAUDE.md`:** wrap a new public read in `cached` from `src/server/cache/cached.ts`, never anything about a person. A change that visitors can see calls `app.publication_changed()` in its transaction.

## For Eshan

1. **11 browser tests need a change before the pages merge.** They pass without a database. With one, `public-reads.ts` looks in the real, empty database and the page answers 404, while the stand-in only answers the browser. GitHub's "Database tests" job runs them with a database. Either start that server without `DATABASE_URL`, or add the examples to the database first. They are in `catalogue.spec.ts` (a course page in both languages, a course that is gone, the header search, the small phone course page) and `site.spec.ts` (staff's words on the home page, a published page in the menu, and `/insights/example-article` and `/about` on a small phone in both languages).
2. `submit` names missing modules only once the other fields are right, because the shared schema checks them last.
3. A preview has no batches until the course is public.

## Checks

Run on 26 December 2026 on Linux, with Node 24.24.0, pnpm 12.31.0 and Postgres 16. CI uses 17.

| Check | Result |
| --- | --- |
| `pnpm install --frozen-lockfile`, lint, typecheck, build, `check:bundle` | Passed |
| Unit tests | 915 passed |
| `db:rehearse` on a new database | All 10 migrations worked and were undone |
| Database tests, as the restricted logins | 462 passed |
| Built site against a database | 10 passed |
| Browser tests on the build, with the real server and database | 116 passed, using the Chromium already on that machine |
| `build:cloudflare`, then `wrangler deploy --dry-run` | Passed. Nothing was sent to Cloudflare. |
| `pnpm audit` | No known vulnerabilities |
| Merged with Eshan's pages at `55617c7`, in a copy that was thrown away | Typecheck and build passed. 146 browser tests passed and 11 failed, for the reason under "For Eshan". Those 11 pass without a database. |
| The same pages in a browser, with this server and made-up courses | Lists, search, course, article, compare and wishlist pages worked in a quick look. A withdrawn course answered 404 at once. |

**Simulated:** every email, and Upstash, by a small stand-in on the same computer. **Not run:** Windows, the secret scan, speed under load, and anything on Neon, Upstash or Cloudflare itself.

## Limits of this work

- **Search reads every public course.** That is quick for hundreds of courses. Thousands would need an index.
- **`terms` and `privacy` cannot be published yet**, as agreed. The version that people accept at registration has to change with them first.
- **Nothing can be sold.** Enrolment is `notOpenYet` or `closed` until S04.
- **A course whose tutor's account is gone** cannot be edited until S13. A Super admin can still withdraw it.

## Data, migration, queue and environment impact

- Three migrations, all additions, except that the audit log accepts three more kinds of action. They add the 12 subjects and 8 empty pages, and no other content.
- `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are new and optional. Fill in both or neither. No account exists.
- No queue. A scheduled item appears because each read compares its time with the database's clock.
- To undo it, revert the pull request. The migrations can stay.

## Next action

1. Eshan reviews. Please look hardest at the two publishing migrations, which decide who sees and approves what.
2. After it merges, run `pnpm install --frozen-lockfile` and `pnpm run db:migrate`.
3. Eshan updates the pages from `staging` and tests them with this server.
