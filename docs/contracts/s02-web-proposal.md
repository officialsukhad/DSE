# S02 web proposal: accounts and sign-in

Status: proposed by Eshan Jain and agreed by Sukhad Sahay on 26 December 2026 in pull request 17. The staff access and parent contact sections, and the removal of guardian links, were agreed later that day in pull request 19. S02.0b added the schemas and the changes listed under "Changes made in S02.0b". `api-v1.md` says which requests are built.

This is the web side of the S02 contract: the order of sign-in, pages, requests, wording and states. Sukhad turns it into schemas in `src/contracts/` in S02.0b. Table and function design is Sukhad's.

The client's decisions of 26 December 2026 apply: there is no parent side, everyone who registers is a Student, and staff join only by invitation or grant. The student's account holds a parent's name and phone for support calls. See decisions 18 to 24 in [decisions.md](../operations/decisions.md).

Covers D01, P28a and P30a, and the web side of E14, E16, E18 and E19. The [S01 proposal](s01-web-proposal.md) still applies, including its error format, addresses and page states.

## Slices

| Slice | Owner | Waits for |
| --- | --- | --- |
| S02.0a This proposal | Eshan | Nothing |
| S02.0b Typed contracts | Sukhad | S02.0a |
| S02.1 Identity proof: passwords, sessions, simulated phone check, separation of learners | Sukhad | S02.0b |
| S02.2 Register, sign in, sign out, complete profile | Eshan | S02.0b to build, S02.1 to finish |
| S02.3 Recovery, contact changes, devices, limits, staff second step | Sukhad | S02.1 |
| S02.4 Recovery, account and device pages, staff second step pages | Eshan | S02.2, and S02.3 to finish |
| S02.5 Roles, staff invitations, audit | Sukhad | S02.3 |
| S02.6 Workspace menus, switching, refusals and the staff access page | Eshan | S02.4, and S02.5 to finish |
| S02.7 Whole-stage tests and hosted checks | Both | All of the above, and the hosting accounts |

## Sukhad's answers

| # | Question | Answer |
| --- | --- | --- |
| 1 | Are Better Auth's own endpoints public? | No. The browser uses only the `/api/v1` requests below, so none can skip our error format, limits or profile rule. |
| 2 | How does the web app know which sign-in step is next? | `viewer` gains `nextStep`, including a step for accepting terms. |
| 3 | Are the four new error codes right? | Yes. A wrong password on the confirm page gets its own wording, because that page has no email field. |
| 4 | What are the password limits? | 15 to 128 characters, no rules about symbols, and pasting allowed. Common and leaked passwords are refused, with a message that says so. |
| 5 | What are the code limits? | Six digits, valid for 10 minutes, five wrong tries, and 60 seconds between sends. The server sends the times, so the pages never hold them. |
| 6 | How do browser tests read a simulated code? | From a test-only outbox outside the built app. No request ever returns a code. |
| 7 | How do server-rendered pages get the viewer? | They call one function in `src/server/`, which applies the same rules as the requests. |

## Changes made in S02.0b

| # | Gap | Change |
| --- | --- | --- |
| 1 | No request told the page which terms are current. | `GET /auth/availability` returns `currentTerms`. Registering with old terms returns `CONFLICT`. |
| 2 | A signed-in person who changes their phone was not told that it needs a code. | It no longer needs one. See "Without SMS". |
| 3 | The viewer could show a saved name before it was typed. | `displayName` is null while a step is left. |
| 4 | Name order is not typed at sign-in, so the page had nothing to send. | `nameOrder` can be left out of `PUT /account/details`, which keeps the saved choice. Since "Simpler sign-in", the page always sends it. |
| 5 | A student who is also staff needs the second step to change their parent contact. | Both parent contact requests list `SECOND_STEP_REQUIRED`. |
| 6 | The page did not know what follows setting up a second step. | The reply with the backup codes has `viewer` too. |

## Changes made for S02.3

These are agreed when Eshan approves the pull request that adds them. The first two were asked for in Eshan's review of pull request 20.

