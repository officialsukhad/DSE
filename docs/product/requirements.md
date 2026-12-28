# Requirement matrix

One row per requirement, with large requirements split by letter where the stage or lead differs. "Desired" text is in the section of [DSC-02](../brief/DSC-02-Claude-Code-Prompt.md) named under each heading; this file does not restate it.

Status is one of Unstarted, In progress, Blocked, Implemented, Verified or Superseded. "Verified" needs an environment, date, commit and test result in the Evidence column. When an issue is opened for a row, split its subfeatures into tests there and add the issue number here.

"Demo today" describes the reference file only. It was read from the code unless `docs/product/inventory.md` says it was tried.

## Roles

Source: DSC-02 section C. The stage is when the screens finish; access rules start in S02.

| ID | Requirement | Demo today | Stage | Lead | Depends on | Test | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R01 | Public website | Working | S03 | Partner rules, Eshan screens | S02 | No learning file, answer or private post is reachable | `docs/handoffs/S03-server.md`, server; pages in pull request 39 | In progress |
| R02 | Student | Working | S12 | Partner rules, Eshan screens | S05, S09 | Cannot read another learner's records | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer | In progress |
| R03 | Tutor | Partial | S12 | Partner rules, Eshan screens | S05, S09 | Sees assigned courses only; cannot approve own course | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer | In progress |
| R04 | Super admin | Partial | S13 | Partner rules, Eshan screens | S04, S09 | Sensitive actions ask for login again, a reason and an audit entry | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer | In progress |
| R05 | Finance | Partial | S13 | Partner rules, Eshan screens | S04, S09 | No access to academic drafts | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer | In progress |
| R06 | Marketing | Working | S13 | Partner rules, Eshan screens | S04, S09 | No access to learner answers | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer | In progress |
| R07 | Customer support | Partial | S09 | Partner rules, Eshan screens | S04, S05 | Cannot change grades or grant refunds | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer | In progress |
| R08 | Parent or guardian | Simulated | None | None | None | None | `docs/operations/decisions.md`, decision 18 | Superseded |
| R09 | Content manager | Partial | S13 | Partner rules, Eshan screens | S04, S09 | Cannot grant staff roles | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer | In progress |
| R10 | Teaching assistant | Partial | S07 | Partner rules, Eshan screens | S05 | Can draft marks but not release them | None | Unstarted |

## Product requirements

Source: DSC-02 sections D to H.

