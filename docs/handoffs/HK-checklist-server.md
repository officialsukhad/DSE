# Hong Kong checklist, server handoff

| Item | Value |
| --- | --- |
| Issue and owner | Checks A4, G2, I5 and L2 of the [Hong Kong checklist](../operations/hong-kong-checklist.md), server half, Sukhad Sahay. No GitHub issue. |
| Base | `staging` at `3115021`. The first part was pull request 66. |
| Contract | "The seller's details" and "The refund terms of an order" in the [S04 contract](../contracts/s04-commerce.md), and "Proof of the marketing choice" in the [S02 web contract](../contracts/s02-web-proposal.md) |

## What now exists

- **`GET /orders/{id}/refund-terms`** gives a student the exact refund terms their order was made under, in either language. It works after a newer version is published, and after the page is withdrawn.
- **`marketingShown`** is checked and saved, at registration and in the account. It is required, and a name we never used is refused.
- **`GET /seller`** gives anyone the seller's name and address, from the same setting as receipts, `RECEIPT_ISSUER`. In production it is null until the client's values are set, and nothing can be bought.
- **Every email** carries the seller's name in its own language, as `sellerNames`, for the end of the email. An invitation has both languages.
- **`src/contracts/marketing-wording.ts`** keeps every text about news and offers. One unit test compares the newest with the pages, and another fails if a kept text changes.

## Choices to review

| Choice | Why |
| --- | --- |
| The name of the text goes in the `version` column of `app.consents`, as the terms already do | One place says what was shown for every kind of consent. Only its language needed a new column. |
| A choice saved before `marketingShown` existed stays without a text | We cannot prove what was shown, so nothing is guessed |
| A repeated registration with the same key but another text is a `CONFLICT` | It is a different request |
| The setting keeps its name, `RECEIPT_ISSUER` | S04 slices 5 and 6 already read it by that name |
| Finance cannot read an order's refund terms yet | The agreement gives them to the student only. Eshan's review asked for this later, with or after S04 slice 5. |

## Data, migration and environment impact

- **Pull request 66** had one migration, `20261227135000_kept_wording.sql`. The later part has none.
- **`marketingShown` is now required.** A page that was open since before pull request 67 has to be loaded again to register or change the choice.
- **`RECEIPT_ISSUER`** is not new, but the website and emails now use it too. In production, set it before the first course is published, because prices show while selling is closed.
- To undo the later part, revert its pull request. The pages then leave the seller out.

## Checks

Run on 26 December 2026 on Linux, with Node 24.24.0 and Postgres 16. CI uses 17.

| Check | Result |
| --- | --- |
| Lint, typecheck, build, `check:bundle` | Passed |
| Unit tests | 2,025 passed |
| Database tests | 640 passed, in two halves. One failed first, because it expected no text for a choice, and passed once corrected. |
| Built site against a database | 11 passed |
| Browser tests with the real server and database | 28 passed |
| Browser tests with the simulated server | 217 passed |

**Not run here:** `build:cloudflare`, Windows and Postgres 17. CI runs them. No provider was used, so no real email has shown the seller's name.

## Next action

1. Eshan reviews.
2. The client gives the legal name, the usual address and the registration number.
3. When Brevo is connected, its templates end with `sellerNames`.
4. Whoever decides refunds may need to read an order's refund terms. That needs a line in the agreement first.
