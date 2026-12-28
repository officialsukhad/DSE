# The client's acceptance

Someone who did not build the site works through this on the hosted practice site, with test payments and made-up people. Never use a real card, a real student or a real order export with names in it.

Each journey has the number that it has on the page **Pilot and launch**. After each one, write there what you tried, the version of the site (the first line of that page), and where the proof is. The people who tried it, not the people who built it, write "Passed".

## Before you start

- [ ] The version on the practice site is the one that will be released. A later version starts the affected journeys again.
- [ ] Made-up accounts exist: two students, two tutors, a Super admin and one person each for Content, Finance, Marketing and Support. Each has its own email address and its own browser window. Record no password here.
- [ ] A made-up course at HK$630, a coupon of 10%, and a mock test with a multiple-choice, a number and a written question.
- [ ] The payment company is in test mode, and the page of settings says so.
- [ ] A phone and a computer. Do every journey once in each language, half of them on the phone.

How to read a journey: do the steps in order. "You see" is what has to be there. "Also try" is what must not work. Reload the page after the last step: what you saw has to be there still.

## The journeys

### W01 Buying a course
1. As student A, find the course by its Chinese name while the site is in English. Add it to the cart. Use the coupon. *You see* HK$630, less HK$63, HK$567 to pay.
2. Pay with a test card that fails. *You see* that it failed, and the course is not in My Courses.
3. Pay again with one that works. *You see* the receipt, an email, and the course in My Courses.
4. As Finance, open the same order. *You see* two tries, HK$567 received, and one receipt.
- *Also try:* pressing Pay twice. Opening the order as student B. Opening a lesson as student B by its address. None may work, and nothing may be charged twice.

### W02 From a tutor's draft to a course
1. As tutor A, make a course with a video, notes and a price. Send it for approval.
2. As the Super admin, return it with a comment. As tutor A, change it and send it again. Approve it and publish it.
3. As a visitor, *you see* the course in both languages.
4. Withdraw it. *You see* that it is gone from the list, the search and its address at once.
- *Also try:* approving your own course. Reading the draft as tutor B.

### W03 A banner reaches its readers
1. As Marketing, make a banner for students, for today only. Look at both languages and the phone width. Start it.
2. As student A, press it. *You see* the page it promises. As a visitor, you do not see the banner.
3. End it. *You see* that it is gone, and its figures stay.

### W04 Handing in work and getting it back
1. As student A, open the assignment, write, close the browser, open it again. *You see* what you wrote. Hand it in.
2. As tutor A, mark it. Before you give it back, student A sees no mark. Give it back. *You see* a notification for student A that opens the feedback.
- *Also try:* reading the work as student B and as tutor B.

### W05 Asking a question in a lesson
1. As student A, play the video to a moment you remember, and ask a question there.
2. As tutor A, answer. As student A, open the notification. *You see* the answer, and the video starts at that moment.
- *Also try:* reading it as student B.

### W06 A mock test and its mistakes
1. As student A, start the test on the phone. Answer one question. Switch the phone to flight mode, answer another, and switch it back. *You see* both answers saved.
2. Open the same test on the computer. *You see* the same answers and the same time left.
3. Hand it in. *You see* one result. The wrong answer is in the Mistake Book.
- *Also try:* handing in twice. Changing an answer afterwards.

### W07 Getting help from Support
1. As student A, open the chat, then ask for a person. *You see* a ticket with a number.
2. As Support, take it, write a private note, ask Finance, answer, and close it. As student A, open it again.
3. *You see* everything except the private note as student A.

### W08 Moving orders from the old shop
Needs access to the shop, or its export with every name and email replaced.
1. As the Super admin, choose the file and rehearse. Match one product. Decide about one order. Rehearse again.
2. Import. *You see* sums that are the same on both sides, or a reason for each difference.
3. As a former customer, use the invitation. *You see* the course that was bought there.
4. Undo the import. *You see* that a course which the same person bought here stays.
- *Also try:* importing the same file again. Nothing may be added twice.

### W09 A refund
1. As student A, ask for a refund for the course of W01. As Finance, approve a part of it.
2. *You see* a credit note, the new balance, and the money in the payment company's test account.
3. Refund the rest. *You see* that the course closes, and another course of student A stays open.
4. For a second order, refuse. *You see* the reason as student B.
- *Also try:* refunding more than was paid. One person giving both approvals above the limit.

### W11 A study plan that changes
1. As student A, set goals and hours, and make the plan. Finish one task, move one by hand, and leave one undone.
2. On the next day, plan again. *You see* the undone task on a new day, and the one you moved is where you put it.

### W12 An essay and its second version
1. As student A, hand in an essay. As tutor A, mark it. As student A, hand in a second version.
2. *You see* both versions and the changes between them. The marks belong to the first.
3. Send the report to the parent. Open the link. Take the sharing back. *You see* that the link no longer opens.

### The other checks
| On the page | What to do | Who |
|---|---|---|
| Staff are trained | Each kind of staff worked through `docs/training/` | Every member of staff |
| Real phones and tablets, Accessibility, Chinese | `docs/operations/real-device-checks.md` | The people named there |
| Data was brought back, Alerts reach people | A rehearsal on **Site health** that passed | Sukhad and the client |
| Security, Many students at once | The reports of the server side | Sukhad |
| Accounts, details, legal texts, payments, agreements, ownership, support | A document of the client, by its name. Put no document on the page. | The client |

W10 (live classes) is not part of this release, by the client's decision.

## When something is wrong

Add it on **Pilot and launch** as a fault, at once and before you go on. One fault for each thing. Write the page, the language, the device, who you were signed in as, the steps, what you saw and what you expected. No names of real people.

| How bad | It is this when | What happens |
|---|---|---|
| **Blocks the launch** | Someone sees what belongs to another person. A course opens without payment, or does not open after it. Someone is charged twice. Work or an answer is lost. Imported orders do not add up. A legal text is missing. A password or key can be seen. Someone in danger is not noticed. | Stop that journey. Tell Eshan and Sukhad the same hour. It can never be accepted as it is. |
| **Serious** | Something people need does not work, and there is a detour. Or it works in only one language, or not with a keyboard or a screen reader. | Repaired before the next stage. The client may accept it in writing, with the detour, a name and a date. |
| **Small** | It looks wrong, or a word could be better, and nobody is held up. | On the list. It never holds up a release. |

When two people disagree, the worse one counts until both have looked. When it is not clear if someone's data was seen, treat it as if it was, and follow `privacy-and-incidents.md`.

A repair is done when the person who found the fault tried the same steps on the repaired version. The person who repaired it does not close it. After a repair near payments, access or handing in work, do W01, W04, W06 and W09 again.

## The pilot

1. The client names one course, at most how many students, the days, and what the pilot should show. They invite the students in writing.
2. Everyday questions go to Support. Look at **Site health** and the open faults every morning, and write down what was decided.
3. The pilot stops the same hour for anything that blocks the launch: press **Pause new accounts and sales** on **Pilot and launch**. Students keep what they have.
4. At the end, answer these with figures: How many started, and how many opened a second lesson? What did they ask Support? Did every payment match? Which faults are left?

## Agreeing

Two people agree on the page itself, with their own accounts: one for the client, one for the builders. Agreeing means: "I read the checks and the open faults, and I accept what is left." The site refuses when a check is missing. Print the record of the version and keep it.