| ID | Requirement | Demo today | Stage | Lead | Depends on | Test | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P01 | Preserve the design: logo, palette, type, restrained layout | Working | S01 | Eshan | S00 | Visual comparison and contrast check | `docs/handoffs/S01.3c.md` | In progress |
| P02 | Navigation and accessibility: icons, real URLs, history, focus, breadcrumbs, WCAG 2.2 AA | Partial | S01, then every stage | Eshan | S00 | Keyboard, screen reader and 200% zoom | `docs/handoffs/S01.3c.md` | In progress |
| P03 | English and zh-HK everywhere, including mail, PDFs and captions | Partial | S01, then every stage | Eshan | S00 | Missing-key check; drafts survive a language switch | `docs/handoffs/S01.3c.md` | In progress |
| P04a | Home, subjects, tutors, FAQs, About, Contact, policies | Working | S03 | Eshan | S02 | Both languages publish and withdraw | `docs/handoffs/S03-server.md`, server; pages in pull request 39 | In progress |
| P04b | Reviews carousel | Working | S03 | Eshan | S02 | Keyboard, swipe and pause | `docs/handoffs/S03-server.md`, server; pages in pull request 39 | In progress |
| P04c | DSE Insights articles | Partial | S03 | Eshan | S02 | Schedule, publish and withdraw | `docs/handoffs/S03-server.md`, server; pages in pull request 39 | In progress |
| P04d | Upcoming batches with class dates | Working | None | None | None | None | [record 0015](../architecture/decisions/0015-no-live-classes.md). Built in S03, now hidden | Superseded |
| P05 | Taxonomy: 12 subjects, forms, result scales, 12 course types | Working | S03 | Partner | S02; academic review | Academic review of configurable scales | `docs/handoffs/S03-server.md`, server; academic review missing; pages in pull request 39 | In progress |
| P06a | Search, filters, sorting, paging | Partial | S03 | Partner | S02 | Stable order; Chinese input works | `docs/handoffs/S03-server.md`, server; pages in pull request 39 | In progress |
| P06b | Course page, wishlist, compare, recommendations, waitlist | Partial | S03 | Eshan | S02 | Right action for each ownership state | `docs/handoffs/S03-server.md`, server; pages in pull request 39; buying is S04 | In progress |
| P06c | No free learning content by any route | Partial | S03 to S05 | Partner | S02 | Search, direct link and zero-price attempts fail | `docs/handoffs/S03-server.md`, public replies hold titles only; orders and files come in S04 and S05 | In progress |
| P07a | Cart, coupons, save for later, repricing | Simulated | S04 | Partner | S03 | Stale cart asks for confirmation | `docs/handoffs/S04-server.md` and `docs/handoffs/S04-web.md` | In progress |
| P07b | Gifts, group seats, school licences | Simulated | S04 | Partner | S03 | Payer and learner stay separate | `docs/handoffs/S14-S17-server.md` and `docs/handoffs/S14-S17-web.md`, both sides joined and tested on one computer; switched off until the client decides | In progress |
| P07c | Seat reservation and expiry | Missing | None | None | None | None | [record 0015](../architecture/decisions/0015-no-live-classes.md). Built in S04, now unused | Superseded |
| P07d | Referrals and subscriptions | Simulated | S13 | Partner | S04, S09; client policy | Client-approved policy recorded | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer; switched off, made-up amounts | In progress |
| P08a | Nine payment methods, each enabled only when verified | Simulated | S04 | Partner | S03; merchant account | Capability table with sandbox evidence | `docs/handoffs/S04-server.md` and `docs/handoffs/S04-web.md`; the list of methods only, no payment company yet | In progress |
| P08b | Signed events, order and payment states, status polling | Missing | S04 | Partner | S03; merchant sandbox | Duplicate, late and out-of-order events | `docs/handoffs/S04-server.md` and `docs/handoffs/S04-web.md` | In progress |
| P09a | Receipts, invoices, credit notes | Simulated | S04 | Partner | S03; P08b | Totals match the immutable order | `docs/handoffs/S04-server.md` and `docs/handoffs/S04-web.md` | In progress |
| P09b | Refund request, review, second approval | Simulated | S04 | Partner | S03; P08b | Never exceeds the captured amount | `docs/handoffs/S04-server.md` and `docs/handoffs/S04-web.md` | In progress |
| P09c | Settlement, disputes, compensation, reports, CSV export | Simulated | S13 | Partner | S04, S09 | Defined metrics reconcile to the ledger | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer | In progress |
| P10 | Shopify: dry run, mapping, exceptions, resume, reversal, late changes | Simulated | S14 | Partner | S04, S05; Shopify export or read access | Rerun adds nothing; totals balance | `docs/handoffs/S14-S17-server.md` and `docs/handoffs/S14-S17-web.md`, both sides joined and tested on one computer; no real order file yet | In progress |
| P11a | Student dashboard: countdown, continue, assignments | Working | S05 | Eshan | S04 | Clear action in every course state | `docs/handoffs/S05-S07-web.md`, pages tested with the real server on one computer | In progress |
| P11b | Certificates and achievements | Simulated | S08 | Partner | S05, S06 | A certificate can be verified and revoked | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer | In progress |
| P12a | Drafts, revisions, review, approval, scheduled publishing | Partial | S03 | Partner | S02 | Approved version stays live during review | `docs/handoffs/S03-server.md`, server; pages in pull request 39 | In progress |
| P12b | Modules, reordering, pricing proposals, bundles | Partial | S03 | Eshan | S02 | Reorder without dragging | `docs/handoffs/S03-server.md`, server; pages in pull request 39 | In progress |
| P12c | Tutor and assistant workspaces | Partial | S07 | Eshan | S05 | Assigned learners only | None | Unstarted |
| P12d | Tutor earnings and analytical reports | Simulated | S13 | Partner | S04, S09 | Matches approved compensation rules | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer | In progress |
| P13a | Video upload, processing states, captions, replacement | Simulated | S05 | Partner | S04; Bunny test library | Failed and withdrawn media stay hidden | None | Unstarted |
| P13b | Signed playback, origins, device policy | Missing | S05 | Partner | S04; Bunny test library | Expired and revoked links fail | None | Unstarted |
| P13c | Full player controls, transcript, chapters, resume, tabs | Partial | S05 | Eshan | S04 | Older device cannot overwrite newer progress | `docs/handoffs/S05-S07-web.md`, pages tested with the real server on one computer | In progress |
| P13d | Video administration, bandwidth and cost figures | Simulated | S13 | Partner | S04, S09 | Missing figures say so | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer | In progress |
| P14 | PDF reader: search, highlights, notes, folders, versions, updates | Partial | S05 | Eshan | S04 | Notes stay with their file version | `docs/handoffs/S05-S07-web.md`, pages tested with the real server on one computer | In progress |
| P15a | Question bank, versions, formats, tagging, import | Partial | S06 | Partner | S05 | Used questions cannot change | None | Unstarted |
| P15b | Exams: frozen paper, server deadline, autosave, accommodations | Simulated | S06 | Partner | S05 | Reconnect and two tabs give one score | None | Unstarted |
| P15c | Results, explanations, retry, report download | Partial | S06 | Eshan | S05 | Provisional until released | `docs/handoffs/S05-S07-web.md`, pages tested with the real server on one computer | In progress |
| P16 | Mistake Book, flashcards, review schedule | Partial | S06 | Eshan | S05 | One mistake per attempt and item | `docs/handoffs/S05-S07-web.md`, pages tested with the real server on one computer | In progress |
| P17 | Assignments: due dates, files, revisions, disputes | Partial | S07 | Partner | S05 | Earlier version stays intact | None | Unstarted |
| P18 | Writing Studio: prompts, timer, scans, comments, comparison | Partial | S07 | Eshan | S05; P17 | Paragraph comments stay on their revision | `docs/handoffs/S05-S07-web.md`, pages tested with the real server on one computer | In progress |
| P19 | Study Planner: capacity, views, catch-up, reminders, timer | Partial | S08 | Eshan | S05, S06 | Manual edits survive recalculation | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer | In progress |
| P20a | Performance metrics, weekly and monthly reports | Partial | S08 | Partner | S05, S06 | Small samples say insufficient data | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer | In progress |
| P20b | JUPAS search, scenarios, comparison, checklist | Simulated | S08 | Partner | S05, S06; reviewed official sources | Dated sources and stated year | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer | In progress |
| P21a | Zoom scheduling, joining, hosting, office hours | Missing | None | None | None | None | [record 0015](../architecture/decisions/0015-no-live-classes.md) | Superseded |
| P21b | Hand raise, chat, polls, materials, feedback | Simulated | None | None | None | None | [record 0015](../architecture/decisions/0015-no-live-classes.md) | Superseded |
| P21c | Attendance, recording consent, replay | Simulated | None | None | None | None | [record 0015](../architecture/decisions/0015-no-live-classes.md) | Superseded |
| P22 | Daily game (see D03) | Missing | S10 | Both | S04, S06 | See D03 | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer | In progress |
| P23 | Global blog and threads (see D04) | Partial | S09 | Both | S04, S05 | See D04 | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer | In progress |
| P24 | Questions at a timestamp or page, tutor queue, escalation | Partial | S05 | Eshan | S04 | Reply opens the exact lesson version | None | Unstarted |
| P25a | AI tutor: hints, sources, languages, practice creation | Simulated | S12 | Partner | S05, S09; AI provider approval | Locked content never appears in an answer | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer; made-up AI, switched off | In progress |
| P25b | Teaching assistant drafts | Simulated | S12 | Partner | S05, S09; AI provider approval | AI cannot release a grade | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer; made-up AI, switched off | In progress |
| P25c | Chat launcher and six quick topics | Working | S12 | Eshan | S05, S09 | Hidden in exams; human route always works | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer | In progress |
| P26a | Access and payment tickets | Partial | S04 | Eshan | S03 | Learner can track and reopen; staff see the parent contact only within an assigned case | `docs/handoffs/S04-server.md` and `docs/handoffs/S04-web.md` | In progress |
| P26b | Queues, notes, templates, escalation, satisfaction | Partial | S09 | Partner | S04, S05 | Internal notes never reach the customer | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer | In progress |
| P27 | Guardian invitation, scopes, purchases, revocation | Simulated | None | None | None | None | `docs/operations/decisions.md`, decision 18 | Superseded |
| P28a | Staff access: invitation, grant and removal by a Super admin | Partial | S02 | Partner rules, Eshan screens | S01 | Nobody becomes staff by registering; removal applies on the next request | `docs/handoffs/S02.5.md`, server, and `docs/handoffs/S02.6.md`, page | In progress |
| P28b | Administration: people, courses, access, bulk actions, analytics | Partial | S13 | Both | S04, S09 | Bulk preview and full audit | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer | In progress |
| P29a | Editorial CMS, menus, media, rollback | Partial | S03, finished in S13 | Eshan | S02 | Withdrawn content leaves the cache | `docs/handoffs/S03-server.md`, server; pages in pull request 39; media comes later | In progress |
| P29b | Campaigns, audiences, limits, attribution | Working | S13 | Eshan | S04, S09 | Duplicate impressions do not count | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer | In progress |
| P30a | Profile, parent contact, devices, sessions, consent | Partial | S02 | Eshan | S01 | Signing out a device ends its session; only the student can change the parent contact | `docs/handoffs/S02.3.md` and `docs/handoffs/S02.4.md` | In progress |
| P30b | Notifications: basic in S04, preferences and quiet hours later | Partial | S04, finished in S13 | Partner | S03 | One message per event and channel | `docs/handoffs/S04-server.md` and `docs/handoffs/S04-web.md` | In progress |
| P30c | Data requests, deletion, health, maintenance, policies, feedback | Simulated | S13 | Both | S04, S09; client-approved policies | Client-approved policy text | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer | In progress |

