# Demo inventory

The demo has 74 distinct menu destinations across ten roles, and none is production-verified. "Working" means the action changes data in that browser only.

Addresses follow `#/role/page/item`. For example, `#/3/54/0` opens Super admin permissions with no login. All data sits under one browser storage key, `celestial-v1`.

## Menus by role

| Role | Address | Entries | Menu |
| --- | --- | --- | --- |
| Public website | `#/0` | 10 | Home, Courses, Digital Notes, Mock Tests, Our Tutors, DSE Insights, About Us, Contact, Student Dashboard, Cart |
| Student | `#/1` | 25 | Home, My Courses, Courses, Live Classes, Study Planner, Practice, Mock Tests, Assignments, Writing Studio, Digital Notes, My Notebook, Flashcards, Mistake Book, Doubt Solving, AI Tutor, Performance, Exam Calendar, JUPAS Planner, Saved Resources, Community, Purchases, Notifications, Help Centre, Settings, Certificates |
| Tutor | `#/2` | 18 | Overview, My Courses, Course Builder, Video Library, Digital Notes, Question Bank, Assignments, Mock Tests, Essay Marking, Doubt Solving, Live Classes, Students, Performance, Calendar, Announcements, AI Teaching Assistant, Earnings, Settings |
| Super admin | `#/3` | 29 | Overview, Students, Tutors, Staff, Courses, Categories, Content Library, Course Approvals, Orders, Payments, Refunds, Subscriptions, Enrolments, Coupons, Campaigns, Banner Management, Announcements, Notifications, Support Tickets, Analytics, Shopify Migration, Video Management, Website Management, Roles & permissions, Audit Logs, Integrations, System Settings, Upcoming batches, Student reviews |
| Finance | `#/4` | 8 | Overview, Payments, Orders, Refunds, Settlement, Earnings, Reports, Disputes |
| Marketing | `#/5` | 6 | Overview, Campaigns, Banner Management, Coupons, Announcements, Analytics |
| Customer support | `#/6` | 5 | Overview, Support Tickets, Students, Help Centre, Analytics |
| Parent | `#/7` | 10 | Overview, My Courses, Attendance, Performance, Assignments, Exam Calendar, Feedback, Purchases, Courses, Sharing |
| Content manager | `#/8` | 10 | Overview, Website Management, DSE Insights, FAQs, Digital Notes, Media, Review, Banner Management, Upcoming batches, Student reviews |
| Teaching assistant | `#/9` | 9 | Overview, My Courses, Students, Doubt Solving, Assignments, Essay Marking, Attendance, Resources, Performance |

A further set of screens opens from links: lesson, course details, checkout, exam, reader, classroom, results, compare, policies and system status.

## Screens by area

