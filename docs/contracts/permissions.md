# Permissions

Status: names agreed in S01.2. Holders checked in S02.0b, and agreed. The server has worked them out since S02.5, and a request enforces its own when it is built.

- Names are `thing.action`. The typed list is `src/contracts/permissions.ts`.
- The server checks the permission, never the workspace name.
- A permission is not enough by itself. The server also checks the record, such as an assigned course or case.
- Students act on their own records, so they need no permission from this list. The same applies to a tutor viewing their own earnings or assigned students.
- The web app may hide a control the person cannot use. That is convenience, not protection.

| Permission | Allows | Holders |
| --- | --- | --- |
| `course.create` | Create a course | Tutor |
| `course.edit` | Change a course draft | Tutor |
| `course.submit` | Send a course for approval | Tutor |
| `course.approve` | Approve or return a submitted course | Admin, never on their own course |
| `course.publish` | Publish or withdraw an approved course | Admin, never on their own course |
| `video.manage` | Upload and organise videos | Tutor, Admin |
| `bankQuestion.edit` | Write and change question bank items | Tutor |
| `bankQuestion.import` | Import questions in bulk | Tutor |
| `class.schedule` | Schedule, move or cancel a live class | Tutor |
| `class.host` | Host a live class | Tutor |
| `submission.mark` | Mark submitted work as a draft | Tutor, Teaching assistant |
| `grade.release` | Release grades to learners | Tutor |
| `report.send` | Send an essay report | Tutor |
| `doubt.answer` | Answer a learner's question | Tutor, Teaching assistant |
| `doubt.escalate` | Pass a learner's question to someone else | Tutor, Teaching assistant |
| `attendance.record` | Record attendance | Teaching assistant |
| `resource.manage` | Manage teaching resources | Teaching assistant |
| `announcement.send` | Send an announcement | Tutor, Admin, Marketing |
| `order.view` | View orders | Finance, Admin, Support (Support sees a summary) |
| `payment.view` | View payments | Finance, Admin |
| `refund.approve` | Approve a refund | Finance, Admin |
| `subscription.manage` | Manage subscriptions | Finance, Admin |
| `dispute.manage` | Handle payment disputes | Finance |
| `settlement.manage` | Reconcile settlements | Finance |
| `earning.approve` | Approve tutor earnings | Finance |
| `financeReport.view` | View financial reports | Finance |
| `coupon.manage` | Manage coupons | Marketing, Admin |
| `campaign.manage` | Manage campaigns | Marketing, Admin |
| `banner.manage` | Manage banners | Marketing, Admin, Content |
| `ticket.view` | View support tickets | Support, Admin |
| `ticket.reply` | Reply to tickets | Support, Admin |
| `ticket.escalate` | Escalate tickets | Support, Admin |
| `page.edit` | Change public pages | Content, Admin |
| `page.publish` | Publish public pages, except the legal pages | Content, Admin |
| `policy.publish` | Publish or withdraw the legal pages | Admin |
| `article.edit` | Write articles | Content, Admin |
| `article.publish` | Publish articles | Content, Admin |
| `faq.edit` | Write and publish FAQs | Content, Admin |
| `media.manage` | Manage media files | Content |
| `note.publish` | Publish digital notes | Content |
| `batch.manage` | Manage upcoming batches | Content, Admin |
| `review.moderate` | Approve or hide student reviews | Content, Admin |
| `learner.view` | Look up any learner's account | Admin, Support (Support only for assigned cases) |
| `access.grant` | Give a learner access | Admin |
| `access.revoke` | Remove a learner's access | Admin |
| `role.grant` | Give or remove staff roles | Admin |
| `audit.view` | View audit logs | Admin |
| `analytics.view` | View analytics | Admin, Marketing, Support (each sees their own area) |
| `category.manage` | Change subjects, their order and result levels | Admin |
| `setting.edit` | Change system settings | Admin |
| `integration.manage` | Manage integrations | Admin |
| `migration.run` | Run the Shopify migration | Admin |
| `community.moderate` | Decide about reported and held posts | Support, Admin |
| `community.manage` | Open and change boards, and their limits | Admin |
| `game.edit` | Offer questions for the daily game and plan its sets | Tutor (own questions), Content |
| `game.approve` | Approve questions for the daily game | Content, Admin, never their own question |
| `referenceData.edit` | Enter exam dates and JUPAS programmes with their source | Content |
| `referenceData.publish` | Publish or withdraw exam dates and JUPAS programmes | Admin, never what they entered |
| `certificate.revoke` | Revoke a certificate | Admin |
| `aiDraft.create` | Ask for an AI draft for an own course, once AI is on | Tutor |
| `feedback.answer` | Read and answer feedback | Support, Content, Admin. A tutor sees content mistakes of their own courses without this. |
| `dataRequest.manage` | Handle requests about personal data and the yearly list | Admin |

`class.schedule`, `class.host` and `attendance.record` have no use since [record 0015](../architecture/decisions/0015-no-live-classes.md). No request checks them. They stay in the lists until a change that both developers agree removes them.

The holders follow DSC-02 section C and the menus in the web proposal. S02.0b checked each row against both and changed none. S03.0 added `category.manage`, and gave Admin articles and FAQs, because DSC-02 (P04) names both roles:

- Only the Super admin workspace, called Admin here, holds `role.grant`, `access.grant` and `access.revoke`.
- Support holds neither `refund.approve` nor `grade.release`. A teaching assistant marks, and only a tutor releases grades.
- A student holds nothing from this list.
- Someone with several workspaces holds the permissions of each.

The server's copy is `src/server/identity/permissions.ts`, and `tests/support/test-users.ts` holds the one that tests compare it with. Change all three together.
