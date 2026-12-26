# S03 contract: courses and site content

Status: proposed by Eshan Jain on 26 December 2026. Agreed when Sukhad Sahay approves the pull request that adds it.

Eshan approved the S03 scope and the way of working on 26 December 2026. The way of working is in [record 0014](../architecture/decisions/0014-stage-batches.md).

It covers P04, P05, P06, P12a, P12b, the first part of P29a, and E01, E02, E05, E06, E09, U08 and U10. The formats are in `src/contracts/catalogue.ts`, `publishing.ts` and `site-content.ts`. The made-up examples both sides test with are in `tests/support/catalogue-examples.ts`. Table and function design is Sukhad's.

## Slices

| Eshan, pages | Sukhad, server |
| --- | --- |
| W1 Course card, header search (U08), wishlist heart (U10) | S1 Tables and access rules |
| W2 Catalogue, filters, search, compare | S2 Drafts, approval, publishing, withdrawal |
| W3 Course page, wishlist, waitlist | S3 Public catalogue and search |
| W4 Home and information pages | S4 Site content |
| W5 Course builder and approvals | S5 Wishlist, waitlist, related courses |
| W6 Site content pages and subjects | S6 Cache and search limits |
| W7 Joining the pages to the real server, and whole-stage tests | Fixes for faults that W7 finds |

## Rules for everything

- **Nothing is free.** No reply holds learning content, a file, an answer or a lesson's address. A price is never zero.
- **Both languages or not at all.** Publishing needs English and Traditional Chinese. A public reply holds one language, chosen by `locale`.
- **Hidden means not found.** A draft, returned, scheduled, withdrawn or archived item answers `NOT_FOUND` to a visitor, exactly like one that never existed. It is also absent from lists, counts, filters, search, bundles and the wishlist.
- **Time decides by itself.** A scheduled version is public from its time, judged by the database's clock at each read. No timer or queue is needed. If several versions are due, the newest one counts.
- **Withdrawing works at once**, on the next request, whatever is cached.
- **Someone else's record** answers `NOT_FOUND`, not `ACTION_FORBIDDEN`.
- **Saving over someone's change** is a `CONFLICT`. Every change sends the `version` last read.
- **Every `POST` needs an `Idempotency-Key`.** A lost reply can then be asked for again.
- **Every publication decision is recorded** with `recordChange` in the same transaction: who, what, which version and when. Reasons and comments stay on the item, not in the audit log.
- **Nothing real is invented.** The pages hide a section that has no published content. The database starts with the subjects and empty pages only.

## A course

A course has at most one **working** version and one **live** version. Each version has a number.

| Working state | Meaning | Possible next |
| --- | --- | --- |
| `draft` | Being written | `submit` |
| `inReview` | Waiting for a Super admin. It cannot be edited. | `takeBack`, `approve`, `return` |
| `returned` | Sent back with comments | Editing makes it a `draft` again. `submit` also works. |
| `approved` | Agreed, not public | `publish`, now or at a time. Editing makes it a `draft`, and the approval is lost. |
| `scheduled` | Public from its time | `takeBack` makes it `approved` again. `publish` changes the time. It cannot be edited. |

| Live state | Meaning | Possible next |
| --- | --- | --- |
| `published` | Visitors see it | `withdraw` |
| `withdrawn` | Nobody sees it | `publish`, if there is no working version. The same version returns, without a new approval. |

- **The live version stays public** while a newer one is written, reviewed, returned or scheduled. Publishing replaces it.
- **Editing a course with no working version** starts one from the live version.
- **`withdraw`** also turns a scheduled version back into `approved`, so nothing comes back by itself.
- **`archive`** needs a course that is not published, scheduled or in review. It hides the course from the usual lists. Nothing is deleted.
- **A course is never sold without its approval.** The price is part of the version, so approving the course approves the price, and a new price needs a new version.
- **`submit` needs `courseReadySchema`.** Otherwise the reply is `VALIDATION_FAILED`, naming each field. It also needs a subject that is not hidden, published tutor profiles, and published courses in a bundle. A bundle cannot contain a bundle.
- **The address** (`slug`) is unique among all courses, including archived ones, and fixed after the first publication. One already used is `ALREADY_USED` on `slug`.

### Who may do what