## Additions

Source: DSC-02 sections B2, F and G, from `req.txt` in Appendix O.

| ID | Requirement | Demo today | Stage | Lead | Depends on | Test | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D01 | First name, last name, phone and verified email required, including imported users. Asked once, not at each sign-in, by decision 6. No SMS, by decision 7. | Missing | S02 | Partner rules, Eshan screens | S01; Brevo for staging | Direct API calls fail until complete; shared phones and single names work | `docs/handoffs/S02.2.md`, `S02.3.md`, `S02.8.md`, `S02.8b.md`, `S02.8c.md`, `S02.10-server.md` and `S02.10-pages.md`. Imported users missing. | In progress |
| D02 | Send report from essay review: fixed snapshot, both languages, secure link | Missing | S07 | Partner delivery, Eshan action | S05; P17, P18, mail provider | Wrong recipient, expired link, bounce and double press | None | Unstarted |
| D03a | Daily game: 5 or 6 questions, at least two subjects, one attempt, Hong Kong midnight | Missing | S10 | Eshan game, Partner engine | S04, S06; D03b, game entitlement | 23:59 to 00:00, two devices, content shortage | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer | In progress |
| D03b | Batch question upload with review, error report and reversal | Missing | S06 importer, S10 review | Partner | S05 | Same file twice changes nothing | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer | In progress |
| D04 | Global feed: links, replies, tags, follow, mute, block, moderation | Partial | S09 | Eshan feed, Partner audience rules | S04, S05 | Hidden posts vanish from search and cache | `docs/handoffs/S08-S13-server.md` and `docs/handoffs/S08-S13-web.md`, both sides joined and tested on one computer | In progress |