| Area | Status | What it does today | Gap to production |
| --- | --- | --- | --- |
| Home, tutors, reviews, batches | Working | Reads editable local records; carousel pauses | Real, authorised reviews and seat counts |
| Catalogue, compare, wishlist | Working | 36 seeded courses with filters and three sorts | Server search, paging, recommendations |
| Course details | Working | Price, four chapters, waitlist, gift | Unlimited modules, renewals, policies |
| Cart and checkout | Simulated | Discounts, gifts, groups; buttons choose the payment result | Real provider, stock holds, safe retries |
| Receipts and refunds | Simulated | PDF pictures marked DEMO; partial and full refunds | Verified receipts, ledger, second approver |
| Player | Simulated | A slide and a timer; bookmarks and progress work | Bunny video, captions, signed access |
| Reader and notes | Partial | Three generated pages, highlights, sticky notes | Real PDF files, versions, folders |
| Practice and exams | Working | 240 generated questions, flags, timer, resume | Server timing, hidden answers, more question types |
| Mistake Book and flashcards | Working | Reasons, retry, reveal, known | Recall ratings and a review schedule |
| Assignments and essay marking | Partial | Text submissions, mark, reply, status | Files, versions, grade release, reports |
| Writing Studio | Partial | Two prompts, word count, rule-based tips | Paragraph comments, rubric versions, report sending |
| Planner and calendar | Working | Generates tasks; drag, edit, catch up | Capacity checks, reminders, export |
| Performance | Partial | Computed from local results | Definitions, minimum samples, tutor feedback |
| JUPAS | Simulated | Three fictional institutions | Reviewed, dated official rules |
| Community | Partial | One shared list with replies and a report flag | Permanent links, moderation, privacy |
| Live classes | Simulated | Local room with hand, poll and chat | Zoom, roles, attendance events, replay |
| AI Tutor and assistant | Simulated | Preset text | Live model with access filter and limits |
| Support chat and tickets | Partial | Six preset topics; tickets with internal notes | Real handoff, permissions, response times |
| Parent area | Simulated | Shows the selected student's data with two hide switches | Not built, by the client's decision of 26 December 2026 |
| Course builder and approvals | Partial | Draft, submit, approve, duplicate | Rejection comments, revisions, no self-approval |
| Campaigns and banners | Working | Placement, dates, audience, limit, clicks | Preview by audience, real attribution |
| Finance, analytics | Partial | Totals from local orders; some fixed figures | Measured data and defined metrics |
| Shopify migration | Simulated | Ten invented learners, one mismatch, rollback | Real read, dry run, safe reversal |
| Roles & permissions | Simulated | Saves choices that nothing enforces | Server-enforced grants |
| Audit log | Partial | Date, role and page name | Actor, action, reason and change |
| Integrations, system status | Simulated | Fixed text | Live health data |

## Assets

- `logo.png`, 355 by 207 pixels, with a light grey background that the demo hides with CSS. The same logo is embedded in the HTML. Ask the client for a larger or vector original with a transparent background.
- Skyline, subject art, six portraits and all icons are drawn as inline SVG and can be extracted.
- Portraits, names, reviews, programmes and transactions are fictional.

## Reference version

The reference is `docs/reference/DSE-Celestial.html`. Do not edit it or serve it from the production site.

| Copy | SHA-256 |
| --- | --- |
| Named in DSC-02, and Eshan's original with Windows line endings | `5cdcda00d3a33f46f62d1bd99f74a4bdfb3216c357131df4811a033b9c2c661e` |
| As stored in Git, with Unix line endings | `0daa38aff3a2e45f35fc912879140180c25eaec632fd6431d7cd7e9a50b11bf1` |
| `docs/reference/logo.png` | `6a5e8c19ead98a51b324b8e4506d326c797405d822db316bf994f9fbfbb2adba` |

The two HTML copies differ only in line endings.

## Behaviour that must not carry over

| Demo behaviour | Production rule |
| --- | --- |
| Every question's answer key is in the page, and the correct option is always first in the data | Answers stay on the server until release |
| Exam timing and scoring run in the browser, and pausing stops the clock | The server owns the deadline and the score |
| A button marks an order as paid | Only a verified provider event grants access |
| Super admin publishes any course directly | A different person must approve |
| Courses are cut to exactly four chapters | Unlimited ordered modules |
| Migration rollback deletes imported learners and all their orders | Reverse only the batch's own effects |
| Retention (87%), storage, response times and the 2% fee are fixed numbers | Show measured values or say none exist |
| PDFs are pictures of pages | Real text with embedded Chinese fonts |

## What was checked

- **Read in full:** both briefs. **Read selectively:** the demo's script, with a few very long lines cut short and its styles only sampled.
- **Opened offline:** all 130 menu entries across the 10 roles, plus 10 detail screens as visitor and student, in both languages. There were no script errors and no network requests. No page scrolled sideways at 1366 px, or at 375 px for the English menu screens.
- **Tried in the demo:** a HK$630 course with DSE10 comes to HK$567. A failed payment gives no access and a successful one does. The admin permissions page opens by web address alone.
- **Not tested:** the other eleven journeys, accessibility tools, real phones and other browsers. Their status comes from reading the code.
- **Could not see:** collaborators, installed GitHub apps, deployment hooks and environments. The repository owner should confirm that no live deployment is connected before the first merge.