| # | Gap | Change |
| --- | --- | --- |
| 1 | `POST /account/email` did not say which language its code should be in. | The request carries `language`. |
| 2 | At step 3 the page cannot read the email, so the authenticator app could not show which account a code is for. | The setup reply has `accountLabel`, a partly hidden email. |
| 3 | Nothing said whether a student can turn on a second step. | Only staff can. Anyone else gets `ACTION_FORBIDDEN`. A student who lost their phone would need support to get back in, and support does not exist until S04. |

## Changes made for S02.5

These are agreed when Eshan approves the pull request that adds them. No schema changes.

| # | Gap | Change |
| --- | --- | --- |
| 1 | Nothing said what happens when a Super admin enters their own email in the invitation form. | `ACTION_FORBIDDEN`, because they cannot change their own access. |
| 2 | Nothing said what happens when the email already has an open invitation. | The new invitation replaces the old one, with a new 7 days and a new email. |
| 3 | Nothing said what the form does for someone who is already staff. | It adds the chosen workspaces and never removes any. |
| 4 | If the reply to a staff change was lost, sending it again would return `CONFLICT`. | If the person already has exactly the workspaces sent, the reply is a success, whatever the version. Nothing is recorded or emailed again. |
| 5 | Someone could change their account's email to an address with an open invitation. | The invitation ends, as it does when they register. |
| 6 | The order of the staff list was not given. | Newest first, with open invitations and staff together. |
| 7 | The language of the invitation email was not given. | Both languages in one email, because we do not know the person's language yet. |
| 8 | "Nothing is left" of an ended invitation did not mention records. | It gives no access, but its email stays as a record until the client sets how long to keep it (decision 15). No page shows it. |
| 9 | Someone given staff access while signed in had no second step in that session, so they could not change their password or email. | Giving staff access to someone who has none signs them out everywhere. Adding a workspace for someone who is already staff does not. |

## Without SMS

Status: proposed by Eshan Jain on 26 December 2026, after [decision 7](../operations/decisions.md): email only. Agreed in pull request 31. All three steps of the order of work are built, in S02.8, S02.8b and S02.8c, and the rest of this document now says the same.

| # | Now | Change |
| --- | --- | --- |
| 1 | Step 6, `verifyPhone`, asks for a phone code. | The step goes. After `confirmDetails`, `nextStep` is null. |
| 2 | `POST /account/phone-code` and `/account/phone-code/confirm` | Both requests go. |
| 3 | `GET /auth/availability` returns `phoneCodes`. | The field goes. |
| 4 | The `saved` reply has `phoneCodeRequired`. | The field goes. A new phone is saved at once, with the name. |
| 5 | `profileComplete` needs a verified phone. | It needs the names, a phone and a verified email. |
| 6 | After registering, only the phone code is left. | The right email code signs the person in with nothing left to do. |
| 7 | A changed phone replaces the old one once its code is right. | It replaces the old one when it is saved. It needs a recent password, and for staff the second step. The person is told by email, and `account.phoneChanged` is recorded in the same transaction. |
| 8 | SMS limits and `SMS_DAILY_LIMIT` | They go. A daily total for email replaces them. See below. |

**Unchanged:** comparing typed details with the saved ones, the limit on wrong details, shared phones, the check that a number can exist, recovery, the staff second step, and the parent contact.

**The daily email total.** Brevo's free plan sends 300 emails a day and holds the rest until later, when our codes have expired (record 0013). Proposed:

- The server counts every email it sent in the last 24 hours, in Postgres, with the most allowed in a setting, below 300 on the free plan. It is not a count for each calendar day, because Brevo does not say when its own day starts.
- The last part of the total is kept for everything except new registrations, so they cannot use it all up. Recovery, staff invitations, sign-in codes and security notices can use it.
- When registration's part is used up, `registration` in `GET /auth/availability` is false, so the page says so before anyone fills in the form.
- When the whole total is used up, recovery gives the same reply whether or not the email has an account. A change that only sends a notice, such as a new phone, is still saved, and the email that was not sent is logged.
- The replies never show whether an email has an account, as now.

**Order of work.** The pages and the server cannot change in one step, because each has its own owner:

1. **Sukhad, server:** stop asking for the step. `verifyPhone` is never returned, `phoneCodeRequired` is always false, a new phone is saved at once, and people already waiting at that step move on. The schemas stay, so today's pages keep working. The browser tests against the real server expect the phone code page, so this pull request may also change `e2e/account-real`, `identity-real`, `staff-real`, `workspaces-real` and `e2e/support/real-server.ts`, only to drop that page. Eshan reviews those changes.
2. **Eshan, pages:** remove the phone code step, its wording and its tests, in both languages.
3. **Sukhad, clean-up:** remove the two requests, the two fields, the step name, the SMS messages, limits and setting.

Connecting Brevo is separate and can happen at any time.

## Simpler sign-in

Status: proposed by Eshan Jain on 26 December 2026, after the client's answer in [decision 6](../operations/decisions.md). Agreed in pull request 53. Steps 1 and 2 of the order of work are built, in pull request 58 and S02.10, and the rest of this document now says the same.

A returning person gives their email and password, and staff also a code from their authenticator app. Then they are in.

| # | Now | Change |
| --- | --- | --- |
| 1 | `confirmDetails` is asked at every sign-in. | It is asked only when the account has no name or no phone saved: staff at their first sign-in, and imported people. Once both are saved, it never comes back. |
| 2 | `profileComplete` can be true while `nextStep` is `confirmDetails`. | It cannot. At that step it is always false, so the page always asks for the name order. |
| 3 | Someone already waiting at that step must type their details. | If their details are saved, their next request finds no step left. |
| 4 | Each sign-in compares the typed details with the saved ones. | The comparison stays for changes on the account page, and for an imported person who has only a name or only a phone saved. |

**Unchanged:**

- Every request and schema. Only when the server returns `confirmDetails` changes.
- The order of the other steps. Changed terms are still asked for at the next sign-in.
- Registration, which asks for name and phone once, both required.
- **Changing a name or phone** needs the password typed in the last 10 minutes, and for staff the second step too. The owner is told by email, and the change is recorded. Signing in counts as typing the password.
- An account with no name or phone opens nothing else, by page or by direct request.
- The limit on wrong details.

**Order of work:**

1. **Sukhad, server:** the rule in row 1, in `src/server/identity/session.ts`, with its integration tests. Today's pages keep working. The browser tests against the real server expect the details page, so this pull request may also change `e2e/account-real`, `identity-real`, `staff-real`, `workspaces-real` and `e2e/support/real-server.ts`, only for that. Eshan reviews those changes.
2. **Eshan, pages:** the wording on the sign-in and details pages in both languages, the simulated server and its tests, and the rest of this document.
3. **Sukhad, clean-up:** `details_confirmed_at` is then unused. A later migration can remove it, once the version that reads it no longer runs.

**Tests for step 1:** a returning student and a returning member of staff are asked for nothing more. Someone with no name, no phone or neither is asked once, then not at the next sign-in. Direct requests are refused until then. A change of name or phone without a recent password is refused. A session that was waiting at the step moves on.

## Defaults

These apply until the client decides otherwise. That a returning person does not type their name and phone is already decided (decision 6).

| Subject | Default |
| --- | --- |
| Sign-in name | Email and password. A phone cannot be the sign-in name, because families may share one. |
| Returning people | Give their email and password, and staff also a code from their app |
| Staff second step | An authenticator app, with one-time backup codes |
| Terms, privacy and learners under 18 | Wording is marked as a draft. Learners under 18 register themselves, with no parent account. Registration stays closed in production until the client approves the text. |

## Order of sign-in

Each step opens only after the one before it. The server enforces the order.

| Step | `nextStep` | Page | Passes when |
| --- | --- | --- | --- |
| 1. Email and password | no session yet | `/sign-in` | Both match |
| 2. Email code | `verifyEmail` | `/sign-in` | Only if the email was never verified |
| 3. Second step | `secondStep`, or `setUpSecondStep` the first time | `/sign-in` | Staff only: an authenticator or backup code matches |
| 4. Terms | `acceptTerms` | `/complete-profile` | Only if the current terms were never accepted |
| 5. Name and phone | `confirmDetails` | `/complete-profile` | Only if the account has no name or no phone |
| Done | `null` | `next`, or the first page below | |