## Engineering obligations

Source: DSC-02 section I, from "Prompts for bettering" in Appendix O. S15 re-verifies all 32.

| ID | Requirement | Demo today | Stage | Lead | Depends on | Test | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E01 | Redis cache for public data | No server | S03 | Partner | S02; Upstash | Edit, expiry, revocation and outage | `docs/handoffs/S14-S17-server.md`, change, end and outage with a stand-in; waits for Upstash | In progress |
| E02 | Debounced search | No server | S03 | Eshan | S02 | Old results never replace new ones | Pull request 39 | In progress |
| E03 | Lazy-loaded images | No server | S01 | Eshan | S00 | Network trace; hero not delayed | `docs/handoffs/S14-S17-web.md`; banners and the media library load late, pictures in questions do not on purpose | In progress |
| E04 | WebP photos | No server | S03 | Eshan | S02 | Size and quality comparison | `docs/handoffs/S14-S17-web.md`, made in the browser before sending; quality still to be looked at with real photos | In progress |
| E05 | Cursor paging | No server | S03 | Partner | S02 | Insert between pages | `docs/handoffs/S03-server.md`, new courses added between pages | Implemented |
| E06 | No N+1 queries | No server | S03 | Partner | S02 | Query count at 1, 20 and 50 items | `docs/handoffs/S03-server.md`, the course list at 1, 20 and 50 | Implemented |
| E07 | Brotli | No server | S01 | Partner | S00; hosted preview | Response with and without the header | `docs/handoffs/S14-S17-server.md`, waits for the hosting | Blocked |
| E08 | Skeleton loaders | No server | S01 | Eshan | S00 | Ends on empty and failed loads | `docs/handoffs/S01.3b.md` | In progress |
| E09 | Optimistic UI for reversible actions | No server | S03 | Eshan | S02 | Failed save restores state | Pull request 39, wishlist | In progress |
| E10 | No layout shift | No server | S01 | Eshan | S00 | CLS at or below 0.1 | `docs/handoffs/S01.3c.md` | In progress |
| E11 | Responsive layouts | No server | S01 | Eshan | S00 | Nine widths, touch and zoom | `docs/handoffs/S01.3c.md` | In progress |
| E12 | Distinct empty and error states | No server | S01 | Eshan | S00 | Each has a next action | `docs/handoffs/S01.3b.md` | In progress |
| E13 | Page transitions | No server | S01 | Eshan | S00 | Back, forward and refresh | `docs/handoffs/S01.3c.md` | In progress |
| E14 | Argon2id | No server | S02 | Partner | S01 | Hash marker and staged timing | `docs/handoffs/S14-S17-server.md`, the time on the hosting is missing | In progress |
| E15 | Keys on the server | No server | S01 | Partner | S00 | Scan of bundles, maps and logs | `docs/handoffs/S01.1.md` | Implemented |
| E16 | Role-based access | No server | S02 | Partner | S01 | Nine-role allow and deny matrix | `docs/handoffs/S02.5.md`, server, and `docs/handoffs/S02.6.md`, menus and refusals | In progress |
| E17 | SQL injection prevention | No server | S02, with the first query that takes input | Partner | S01 | Bound queries; hostile input tests | `docs/handoffs/S02.1.md` | In progress |
| E18 | Rate limits | No server | S02 | Partner | S01 | Shared counters across instances | `docs/handoffs/S14-S17-server.md`, two servers count together on one computer; waits for the hosting | In progress |
| E19 | Secure cookies | No server | S02 | Partner | S01 | Rotation, logout and cross-origin denial | `docs/handoffs/S02.1.md`, `docs/handoffs/S02.3.md` | In progress |
| E20 | Horizontal scaling | No server | S04 | Partner | S03 | Multi-instance load in S15 | None | Unstarted |
| E21 | Job queue | No server | S04 | Partner | S03; Upstash | Interrupt and replay | `docs/handoffs/S14-S17-server.md`, stopped in the middle and done again, once, with a stand-in for the queue | In progress |
| E22 | Stateless servers | No server | S01, sessions in S02 | Partner | S00 | Restart between requests | `docs/handoffs/S01.5.md` | In progress |
| E23 | Load balancing | No server | S01, managed by the hosting | Partner | S00; hosted preview | Parallel load without sticky sessions | `docs/handoffs/S14-S17-server.md`, two servers on one computer without a fixed one; waits for the hosting | In progress |
| E24 | Circuit breakers | No server | S04 | Partner | S03 | Controlled provider outage | `docs/handoffs/S14-S17-server.md`, made-up outages of payments and emails | In progress |
| E25 | Idempotency keys | No server | S04 | Partner | S03 | Concurrent retries count once | `docs/handoffs/S14-S17-server.md`, two at once for every request that adds something | In progress |
| E26 | Backups of database and files | No server | S05 | Partner | S04 | Restore drill in S15 | None | Unstarted |
| E27 | Structured logs | No server | S01 | Partner | S00 | Trace a failure with no personal data | `docs/handoffs/S01.4.md`, `docs/handoffs/S01.5.md` | Implemented |
| E28 | OpenTelemetry | No server | S01, full journey in S04 | Partner | S00 | One trace from checkout to receipt | `docs/handoffs/S14-S17-server.md`, one trace from checkout to receipt on one computer; waits for the hosting | In progress |
| E29 | Timeouts | No server | S01 | Partner | S00 | Slow calls end predictably | `docs/handoffs/S14-S17-server.md`, companies and the database | In progress |
| E30 | Integration tests | No server | S01 | Partner | S00 | Real disposable Postgres in CI | `docs/handoffs/S01.4.md` | Implemented |
| E31 | Automated rollback | No server | S15 | Partner | S01 to S14 | One rollback, no loop | None | Unstarted |
| E32 | p95 latency monitoring | No server | S01 basic, S15 alerts | Partner | S00 | Alert drill | `docs/handoffs/S01.5.md` | In progress |

