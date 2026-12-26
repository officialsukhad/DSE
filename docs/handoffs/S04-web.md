# S04 pages handoff

| Item | Value |
| --- | --- |
| Issue and owner | S04 Buying a course, pages, Eshan Jain. GitHub issue 37 is the server's. |
| Branch and base | `claude/project-thread-hn4qos`, from `staging` |
| Contract | `docs/contracts/s04-commerce.md`, unchanged |

## What now exists

Everything is in English and Traditional Chinese.

- **For students:** Add to cart on the course page, cart, checkout, the page that waits for the payment, purchases, refund requests, receipts, My Courses, notifications and support tickets.
- **For everyone:** the seller's name and address in the footer, on the course page and at the checkout, once they are set. The order links to the refund policy it was made under.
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

- Buying a course is tested with the real server and the made-up payment company, in `e2e/buying-real.spec.ts`. Receipts, notifications, refunds, coupons and tickets are tested only against a stand-in that follows the contract, until server slices 4 to 6 are merged.
- `GET /seller` and `GET /orders/{id}/refund-terms` do not exist on the server yet. Until then the seller is left out, and the policy of an order says that it was not found.
- Moving a batch does not say how many students are affected.
- My Courses lists the courses. Lessons come in a later stage.
- Gifts, group places and school licences need their own agreement.
- Automated checks look at accessibility. Nobody has tried the pages with a screen reader.

## Data, migration, queue and environment impact

None from the pages.

## Next action

1. Add the refund test (W09) to `e2e/buying-real.spec.ts` after server slice 5, and finish W01 after slice 6, because its coupon needs the coupon requests.
2. Sukhad reviews. Eshan approves the server's changes to payments, refunds and course access.