- **A session with a step left** can read `viewer`, finish that step and sign out. Everything else is refused, including direct requests.
- **Staff without a second step** set one up at step 3, before anything else opens. A code sent to their email is needed first, so a stolen password is not enough. The owner gets an email when it is done.
- **Changed terms** are asked for at the next sign-in, never during a session.
- **Session renewal** never repeats a step, so it cannot interrupt an exam.
- **`next`** accepts only a path on this site that starts with a language. Anything else is ignored.
- **Without `next`**, the person goes to their workspace's first page. If that page is not built yet, they go to the home page.
- **`profileComplete`** is true only when the names and a phone are saved and the email is verified.

### Name and phone

- **They are never credentials.** They are asked for only after the password is accepted, and a mismatch never signs anyone out.
- **Asked once.** Registration asks for them. Sign-in asks only while one is missing, such as for staff at their first sign-in. The fields start empty, and the page does not show what is saved.
- **What is saved already** is compared with what is typed. Spaces at the ends and Unicode form are ignored.
- **Different details** change nothing at first. The reply names the fields that differ, and the page asks the person to correct them or confirm the change.
- **A changed phone** replaces the old one as soon as the change is confirmed, and the person is told by email. No code checks the number.
- **One name only.** A checkbox, "I have only one name", removes the last name field. The name goes in `firstName`, and `lastName` is null.
- **Name order.** The person chooses how their name is shown, such as "Tai Man Chan" or "Chan Tai Man". Neither side guesses it.
- **Shared phones** are allowed. The page never says that a phone belongs to another account, and accounts are never merged by phone.
- **Phone format.** A country list, starting at Hong Kong, and a number. The request carries one international number, such as `+85200000000`.

### Registration

1. The person gives email, password, names, phone and consent. All are kept on their account, and the account is a Student. The page never asks for a role. Marketing consent is separate, optional and off.
2. The page asks for the code sent by email. This looks the same whether or not the email already has an account.
3. If it already has one, that owner gets an email saying so, with no code. The page never reveals it.
4. The right code starts a session. No step is left, because the terms and details were just given.
5. "Send a new code" sends the challenge, never the password again.

A code confirms only the registration that sent it. Otherwise someone could register another person's email and wait for its owner to confirm the wrong password.

### Proof of the marketing choice

Proposed by Sukhad Sahay on 26 December 2026, for check L2 of the Hong Kong checklist. We already keep the answer and the time. This adds the text that was shown, and its language.

- **Each text has a name:** `registration-1` for the checkbox at registration, and `account-1` for the switch in the account. It covers the label and the sentence about use beside it, in both languages.
- **The full texts are kept** in `src/contracts/marketing-wording.ts`, with the name each page sends now in `currentMarketingWording`. An entry is never edited or removed, because saved choices point to it. Changing a text on the page adds an entry with the next number. A unit test fails if the page and the newest entry differ.
- **The page sends the name and language it showed**, as `marketingShown`. The server refuses a name it does not have, as `VALIDATION_FAILED`. It accepts an older one, because a page can stay open while a new version of the site goes live.
- **Turning it off** is recorded in the same way.
- **The same answer again adds no record**, as now. The first one stays the proof.
- **A new text gives no new permission.** If it adds a use, that use covers only people who agree after it.
- **Invited staff** are not asked when they join. They have no record, and get no news unless they turn it on in their account.
- **Order of work:** the server accepts and saves `marketingShown`, which is built. Next the pages send it, and then it becomes required. A choice saved without it has no text, and nobody fills that in later.

### Invited and imported people

This is the only way in for new staff. They have an account but no password, and have accepted no terms.

1. Their invitation email links to `/recover`. The link holds no code or other secret.
2. They set a first password as in Recovery below. The emailed code also verifies their email.
3. They sign in and pass every step that applies, including the terms, and their name and phone if one is missing. Nothing imported counts as already accepted or verified.

### Recovery

