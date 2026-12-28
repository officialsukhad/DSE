# Ownership

Status: confirmed by Sukhad Sahay on 26 December 2026. Proposed by Eshan Jain.

The tables below call Sukhad "Partner".

| Area | Owner | Backup and reviewer |
| --- | --- | --- |
| Web and product | Eshan Jain | Sukhad Sahay |
| Platform and data | Sukhad Sahay | Eshan Jain |

Eshan leads web and product, and the partner leads platform and data, as DSC-01 proposes. Each is the other's reviewer and backup, and nobody merges their own work unreviewed.

### Write ownership

| Path | Writer | Reviewer |
| --- | --- | --- |
| `src/app/` except `api`, `src/components/`, `src/i18n/`, `public/`, `e2e/` | Eshan | Partner |
| `src/app/api/`, `src/server/`, `database/migrations/`, `tests/integration/`, `.github/workflows/` | Partner | Eshan |
| `src/contracts/`, `docs/contracts/` | One named author per pull request | The other |
| `package.json`, lockfile, root layout, global CSS, route registry, environment schema, `CLAUDE.md` | Reserved in the issue before editing | The other |
| `docs/brief/`, `docs/reference/` | Nobody edits. New versions get new files. | Both |

### Stage split

Each stage starts with a small contract pull request that both approve. Then the two columns run in parallel.

| Stage | Contract to agree first | Eshan | Partner | Stage closes when |
| --- | --- | --- | --- | --- |
| S00 Inventory | None | Brief, demo inventory, requirement matrix, ownership | Check the plan, permissions, integrations and security | Both approve the documents |
| S01 Foundation | Errors, locale keys, routes, permission names, test users | Bilingual shell, icons, forms, U01, U04, U05, U07, browser tests | Tooling, CI, database scaffold, environment checks, logging, tracing | A clean clone builds in CI and on both PCs |
| S02 Identity | Session, profile, staff invitation, role grant | Registration, login, recovery, device list, role navigation, staff access page | Argon2id proof, phone check, sessions, row rules, audit | Two learners are isolated, and revocation works |
| S03 Publishing | Course list, revision, approval states | Catalogue, course page, home page, reviews, U08, U10 | Versioned content, approval, search, cache invalidation | An approved course appears and a withdrawn one vanishes |
| S04 Commerce | Order states, payment event, entitlement | Cart, checkout, receipts, refunds, access-ticket screens | Pricing, webhook, ledger, grants, reconciliation, notifications | W01 and W09 pass in a sandbox |
| S05 Delivery | Playback grant, progress, notes, question thread | Dashboard, player, PDF reader, notebook, U06 | Private storage, Bunny signing, file intake, progress conflicts | W02 and W05 pass, and a second learner is refused |
| S06 Assessment | Attempt, answer revision, result release | Exam, results, Mistake Book, flashcards, question builder | Frozen papers, server deadline, scoring, importer | W06 survives lost connections and two tabs |
| S07 Marking | Submission version, rubric, report snapshot | Assignments, Writing Studio, marking, Send report | Grade release, text PDF, delivery and revocation | W04 and W12 pass, and retries send nothing twice |
| S08 Study planning | Plan, metric definitions | Planner with U09, calendar, performance, JUPAS | Scheduler, metrics, programme rules | W11 passes |
| S09 Community | Thread, visibility, moderation decision | Global feed, replies, groups, moderation, support | Audience checks, sanitising, limits, tickets | Private posts stay private at direct links |
| S10 Daily game | Daily set, attempt, import manifest | Game, results, upload review | Set generation, rollover, scoring, batch commit | Five and six questions, midnight and re-import pass |
| S11 Live teaching | None | Not built | Not built | Dropped by decision 34. See [record 0015](architecture/decisions/0015-no-live-classes.md). The other stages keep their numbers. |
| S12 AI and help | Conversation, citation, handoff | Tutor, assistant and support chat | Gateway, access filter, spending cap, safety | W07 passes with the AI switched off |
| S13 Operations | Reports, bulk actions, campaigns | Admin, finance, marketing and CMS screens, U02, U03 | Metrics, exports, disputes, subscriptions, permissions | W03 passes, and no role switcher exists |
| S14 Migration | Mapping, row outcome, reversal | Mapping review, exceptions, progress | Shopify read, dry run, import, reversal | W08 balances, and a rerun adds nothing |
| S15 Hardening | Thresholds and load model | Devices, accessibility, translation, speed | Security, load, restore, rollback | Every requirement has dated evidence |
| S16 Launch | Release scope | Client acceptance and training | Approved release, monitoring and recovery | The client signs each expansion |
| S17 Gifts, groups and licences | Agreement, terms from the client | Buying for others, groups, invitations, the page for Finance | Quotes, places, invitations, licences | Payer and learner stay separate, and it is off until the terms exist |

The partner's load is heaviest in S02, S04 and S06. In those stages Eshan also writes the denial, retry and two-user browser tests, which keeps reviews moving without crossing write paths.

## Branches

- `staging` is the trunk. Start each issue branch from it and open the pull request into it.
- `main` holds approved releases only. Only a reviewed release pull request from `staging` updates it.
- Where a brief says to branch from or compare with `main`, use `staging`.
- GitHub still opens pull requests against `main` by default. Check the base each time, or ask the repository owner to change the default branch to `staging`.

## Contract review

A stage built in batches also follows [record 0014](architecture/decisions/0014-stage-batches.md).

1. Agree on the contract in its own small pull request, approved by both.
2. Branch the web and server work from that merge.
3. Propose any later contract change separately. Do not include it in a feature pull request.
4. Reserve shared files, migrations and the lockfile in the issue before editing them.
