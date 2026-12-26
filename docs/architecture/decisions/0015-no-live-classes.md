# 0015 No live classes

Status: Proposed, 26 December 2026. The client decided it, and Eshan Jain reported it that day. Accepted when Sukhad Sahay approves the pull request that adds it. It is decision 34 in [decisions.md](../../operations/decisions.md).

## Context

The client says that the site sells explainer videos, notes and tests, and has no live classes. The briefs plan live classes over Zoom as a whole stage, and S03 and S04 built class dates and places.

## Decision

Nothing is planned or built for live classes: no schedule, classroom, Zoom, polls, office hours, attendance, class recordings or replays. This overrides the briefs and the demo, which are not edited.

In this project a **batch** is a class with a first day, class times and a number of places. So batches lose their purpose too. "Batch" also means a group of uploaded questions or imported rows, and those stay.

## What changes in each stage

| Stage | Change |
| --- | --- |
| S03 | Upcoming batches (P04d) are no longer needed. The reviews carousel stays as P04b. |
| S04 | Places, and holding them (P07c), are no longer needed. Buying for several learners (P07b) stays, because it is about who pays, not about a class. |
| S05 | The student dashboard shows no next class. Bunny Stream holds recorded lessons only. |
| S07 | Teaching assistants record no attendance. |
| S08 | The planner and calendars hold study tasks and exam dates, not classes. |
| S11 | **Gone**, with P21a, P21b, P21c and W10. The other stages keep their numbers. |
| S13 | Analytics count no upcoming sessions. |
| S15 | The load test leaves out many people joining a class at once. |

No other stage loses anything.

## What stays

The client did not say that these go, so they stay in the plan: tutor profiles and the tutor workspace, recorded videos, notes, tests, the daily game, assignments, essay marking, written answers to students' questions, and the AI tutor.

**Open question for the client.** Eshan is not sure yet (26 December 2026), so these stay planned for now. Marking, written answers from a tutor and an AI tutor are more than explainer videos, notes and tests. Whether they stay affects how the business may truthfully describe itself, and what it asks the Education Bureau. Until the client answers, no page or text should say that no teaching or tutoring is offered.

## What is already built

Hidden, not removed, so that it is easy to bring back. Removing the code for good is a later choice.

| Built | Now |
| --- | --- |
| "Upcoming batches" page for staff | Hidden. It has no address and no menu entry. The page's file is kept. |
| Upcoming batches on the home page, class times on the course page, choosing a class in the cart | The code is kept. Each part shows only when a course has a batch, and staff have no page to add one. |
| "Live Workshop" as a course type, "Live classes" as something a course includes, "The class times don't suit me" as a refund reason | No longer offered. The server still knows them. A course that has one keeps it until staff change it. |
| Words about classes and places at checkout, payment, refunds and in the course form | Reworded in both languages |
| Batches, places and holds in the server and database | Kept, unused. Orders and refunds are built on the same functions, and removing them now would disturb the refund work. A Super admin or Content manager could still make a batch by a direct request. |

A course that never had a batch already works as the client describes: enrolment is open with no limit on places, and access starts at the payment. `docs/contracts/s04-commerce.md` says so under "Enrolment and places".

A course with a batch, even a draft, follows the rules for classes instead, unless that draft was never public and is archived. So test data with batches should be made again without them.

## Wording

- No page of the site calls the business a tutoring service. The tagline is "Learning for the HKDSE", 香港中學文憑試學習平台.
- In Chinese, three course types end in 班, a word for a class: 全科精讀班, 精讀溫習班 and 速成班. 課堂 is used for a recorded lesson. The native reader should say whether 課程 and 課節 are truer.
- "Our Tutors" (導師團隊) is true only if those people are tutors. The client should say what to call them.

## Consequences

- No Zoom account, licence or package is needed, which removes a slow approval.
- Coming back to live classes later needs a new decision and a new contract. The hidden parts would make it cheaper.