| Action | Permission | And |
| --- | --- | --- |
| Create | `course.create` | The creator becomes the owner |
| Edit, `archive`, `unarchive` | `course.edit` | The owner |
| `submit`, and `takeBack` from review | `course.submit` | The owner |
| `approve`, `return` | `course.approve` | Not the owner, and nobody who edited or submitted that version |
| `publish`, `withdraw`, and `takeBack` of a scheduled version | `course.publish` | The same people as for `approve` |

- Someone who is both a Tutor and a Super admin still cannot approve or publish their own course. They get `ACTION_FORBIDDEN`.
- `approve` and `publish` also need `requireProof`. `withdraw` does not, so that a mistake can be undone quickly.
- Two people who act at the same moment get one result and one `CONFLICT`.
- Removing someone's Tutor workspace leaves their courses as they are. Giving a course to another owner is S13.
- `tutors` on a course are the public profiles shown. They give nobody any access.

## Site content

Pages, articles, FAQs, tutor profiles, batches and reviews all work in the same way, with fewer states: `draft` and `scheduled`, then `published` and `withdrawn`. There is no approval step.

| Kind | Permission to edit | Permission to publish, withdraw and order |
| --- | --- | --- |
| `pages` | `page.edit` | `page.publish` |
| `tutors` | `page.edit` | `page.publish` |
| `articles` | `article.edit` | `article.publish` |
| `faqs` | `faq.edit` | `faq.edit` |
| `batches` | `batch.manage` | `batch.manage` |
| `reviews` | `review.moderate` | `review.moderate` |

- `restore`, `archive` and `unarchive` need the permission to edit. Archiving needs an item that is not published or scheduled.
- `publish` needs the kind's schema in `contentReadySchemas`. A scheduled item can be edited, which makes it a `draft` again.
- **`withdraw`** and publishing again work as for a course.
- **Pages** are the fixed list `pageKeys`. They cannot be created, archived or given another key. Every page but `home` and `announcement` needs a body in both languages to publish.
- **Legal pages** (`terms`, `privacy`, `refunds`, `community`) stay unpublished until the client approves the text. Publishing them does not change which terms people accept when they register.
- **Batches** close no later than they start. A batch is public only while its course is. It leaves the public lists when it starts.
- **Reviews** need `permission`, which says how the person agreed. It is for staff and never public. A review's words stay in their own language.
- **Order** applies to FAQs, tutors and reviews. A new item goes last.

## Subjects

The migration adds these twelve, in this order, with `levelsReviewed` false. Visitors see result levels only after an academic reviewer has approved them.

| Key | English | Traditional Chinese |
| --- | --- | --- |
| `english-language` | English Language | 英國語文 |
| `chinese-language` | Chinese Language | 中國語文 |
| `mathematics` | Mathematics | 數學 |
| `mathematics-m1` | Mathematics M1 | 數學 M1 |
| `mathematics-m2` | Mathematics M2 | 數學 M2 |
| `biology` | Biology | 生物 |
| `physics` | Physics | 物理 |
| `chemistry` | Chemistry | 化學 |
| `economics` | Economics | 經濟 |
| `geography` | Geography | 地理 |
| `history` | History | 歷史 |
| `citizenship-and-social-development` | Citizenship and Social Development | 公民與社會發展 |

Levels start as 5\*\*, 5\*, 5, 4, 3, 2, 1 and U. Citizenship and Social Development starts as Attained and Not attained. They are only a starting point for the reviewer. `category.manage` is a new permission, held by Super admins.

Course types and forms are fixed lists in the code, because later stages give some of them their own behaviour.

## Requests

Every address starts with `/api/v1`. The usual errors and rules in [api-v1.md](api-v1.md) apply.

### Anyone

These need no session, and the reply never depends on who asks. `RATE_LIMITED` applies to `GET /search`, and to `GET /courses` with `q`.

