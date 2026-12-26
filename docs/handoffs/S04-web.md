# S04 pages handoff

| Item | Value |
| --- | --- |
| Issue and owner | S04 Buying a course, pages, Eshan Jain. No GitHub issue exists yet. |
| Branch and base | `claude/project-thread-hn4qos`, from `staging` |
| Contract | `docs/contracts/s04-commerce.md`, unchanged |

## What now exists

Everything is in English and Traditional Chinese.

- **For students:** Add to cart on the course page, cart, checkout, the page that waits for the payment, purchases, refund requests, receipts, My Courses, notifications and support tickets.
- **For Finance and Super admins:** orders, payments and refunds, with a decision on a payment that gave no access.
- **For Marketing and Super admins:** coupons.
- **For Support and Super admins:** tickets, with private notes and the parent contact.

## Choices to review

| Choice | Why |
| --- | --- |
| Coming back from the payment company proves nothing | The page asks the server for the order, quickly at first, and stops after two minutes with a button to check again |
| When the total changed, checkout pays nothing and lists what is different | The student agrees to the new total before paying |
| A search for a person is never in the page's address | Browser history and server logs would keep a name or an email |
| The receipt shows both languages, and is saved as a PDF from the browser's print window | No server work is needed for a file |
| The course page still works without the enrolment address | It then shows the course without a way to buy it |

## Limits of this work

- The pages were tested against a stand-in for the server of S04, which follows the contract. **They have not run with the real one yet.**
- Moving a batch does not say how many students are affected.
- My Courses lists the courses. Lessons come in a later stage.
- Gifts, group places and school licences need their own agreement.
- Automated checks look at accessibility. Nobody has tried the pages with a screen reader.

## Data, migration, queue and environment impact

None from the pages.

## Next action

1. Join with the S04 server, and test W01 and W09 from start to finish.
2. Sukhad reviews. Eshan approves the server's changes to payments, refunds and course access.