## Interactions

Source: DSC-02 section J, from "For Better UI" in Appendix O.

| ID | Requirement | Demo today | Stage | Lead | Depends on | Test | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| U01 | Toggle squash: preferences | Not assessed | S01 | Eshan | S00 | Keyboard, reduced motion, visual test | `docs/handoffs/S01.3b.md` | In progress |
| U02 | Hold to confirm: deleting drafts and content | Not assessed | S13 | Eshan | S04, S09 | Keyboard, reduced motion, visual test | `docs/handoffs/S08-S13-web.md`, `e2e/controls.spec.ts` | In progress |
| U03 | Magnetic button: one discovery action | Not assessed | S13 | Eshan | S04, S09 | Keyboard, reduced motion, visual test | `docs/handoffs/S08-S13-web.md`, `e2e/controls.spec.ts` | In progress |
| U04 | Tab pill glide: course and dashboard tabs | Not assessed | S01 | Eshan | S00 | Keyboard, reduced motion, visual test | `docs/handoffs/S01.3b.md` | In progress |
| U05 | Skeleton handoff: course and dashboard loading | Not assessed | S01 | Eshan | S00 | Keyboard, reduced motion, visual test | `docs/handoffs/S01.3b.md` | In progress |
| U06 | Button to progress: uploads | Not assessed | S05 | Eshan | S04 | Keyboard, reduced motion, visual test | None | Unstarted |
| U07 | Origin-aware menu: header and row menus | Not assessed | S01 | Eshan | S00 | Keyboard, reduced motion, visual test | `docs/handoffs/S01.3b.md` | In progress |
| U08 | Search expand: header search | Not assessed | S03 | Eshan | S02 | Keyboard, reduced motion, visual test | Pull request 39 | In progress |
| U09 | Velocity tilt: planner tasks | Not assessed | S08 | Eshan | S05, S06 | Keyboard, reduced motion, visual test | `docs/handoffs/S08-S13-web.md`, `e2e/controls.spec.ts` | In progress |
| U10 | Liquid heart: wishlist | Not assessed | S03 | Eshan | S02 | Keyboard, reduced motion, visual test | Pull request 39 | In progress |