1. The person enters an email. The reply is the same whether or not it has an account.
2. They enter the emailed code and a new password on the same page. Codes are used instead of links, so no secret sits in an address.
3. Every session of that account ends, and the person signs in again. Staff still need their second step.

Someone who has lost both their email and their devices needs a person to check who they are. Until support exists, the page says to contact the school and promises nothing automatic.

### Never revealing who has an account

This covers registration, a new registration code, sign-in, recovery, confirming any of their codes, and changing email.

- A known and an unknown email get the same reply, in the same time. Messages are sent after the reply, so sending does not change the time.
- A challenge for an unknown email behaves like a real one: the same expiry, the same wait, and the same five wrong tries.
- If someone changes their email to one that already has an account, the reply is the same. That account's owner gets an email saying so, with no code, and nothing changes.

## Pages

| Page | Address after the locale | Who | Slice |
| --- | --- | --- | --- |
| Sign in | `/sign-in` | Signed out, or at steps 2 and 3 | S02.2, second step in S02.4 |
| Register | `/register` | Signed out | S02.2 |
| Complete profile | `/complete-profile` | At steps 4 and 5 | S02.2 |
| Recover | `/recover` | Signed out | S02.4 |
| **New:** Account | `/account` | Signed in | S02.4 |
| **New:** Security and devices | `/account/security` | Signed in | S02.4 |
| Staff | `/admin/staff` | Super admin | S02.6 |

- The two new pages are needed because Settings is only in the Student and Tutor menus, and everyone needs a device list. They open from the person's own menu in the header, so the menus do not change.
- They join `linkedPages` in `src/contracts/routes.ts` as `account` and `accountSecurity`, for `signedIn`.
- A signed-in person who opens `/sign-in`, `/register` or `/recover` goes to their first page.
- None of these pages is indexed or stored in a shared cache.

## Viewer

`viewerSchema` keeps its fields and gains:

| Field | Values | Meaning |
| --- | --- | --- |
| `nextStep` | `verifyEmail`, `setUpSecondStep`, `secondStep`, `acceptTerms`, `confirmDetails` or null | The step still to do |

While `nextStep` is not null, `displayName` is null, and `workspaces` and `permissions` are empty. The viewer carries no email or phone. Those come only from `GET /account`.

## Requests

Every address starts with `/api/v1`. All replies are private and never stored. Every write is refused if it comes from another site. "Limited" means limited by account, phone and network.