| Request | Sends | Success | Notes |
| --- | --- | --- | --- |
| `GET /catalogue/options` | `localeQuerySchema` | `catalogueOptionsSchema` | Only values that a published course has |
| `GET /courses` | `courseQuerySchema` | `coursesResponseSchema` | A cursor belongs to its own filters and sort. Used with others, it is `VALIDATION_FAILED`. |
| `GET /courses/{slug}` | `localeQuerySchema` | `courseDetailSchema` | `NOT_FOUND` |
| `GET /courses/{slug}/related` | `localeQuerySchema` | `relatedCoursesResponseSchema` | `NOT_FOUND` |
| `GET /batches` | `batchQuerySchema` | `batchesResponseSchema` | Soonest first |
| `GET /search` | `searchQuerySchema` | `searchResponseSchema` | |
| `GET /pages`, `GET /pages/{key}` | `localeQuerySchema` | `publicPagesResponseSchema`, `publicPageSchema` | `NOT_FOUND` for one |
| `GET /articles`, `GET /articles/{slug}` | `publicListQuerySchema`, `localeQuerySchema` | `articlesResponseSchema`, `articleSchema` | `NOT_FOUND` for one |
| `GET /faqs` | `faqQuerySchema` | `faqsResponseSchema` | |
| `GET /tutors` | `publicListQuerySchema` | `tutorsResponseSchema` | |
| `GET /reviews` | `publicListQuerySchema` | `reviewsResponseSchema` | |

- **Search** finds parts of words in both languages, whatever the case or the Unicode form. Chinese has no spaces, so it must find `代數` inside a longer title.
- **"Newest"** means the first publication, so a corrected course does not jump to the top.
- **Queries:** the number for a list is the same for 1, 20 and 50 items.
- **Browsers and Cloudflare keep no copy** of these replies in S03. They stay `no-store`. Only the server's own cache may hold them.

### A student

All need the Student workspace. Anyone else signed in gets `ACTION_FORBIDDEN`.

| Request | Sends | Success | Notes |
| --- | --- | --- | --- |
| `GET /saved-courses` | None | `savedCoursesResponseSchema` | Published courses only |
| `GET /wishlist` | `wishlistQuerySchema` | `wishlistResponseSchema` | |
| `PUT` and `DELETE /wishlist/{courseId}` | None | 204, also when repeated | `PUT` gives `NOT_FOUND` for a hidden course, and `ACTION_FORBIDDEN` when the list is full |
| `PUT` and `DELETE /waitlist/{courseId}` | None | 204, also when repeated | The same, and `CONFLICT` for a course that is `open` |

A waitlist sends nothing yet. The page says that we will be in touch when enrolment opens. Messages come with S04.

### Staff

| Request | Needs | Sends | Success | Errors besides the usual |
| --- | --- | --- | --- | --- |
| `GET /managed-courses` | `course.edit` for `own`, `course.approve` for `all` | `managedCoursesQuerySchema` | `managedCoursesResponseSchema`, last changed first | None |
| `POST /managed-courses` | `course.create` | `createCourseRequestSchema` | 201, `managedCourseSchema` | None |
| `GET /managed-courses/{id}` | Owner, or `course.approve` | None | `managedCourseSchema` | `NOT_FOUND` |
| `PUT /managed-courses/{id}/draft` | See above | `saveCourseRequestSchema` | `managedCourseSchema` | `NOT_FOUND`, `CONFLICT` |
| `GET /managed-courses/{id}/preview` | Owner, or `course.approve` | `localeQuerySchema` | `courseDetailSchema` | `NOT_FOUND`, and `VALIDATION_FAILED` naming what is missing |
| `POST /managed-courses/{id}/actions` | See above | `courseActionRequestSchema` | `managedCourseSchema` | `NOT_FOUND`, `CONFLICT`, `ACTION_FORBIDDEN`, `PASSWORD_REQUIRED`, `SECOND_STEP_REQUIRED` |
| `GET /admin/subjects` | `category.manage`, or `course.edit` to fill the course form | None | `managedSubjectsResponseSchema` | None |
| `PUT /admin/subjects/{key}` | `category.manage` | `saveSubjectRequestSchema` | `managedSubjectSchema` | `NOT_FOUND`, `CONFLICT` |
| `GET /site-content/{kind}` | To edit that kind | `contentQuerySchema` | `contentListSchema(kind)` | `NOT_FOUND` for an unknown kind |
| `POST /site-content/{kind}` | To edit | `createContentRequestSchema(kind)` | 201, `contentItemSchema(kind)` | `ACTION_FORBIDDEN` for pages |
| `GET /site-content/{kind}/{id}` | To edit | None | `contentItemSchema(kind)` | `NOT_FOUND` |
| `PUT /site-content/{kind}/{id}/draft` | To edit | `saveContentRequestSchema(kind)` | `contentItemSchema(kind)` | `NOT_FOUND`, `CONFLICT` |
| `POST /site-content/{kind}/{id}/actions` | See above | `contentActionRequestSchema` | `contentItemSchema(kind)` | `NOT_FOUND`, `CONFLICT`, `ACTION_FORBIDDEN` |
| `GET /site-content/{kind}/{id}/history` | To edit | `pageQuerySchema` | `contentHistoryResponseSchema(kind)` | `NOT_FOUND` |
| `PUT /site-content/{kind}/order` | To publish that kind | `contentOrderRequestSchema` | 204 | `CONFLICT` if the set of items differs |