## Acceptance journeys

Source: DSC-02 section K. Use separate logged-in browsers.

| ID | Requirement | Demo today | Stage | Lead | Depends on | Test | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| W01 | Purchase to My Courses, with coupon and receipt | Discount, failed and paid steps tried | S04 | Eshan browser test, Partner data evidence | Payment sandbox | Success and failure proof in section K | `e2e/buying-real.spec.ts`, Linux, 26 December 2026, `staging` at `ec4af64`, made-up payment company; the sandbox run is missing | In progress |
| W02 | Tutor draft to approved course with video and notes | Not run | S05 | Eshan browser test, Partner data evidence | S03 approval, Bunny | Success and failure proof in section K | None | Unstarted |
| W03 | Targeted banner to destination | Not run | S13 | Eshan browser test, Partner data evidence | S03 CMS | Success and failure proof in section K | `e2e/operations-real.spec.ts`, Windows, 27 December 2026, joined copy, not pushed | In progress |
| W04 | Assignment, assistant draft, tutor release | Not run | S07 | Eshan browser test, Partner data evidence | File intake, notifications | Success and failure proof in section K | None | Unstarted |
| W05 | Timestamped question and reply | Not run | S05 | Eshan browser test, Partner data evidence | Notifications | Success and failure proof in section K | None | Unstarted |
| W06 | Mock, mistakes, revision task | Not run | S06 | Eshan browser test, Partner data evidence | Basic task record; full planner in S08 | Success and failure proof in section K | None | Unstarted |
| W07 | Chat to ticket, reply, reopen | Not run | S12 | Eshan browser test, Partner data evidence | S09 tickets | Success and failure proof in section K | `e2e/operations-real.spec.ts`, Windows, 27 December 2026, joined copy, not pushed | In progress |
| W08 | Shopify dry run, fix, import | Not run | S14 | Eshan browser test, Partner data evidence | S04 grants | Success and failure proof in section K | `docs/handoffs/S14-S17-server.md` and `docs/handoffs/S14-S17-web.md`, both sides joined and tested on one computer: `e2e/launch-real.spec.ts` and `former-shop.test.ts`, with a made-up file | In progress |
| W09 | Refund and remaining access | Not run | S04 | Eshan browser test, Partner data evidence | Payment sandbox | Success and failure proof in section K | `e2e/buying-real.spec.ts`, Linux, 26 December 2026, `staging` at `ec4af64`, made-up payment company; the sandbox run is missing | In progress |
| W10 | Zoom class, poll, attendance, replay | Not run | None | None | None | None | [record 0015](../architecture/decisions/0015-no-live-classes.md) | Superseded |
| W11 | Plan, miss, reschedule | Not run | S08 | Eshan browser test, Partner data evidence | Notifications | Success and failure proof in section K | `e2e/operations-real.spec.ts`, Windows, 27 December 2026, joined copy, not pushed | In progress |
| W12 | Essay, report, revision | Not run | S07 | Eshan browser test, Partner data evidence | D02 | Success and failure proof in section K | None | Unstarted |