| Request | Who | Sends | Success | Errors besides the usual |
| --- | --- | --- | --- | --- |
| `GET /viewer` | Anyone | None | `viewer`, or null when signed out | None |
| `GET /auth/availability` | Anyone | None | Whether registration and recovery are switched on, and the current terms | None |
| `POST /auth/register` | Signed out | Email, password, names, name order, phone, consent versions, marketing choice and which text was shown, language | 202 and a code challenge | `VALIDATION_FAILED`, `RATE_LIMITED`, `FEATURE_UNAVAILABLE`, `CONFLICT` for old terms |
| `POST /auth/register/confirm` | Signed out | Challenge, code | `viewer` | `CODE_INVALID`, `RATE_LIMITED` |
| `POST /auth/register/resend` | Signed out | Challenge | 202 and a new code challenge | `RATE_LIMITED` |
| `POST /auth/sign-in` | Signed out | Email, password | `viewer` | `SIGN_IN_FAILED`, `RATE_LIMITED` |
| `POST /auth/email-code` | At step 2, or before setting up a second step | Language | 202 and a code challenge | `RATE_LIMITED`, `PROVIDER_UNAVAILABLE` |
| `POST /auth/email-code/confirm` | At step 2 | Challenge, code | `viewer` | `CODE_INVALID`, `RATE_LIMITED` |
| `POST /auth/second-step` | At step 3, or confirming a sensitive change | Authenticator or backup code | `viewer` | `CODE_INVALID`, `RATE_LIMITED` |
| `POST /auth/sign-out` | Anyone | None | 204, even if the session had already ended | None |
| `POST /account/terms` | At step 4 | Terms and privacy versions | `viewer` | `CONFLICT` if a version is no longer current |
| `PUT /account/details` | Step 5, or signed in | Names, phone, whether changes are confirmed, and name order if it changes | `outcome`: `saved` with `viewer`, or `needsConfirmation` with the fields that differ | `VALIDATION_FAILED`, `RATE_LIMITED`, `PASSWORD_REQUIRED`, `SECOND_STEP_REQUIRED` |
| `POST /auth/recovery` | Signed out | Email, language | 202 and a code challenge | `RATE_LIMITED`, `FEATURE_UNAVAILABLE` |
| `POST /auth/recovery/confirm` | Signed out | Challenge, code, new password | 204, and every session ends | `CODE_INVALID`, `VALIDATION_FAILED`, `RATE_LIMITED` |
| `GET /account` | Signed in | None | Own names, email, phone, consents, second step status, and `parentContact` or null | None |
| `PUT /account/parent-contact` | Student, password confirmed | Parent's name and phone | The saved contact | `VALIDATION_FAILED`, `PASSWORD_REQUIRED`, `SECOND_STEP_REQUIRED`, `ACTION_FORBIDDEN` without the Student workspace |
| `DELETE /account/parent-contact` | Student, password confirmed | None | 204, even if repeated | `PASSWORD_REQUIRED`, `SECOND_STEP_REQUIRED`, `ACTION_FORBIDDEN` without the Student workspace |
| `PUT /account/marketing-consent` | Signed in | On or off, and which text was shown | 204 | None |
| `POST /account/confirm-password` | Signed in | Password | 204, valid for 10 minutes in this session | `SIGN_IN_FAILED`, `RATE_LIMITED` |
| `PUT /account/password` | Signed in, password confirmed | New password | 204, and every other session ends | `PASSWORD_REQUIRED`, `SECOND_STEP_REQUIRED`, `VALIDATION_FAILED` |
| `POST /account/email` and `/account/email/confirm` | Signed in, password confirmed | New email and language, then challenge and code | 202, then 204. The old address is told. | `PASSWORD_REQUIRED`, `SECOND_STEP_REQUIRED`, `CODE_INVALID`, `RATE_LIMITED` |
| `POST /account/second-step` and `/account/second-step/confirm` | Staff, at step 3 or signed in with password confirmed | Email challenge and code, then an authenticator code | Setup key and account label, then `viewer` and backup codes shown once. The owner is told by email. | `ACTION_FORBIDDEN` without a staff workspace, `PASSWORD_REQUIRED`, `SECOND_STEP_REQUIRED` when replacing one, `CODE_INVALID`, `RATE_LIMITED` |
| `GET /account/devices` | Signed in | Usual list query | List of devices | None |
| `DELETE /account/devices/{id}` | Signed in | None | 204, even if repeated | `NOT_FOUND` for another person's device |
| `POST /account/devices/sign-out-others` | Signed in | None | 204 | None |
| `GET /admin/staff` | `role.grant` | Usual list query | List of staff and open invitations, newest first | None |
| `POST /admin/staff/invitations` | `role.grant`, confirmed | Email, staff workspaces, reason, whether access for an existing account is confirmed | `outcome`: `invited`, `needsConfirmation` with the person's name, or `granted` | `ACTION_FORBIDDEN` for one's own email, `VALIDATION_FAILED`, `RATE_LIMITED`, `PASSWORD_REQUIRED`, `SECOND_STEP_REQUIRED`, `PROVIDER_UNAVAILABLE` |
| `DELETE /admin/staff/invitations/{id}` | `role.grant` | None | 204, even if repeated | `NOT_FOUND`, `CONFLICT` if already used |
| `PUT /admin/staff/{id}/workspaces` | `role.grant`, confirmed | Full list of staff workspaces, which may be empty, the version last read, and a reason | The updated person | `NOT_FOUND`, `CONFLICT`, `ACTION_FORBIDDEN` for oneself or the last Super admin, `PASSWORD_REQUIRED`, `SECOND_STEP_REQUIRED` |

