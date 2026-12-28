# When something goes wrong

Three things first, always:

1. **Stop it from getting worse.** Pausing the sale (Launch, Pause) and read-only (Settings, Maintenance) are safe and can be undone.
2. **Tell the other person.** Do not wait until you are sure.
3. **Write down the time**, what you saw, and what you did. Delete nothing.

An alert never says that you must refund someone or change a mark. A person decides that, after looking.

## A payment is wrong

1. If it happens to more than one person, **pause the sale**. Payments that already began still finish, and give access.
2. Open the order. Compare it with the payment company's own page. **Their records decide what was paid.**
3. Paid, but no access: press the button that asks the company again. If that does not help, resolve the order on its own page. Never give the course by hand and forget the order.
4. Paid twice: refund the second one, from its order. Not at the company's page, because then we do not know of it.
5. Start the comparison on the page Finance, and look at what differs.
6. Only then go on with the sale. Write to the people it touched.

## Someone saw what they should not

1. **Close it**: turn off the link, take the access away, unpublish the page, or go back to the version before. If you do not know where it is, make the site read-only.
2. Keep the logs. Note the request numbers.
3. Call whoever leads when data leaks. Then follow [privacy-and-incidents.md](privacy-and-incidents.md), from step 3. Work to 48 hours.

## A test went wrong

1. **Do not change marks**, and do not reopen or delete a test. Every answer is saved with its time.
2. A wrong answer key: correct the key. The site marks again by itself, and shows that it did.
3. Many students cannot save: look at the page Site health. Tell them that saved answers are safe. Decide with the academic lead whether the test counts, for everybody alike.
4. One student lost the connection: the answers that the page showed as saved are there. A tutor can see them.
5. A question leaked before its time: unpublish it, and use another one.

## A company is down

Look at the page Integrations, then at the company's own status page. The site stops asking a company that fails five times in a row, tries again after 30 seconds, then less and less often, at least every 5 minutes. **You do not have to restart anything.**

| Company | What people notice | What to do |
| --- | --- | --- |
| Payments | They cannot open the payment page. Their order waits. | Nothing for half an hour. Then pause the sale, and say so on the site. |
| Email | Codes do not arrive, so nobody new can register. Other emails wait and go out later. | Put a note on the sign-in page. Do not press "send again" many times. |
| Videos | Videos do not start. Lessons, tests and files work. | Put a note on the site. |
| File storage | Files do not open or upload | Move the deadline of tasks that are due today. |
| Queue | Little. Our server does the work itself. | Nothing |
| Cache | Nothing. Pages are a little slower. | Nothing |
| Database | Almost everything | Look at Neon. Tell people. Do not try to repair it from here. |
| Hosting | Everything | Look at their status page. Tell people another way. |

When it is back, look at Failed emails and at the payments of that time before you call it finished.

## Take someone's access away, now

1. Page Staff, the person, remove all access. It works at their next click, on every device.
2. It was more than a normal goodbye? Also change every key that they knew: [settings-and-keys.md](settings-and-keys.md).
3. Take them out of GitHub, the hosting, Neon, Brevo, Upstash, Bunny, the payment company and Shopify. **The site's own page does not do that.**
4. Look at the change history for what they did in the last days.

A student whose account is misused: help them set a new password. That signs every device out.

## Afterwards

Repeat the test for what broke. Tell the people it touched, with words the client agreed to. Write one test that would have caught it. In the first weeks, both of you look at access, costs and alerts once a week.
