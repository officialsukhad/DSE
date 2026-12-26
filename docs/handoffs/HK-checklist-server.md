# Hong Kong checklist, server handoff

| Item | Value |
| --- | --- |
| Issue and owner | Checks I5 and L2 of the [Hong Kong checklist](../operations/hong-kong-checklist.md), server half, Sukhad Sahay. No GitHub issue. |
| Base | `staging` at `d070be3` |
| Contract | "The refund terms of an order" in the [S04 contract](../contracts/s04-commerce.md), and "Proof of the marketing choice" in the [S02 web contract](../contracts/s02-web-proposal.md) |

## What now exists

- **`GET /orders/{id}/refund-terms`** gives a student the exact refund terms their order was made under, in either language. It works after a newer version is published, and after the page is withdrawn.
- **`marketingShown`** is checked and saved, at registration and in the account. A name we never used is refused.
- **`src/contracts/marketing-wording.ts`** keeps every text about news and offers. One unit test compares the newest with the pages, and another fails if a kept text changes.

## Choices to review

| Choice | Why |
| --- | --- |
| The name of the text goes in the `version` column of `app.consents`, as the terms already do | One place says what was shown for every kind of consent. Only its language needed a new column. |
| A choice saved without `marketingShown` stays without a text | We cannot prove what was shown, so nothing is guessed |
| A repeated registration with the same key but another text is a `CONFLICT` | It is a different request |
| Finance cannot read an order's refund terms yet | The agreement gives them to the student only. Eshan's review asked for this later, with or after S04 slice 5. |

## Data, migration and environment impact

- One migration, `20261227135000_kept_wording.sql`: one view, one column on `app.consents` and two on `identity.registrations`. No row changes. Run `pnpm run db:migrate` after pulling.
- **Merge order:** its time is between S04 slice 4 (`130000`) and slice 5 (`140000`), because the command refuses a migration that is older than one already applied. So slice 4 merges first. If slice 5 merges before this, rename this file to a newer time.
- To undo it, revert the pull request and add a migration that drops the view, the columns and the two new checks.

## Checks

Run on 26 December 2026 on Linux, with Node 24.24.0 and Postgres 16. CI uses 17.

| Check | Result |
| --- | --- |
| Lint, typecheck, build, `check:bundle`, `db:rehearse` | Passed |
| Unit tests | 2,003 passed |
| Database tests | 619 passed, in two halves on two databases |
| Built site against a database | 11 passed |
| Browser tests with the real server and database | 28 passed |

**Not run here:** the browser tests with the simulated server, `build:cloudflare`, Windows and Postgres 17. CI runs them. No provider was used.

## Next action

1. Eshan reviews.
2. Eshan's pages send `marketingShown`, with the name from `currentMarketingWording` and the page's language, and the order page links to its refund terms.
3. Then `marketingShown` becomes required, in one small pull request.
4. The seller's details follow once S04 slice 4 is merged.