- **Code challenge:** an opaque identifier, a partly hidden destination, seconds until it expires and seconds until another can be sent. For registration and recovery the destination is what the person typed, so it reveals nothing.
- **Requests that send a message or create an account** need an `Idempotency-Key`, so trying again after a lost connection never sends a second message. To compare a repeated registration, the server must not store the password or a plain hash of it.
- **Sensitive changes** are a new name, phone, email, password, second step, parent contact or staff access. Sign-in itself counts as confirming the password for 10 minutes. Staff also confirm their second step in that time, or get `SECOND_STEP_REQUIRED`.
- **`PUT /account/details` is limited** because it says which fields differ. Without a limit, someone with a stolen password could guess the saved phone.
- **A device** shows its browser and system, when it was last used and whether it is this one. It shows no address or location. Signing one out needs no password, because a lost device is urgent.

### New error codes

| Code | HTTP | Meaning | English | Traditional Chinese |
| --- | --- | --- | --- | --- |
| `SIGN_IN_FAILED` | 401 | Wrong email or password, or an account that is closed | That email or password isn't right | 電郵或密碼不正確 |
| `CODE_INVALID` | 422 | Wrong, expired, used or replaced code. The page never says which. | That code is wrong or has expired | 驗證碼不正確或已過期 |
| `SECOND_STEP_REQUIRED` | 403 | The staff second step is not done, or is needed again for a sensitive change | Confirm it's you with your authenticator app | 請使用驗證應用程式確認身分 |
| `PASSWORD_REQUIRED` | 403 | A sensitive change needs the password again | Enter your password to continue | 請輸入密碼以繼續 |

Two more messages:

| Where | English | Traditional Chinese |
| --- | --- | --- |
| `SIGN_IN_FAILED` from `POST /account/confirm-password` | That password isn't right | 密碼不正確 |
| New field code `TOO_COMMON`, for a common or leaked password | This password is too common or has appeared in a data leak. Choose another. | 此密碼過於常見或曾經外洩，請使用其他密碼 |

Steps 2, 4 and 5 use the existing `PROFILE_INCOMPLETE`. `SIGN_IN_FAILED` is separate from `UNAUTHENTICATED`, whose wording says that a session has ended. `ALREADY_USED` is not used for an email or phone anywhere in S02.

## What each page shows

| Situation | What the person sees |
| --- | --- |
| Wrong email or password | One message above the form. The email stays and the password is cleared. |
| Too many tries | The wait, counted down. The button works again afterwards. |
| Wrong or expired code | The message at the code field, with "Send a new code" |
| Code just sent | The partly hidden destination, and when another can be sent |
| Code page reloaded | Signing in again returns to the same step. An unfinished registration or recovery starts again. |
| Reply lost while saving | "We couldn't confirm that this was saved", and Try again with the same key |
| Mail provider not responding | `PROVIDER_UNAVAILABLE`, with what was typed kept |
| Registration or recovery switched off | The unavailable state before the form, not after filling it in |
| Offline | A notice, with typed text kept |
| Language changed halfway | The same step. Typed text is kept, except passwords and codes. |

Passwords and codes are never saved in the browser's storage, an address or a log. The code field accepts a pasted code and the phone's own suggestion. The password field has a button that shows it.

### When a session ends while typing

The page stays, keeps the text and opens sign-in on top, with every step that applies.

- If the same person signs in, the page continues and the save is tried again with the same key.
- If a different person signs in, the page reloads and the typed text is discarded, so it never reaches another account.
- Signing out deliberately also discards it.

## Workspaces and refusals

- The menu and the switch between workspaces list only `viewer.workspaces`. With one workspace there is no switch.
- Switching opens another address and grants nothing.
- With no workspace, the person sees that no access has been given yet, with their account page and sign-out.
- A workspace the person lacks shows the 403 page, with a link to one they have.
- A role removed while a page is open is refused on the next request, and the menu is then read again.

## Parent contact

A student can save one parent's name and phone, so that staff can recognise a parent who contacts support. It is only a detail on the student's account. It gives the parent no account, sign-in, link or message.

