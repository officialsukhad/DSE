# What could be attacked, and what stops it

Written on 28 December 2026 by the assistant that also wrote the server, so **it does not replace an independent look**. What was tried ran on one computer with made-up data, never online.

## What is worth protecting

Students' names, phones and parents' contacts, essays and marks (many students are under 18), exam questions before their time, courses that cost money, payments, and the staff pages.

## Who could try, and what stops them

| Who and what | What stops it | Tested by |
| --- | --- | --- |
| **A student reads or changes another student's records** by changing an identifier | Who asks comes only from the session. The database itself filters every row by that person. A wrong identifier answers "not found", the same as one that does not exist. | `who-may-do-what.test.ts` and each part's own tests |
| **A student opens a course without paying**, or pays less | The price comes from the database at checkout. Access is given only by the payment company's signed message, or by the company's own answer when we ask. Coming back from the payment page proves nothing. | `checkout.test.ts` |
| **A student sees answers before handing in** | What is sent holds only listed fields. The key is not among them. | `attempts.test.ts` |
| **A member of staff goes beyond their job** | Each request asks for one permission, never for the name of a workspace. Every route with who may call it is in one list, and a new route without a line fails the test. Sensitive changes need the password again, and leave a line in a history that nobody can edit. | `routes.test.ts`, `who-may-do-what.test.ts`, `roles.test.ts` |
| **A Super admin turns bad, or is tricked** | A second step at sign-in, proof before sensitive changes, an email to the owner, the history. Two different names have to agree to go on with a launch. **One Super admin can still do much harm.** | `launch.test.ts` |
| **Someone has a stolen password** | Common and leaked passwords are refused, guesses are limited for each person and network, staff need a second step, a new password signs every device out, and new devices are shown | `sign-in.test.ts`, `limits.test.ts`, `second-step.test.ts` |
| **Someone finds out who has an account** | The same words, and about the same time, for known and unknown emails | `registration.test.ts`, `recovery.test.ts` |
| **A harmful file** is uploaded | Only some types, checked by content and size. Files stay in private storage, are given out as a download with a fixed type, and links end. Without a checker for harmful files, uploads are off online. | `files.test.ts` |
| **A tricky import file** (questions, the old shop) | Limits on size, lines and columns, every line checked, nothing saved before a person approves, formulas made harmless in what we give out | `question-imports.test.ts`, `former-shop.test.ts` |
| **Someone takes a gift, or a place, that is not theirs**, or learns who has an account from inviting | Only the verified email it was sent to can accept. There is no code or link to steal. The answer to an invitation is the same for every email, and a job tells those who have an account later. | `group-orders.test.ts` |
| **Forged or repeated payment messages** | The signature over the exact bytes, at most five minutes old, each used once, the amount compared, and a different amount goes to a person | `checkout.test.ts`, `refunds.test.ts` |
| **Another website acts for a signed-in person** | Writes from other addresses are refused, the cookie is not sent along, pages cannot be put into frames | `two-servers.test.ts`, `security-headers.test.ts` |
| **Words that contain code** in names, posts or lessons | React writes text as text. The browser runs scripts only from our own site, and our own inline ones. | `security-headers.test.ts` |
| **Asking so often that the site stops**, or that emails and money run out | Limits kept in the database, so that two servers count together. A cap for all emails of a day. | `two-servers.test.ts`, `limits.test.ts` |
| **Someone changes the code or the release** | Reviews by the other partner, actions pinned to one exact version, packages from a locked list, and a check that the other partner approved, for the release job that is still to be written. GitHub's free plan cannot force any of this on someone who may push | Not tested. It needs settings in GitHub. |

## What was found and repaired in this stage

- The pages had no rule about where scripts may come from, and no rule that browsers must use the encrypted address. Both are there now.
- A company that is down could hold up every request that needs it. It is now left alone for a while (`src/server/companies/guarded.ts`).
- Buying was open to everybody as soon as a server could sell. In production, the stage in the database now decides, also for old orders.
- A bad release right after another bad one would not have gone back to the good version. It does now.

The search for keys found none, in the files, in every earlier version of them in Git, and in what the build sends to browsers. One line looks like a key: it is Amazon's own published example, in a test. The packages have no known fault as of 27 December 2026 (`pnpm audit`).

## What we know and accept for now

- **Scripts written inside a page are allowed**, because the pages are built ahead and cannot carry a new number each time. If someone finds a way to put code into a page, that rule would not stop it.
- **The network of a visitor** comes from one header that the hosting must set itself (`VISITOR_ADDRESS_HEADER`). A port after the address is left out. If the header holds no address, all visitors share one count, and the log says `limits.noVisitorAddress`. That is strict: many people at once could then be told to wait. If a visitor can send that header, the limits by network stop nobody. Try it on the real hosting.
- **Files that the hosting sends without our server** may lack our rules for the browser. Look at that on the real hosting.
- **The two partners** hold every key between them. Nobody else could take over in an emergency.

## What an independent person should still look at

1. Sign-in, recovery and the second step, on the real site.
2. Whether one student can reach another's work, with two real accounts and every address in `tests/support/who-may-ask.ts`.
3. The real payment company's messages, once there is one. Only a made-up company was tried.
4. The settings at the hosting, Neon, GitHub, the file storage and Bunny: who can open them, with which second step.
5. The row rules and rights in the database, read by someone who did not write them.
6. Pages for staff, on the question what one angry member of staff could take along.
7. Whether personal data stays out of logs and traces on the real hosting.