- **An action that is impossible now**, such as publishing a draft course, is a `CONFLICT`. One the person may never do is `ACTION_FORBIDDEN`.
- **`actions` and `canEdit`** in a reply are worked out by the server for the person asking. They only decide which buttons show.
- **A tutor picks from tutor profiles** in the course form. `GET /site-content/tutors` therefore also allows `course.edit`, to read only.
- **Bodies** of the two `draft` requests, and of `POST /site-content/{kind}`, may be up to 256 KB. Every other body keeps the usual limit.
- **A preview** is private. It shows the working version, or the live one if there is none.

## Pages built on the server

Search engines and a correct 404 need the course, article and information pages to be read on the server. `src/server/public-reads.ts` has three functions for that. S03.0 adds them with an answer of `unavailable`, and the page then asks from the browser. Sukhad gives them real answers in S3 and S4, keeping their types. The file is Sukhad's once this merges.

## Cache

- Behind one interface, with "none" as the default. Upstash is used only when its two settings exist. Nobody creates the account in S03.
- It holds public replies only. The key has the environment, a format version, the locale, the kind, a hash of the filters, and a **publication version** read from Postgres.
- The publication version changes in the same transaction as any publication, withdrawal, order or subject change. An old copy is then never read again, even if a slow request stores it late.
- A copy also ends by the next scheduled publication, batch closing or batch start, and after 5 minutes at most.
- If the cache fails or is slow, the page reads the database. Nobody sees an error.

This does what record 0007 asks without the outbox, which arrives in S04.

## New page addresses

| Page | Address after the locale | Who |
| --- | --- | --- |
| Wishlist | `/student/wishlist` | Student |
| Course editor | `/tutor/course-builder/{courseId}` | Tutor |
| Course review | `/admin/course-approvals/{courseId}` | Super admin |

## Left out of S03

| Left out | Where it goes |
| --- | --- |
| Buying, places left, sold out, coupons, "most popular", telling the waitlist | S04 |
| Uploaded pictures, photos, WebP (E04), files, video, the media library | S05 |
| Question sets, and release dates for each lesson | S05 and S06 |
| Several tutors editing one course, changing the owner, menus, banners | S13 |

## Tests

| Who | Proves |
| --- | --- |
| Sukhad | Every rule above by direct request, as the restricted logins: visitor, owner, another tutor, Super admin, Content manager and a person with two roles. Two actions at once. A repeated key. A scheduled time passing, including midnight in Hong Kong. Cache on, off and failing. |
| Eshan | Each page in both languages, by keyboard and at 320 px. Slow, empty, failed and offline. An old search never replaces a new one. The heart returns to its true state after a refusal. Typed text survives an ended session and a `CONFLICT`. |
| Both, at the end | A tutor writes a course, a Super admin returns it, then approves and publishes it. A visitor finds it in both languages. A newer version is reviewed while the old one stays. After withdrawal, the page, list, search, filters and wishlist no longer have it. |

Every reply in every test is checked with the shared schemas.

## Questions for Sukhad

1. Modules hold lessons directly, and a chapter is a module. Is one level enough? A second level later would mean a migration.
2. Is one address family for tutors and Super admins, `/managed-courses`, right? It avoids two copies of each rule.
3. Is 256 KB for drafts acceptable on Workers? The largest course the schema allows is bigger, and would get `PAYLOAD_TOO_LARGE`.
4. Does reading the publication version from Postgres at every public read cost too much? It is one small row, and makes a withdrawal immediate.