- **Where:** a section on `/account`, for people with the Student workspace. The student dashboard shows it too, once S05 builds that page.
- **Fields:** one name field, and a phone in the same format as the student's own. The page says what the contact is for and who sees it.
- **Rules agreed with Eshan:** it is optional, it is not asked for at registration or sign-in, and its phone is not checked by a code. It may be the same as the student's own phone.
- **Changing it** needs the password, and the student is told by email. Otherwise someone using an unlocked device could name themselves as the parent.
- **The server keeps when it last changed**, so that staff notice a contact changed just before a call.
- **Staff view:** built with support tickets in S04, not in S02. Support sees it only within an assigned case, and each view is recorded in the audit log. A matching name and number is weak proof, so the safeguards below apply.

Safeguards against someone pretending to be a parent:

- **Staff call back the saved number.** They never rely on the number that called, or on a new one the caller gives.
- **A new or changed contact cannot be used for 7 days.** Until then the student must contact support from their own account. The email about the change says how to report it.
- **A parent's call changes nothing on the account.** Only the signed-in student can change the email, phone, password or parent contact, or ask for a refund.
- **Refunds go back to the original payment method only**, never to an account a caller names.
- **The student is told by email** each time staff discuss their account with the parent contact.
- **Staff never ask for a password or a code**, and the page says so.

## Staff access

Nobody becomes staff by registering. A Super admin gives access from the Super admin dashboard, on the Staff page, `/admin/staff`.

- **Invite:** the Super admin enters an email and picks one or more staff workspaces. The person joins as described in "Invited and imported people". An invitation is used when they set their first password. An unused one ends after 7 days and can be withdrawn. Inviting the same email again replaces it. The email is in both languages.
- **Give access:** the same form works for someone who already has an account with a verified email. Nothing is given at first. The page shows their name and asks the Super admin to confirm. They are then told by email and signed out everywhere, and use the access from their next sign-in, when the second step also starts. For someone who is already staff, it adds the chosen workspaces and never removes any.
- **An unverified email never gets access.** If someone has only started registering with it, that registration and its password are discarded, and the person is invited as new. Otherwise anyone could register a future colleague's email and wait for the access.
- **After an invitation ends or is withdrawn**, it gives no access. Recovery treats the email as unknown, and never gives the staff workspaces. The person can still register as a Student.
- **If the person registers while an invitation is open**, they become a Student and the invitation ends. It also ends if an existing account changes its email to that address. The Super admin can then give access as above.
- **Change or remove:** covers staff workspaces only, so it never touches a Student workspace. It takes effect on the person's next request, in every session.
- An invited person gets only the staff workspaces chosen, not the Student workspace. Someone who was already a student keeps their Student workspace.
- Every change needs `role.grant`, the password and second step, and a reason. Withdrawing an invitation is the exception: it needs only `role.grant`, so that a mistake can be undone quickly. All of them are recorded in the audit log.
- Super admins cannot change their own access, and the last one cannot be removed. Two who remove each other at the same moment must not leave none.
- The first Super admin is created by a server command that Sukhad runs. No page can do it.

The rest of staff administration, such as capacity, pay and bulk changes, stays in S13.

## Browser tests Eshan writes

Each runs in English and Traditional Chinese, by keyboard and at 320 px where it has a page.

| Slice | Tests |
| --- | --- |
| S02.2 | Register, sign in and sign out in a second browser. Single name, Chinese name and shared phone. An incomplete profile refused by address and by direct request. A known and an unknown email look the same, including after five wrong codes. A new registration code. An outside `next` is ignored. |
| S02.4 | An invited person sets a first password and accepts terms. Staff cannot set up a second step without the emailed code. Recovery ends other sessions. A lost device is signed out from another browser. Wrong, expired and reused codes. A sensitive change asks for the password. A student saves, changes and removes a parent contact, and another student cannot read it. |
| S02.6 | Each role sees its own menu. A wrong workspace is refused. Two workspaces switch. A removed role and an ended session while typing. Registering never gives a staff workspace. A Super admin invites, changes and removes a member of staff, and nobody else can, by page or by direct request. Access for an existing account waits for confirmation. An unfinished registration never receives it. Recovery after a withdrawn invitation gives nothing. |

A page slice merges only after these pass against the real server, not only against test data.

## Not covered

Table design, provider choice, notification preferences, the rest of staff administration, and the approved text of terms and privacy.
