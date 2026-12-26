# S02 web proposal: accounts and sign-in

Status: proposed by Eshan Jain on 26 December 2026. Waiting for Sukhad Sahay's answers. Nothing here is built.

This is the web side of the S02 contract: the order of sign-in, pages, requests, wording and states. Sukhad turns it into schemas in `src/contracts/` in S02.0b. Table and function design is Sukhad's.

Covers D01 and P30a, and the web side of E14, E16, E18 and E19. The [S01 proposal](s01-web-proposal.md) still applies, including its error format, addresses and page states.

## Questions for Sukhad

| # | Question | Proposed answer |
| --- | --- | --- |
| 1 | Are Better Auth's own endpoints public? | No. The browser uses only the `/api/v1` requests below, so none can skip our error format, limits or profile rule. |
| 2 | How does the web app know which sign-in step is next? | `viewer` gains `nextStep`, described below. |
| 3 | Are the four new error codes right? | See "New error codes". |
| 4 | What are the password limits? | 12 to 128 characters, no rules about symbols, and pasting allowed. Confirm against current OWASP guidance in S02.1. |
| 5 | What are the code limits? | Six digits, valid for 10 minutes, five wrong tries, and 60 seconds between sends. The server sends the times, so the pages never hold them. |
| 6 | How do browser tests read a simulated code? | From a test-only outbox outside the built app. No request ever returns a code. |
| 7 | How do server-rendered pages get the viewer? | They call one function in `src/server/`, which applies the same rules as the requests. |

## Defaults until the client decides

| Subject | Default |
| --- | --- |
| Sign-in name | Email and password. A phone cannot be the sign-in name, because families may share one. |
| Returning people | Type first name, last name and phone at every sign-in |
| Staff second step | An authenticator app, with one-time backup codes |
| New accounts | Get the Student workspace only. Registration never asks for a role. Staff workspaces come from a grant, and Parent from a guardian link. |
| Terms, privacy and learners under 18 | Wording is marked as a draft. Registration stays closed in production until the client approves the text and the rules for minors. |

## Order of sign-in

Each step opens only after the one before it. The server enforces the order.

| Step | `nextStep` | Page | Passes when |
| --- | --- | --- | --- |
| 1. Email and password | no session yet | `/sign-in` | Both match |
| 2. Email code | `verifyEmail` | `/sign-in` | Only if the email was never verified |
| 3. Second step | `secondStep` | `/sign-in` | Staff only: an authenticator or backup code matches |
| 4. Name and phone | `confirmDetails` | `/complete-profile` | All required details are given |
| 5. Phone code | `verifyPhone` | `/complete-profile` | Only if the phone is new, changed or never verified |
| Done | `null` | `next`, or the first page below | |

- **A session with a step left** can read `viewer`, finish that step and sign out. Everything else is refused, including direct requests.
- **Staff without a second step** set one up at step 3, before anything else opens.
- **Session renewal** never repeats a step, so it cannot interrupt an exam.
- **`next`** accepts only a path on this site that starts with a language. Anything else is ignored.
- **Without `next`**, the person goes to their workspace's first page. If that page is not built yet, they go to the home page.
- **`profileComplete`** is true only when both names are settled and the phone is verified.

### Name and phone

- **They are never credentials.** They are asked for only after the password is accepted, and a mismatch never signs anyone out.
- **Fields are empty at each sign-in.** The page does not show the saved values.
- **Matching details** finish the step. Spaces at the ends and Unicode form are ignored when comparing.
- **Different details** change nothing at first. The reply names the fields that differ, and the page asks the person to correct them or confirm the change.
- **A changed phone** needs a code sent to the new number. The old number stays until that code is accepted, and the person is told by email.
- **One name only.** A checkbox, "I have only one name", removes the last name field. The name goes in `firstName`, and `lastName` is null.
- **Name order.** The person chooses how their name is shown, such as "Tai Man Chan" or "Chan Tai Man". Neither side guesses it.
- **Shared phones** are allowed. The page never says that a phone belongs to another account, and accounts are never merged by phone.
- **Phone format.** A country list, starting at Hong Kong, and a number. The request carries one international number, such as `+85200000000`.

### Registration

1. The person gives email, password, names, phone and consent. Marketing consent is separate, optional and off.
2. The page asks for the code sent by email. This looks the same whether or not the email already has an account.
3. If it already has one, that owner gets an email saying so, with no code. The page never reveals it.
4. The right code starts a session. Only the phone code is left, because the details were just given.

A code confirms only the registration that sent it. Otherwise someone could register another person's email and wait for its owner to confirm the wrong password.

### Recovery

1. The person enters an email. The reply is the same whether or not it has an account.
2. They enter the emailed code and a new password on the same page. Codes are used instead of links, so no secret sits in an address.
3. Every session of that account ends, and the person signs in again. Staff still need their second step.

Someone who has lost both their email and their devices needs a person to check who they are. Until support exists, the page says to contact the school and promises nothing automatic.

## Pages

| Page | Address after the locale | Who | Slice |
| --- | --- | --- | --- |
| Sign in | `/sign-in` | Signed out, or at steps 2 and 3 | S02.2, second step in S02.4 |
| Register | `/register` | Signed out | S02.2 |
| Complete profile | `/complete-profile` | At steps 4 and 5 | S02.2 |
| Recover | `/recover` | Signed out | S02.4 |
| **New:** Account | `/account` | Signed in | S02.4 |
| **New:** Security and devices | `/account/security` | Signed in | S02.4 |

- The two new pages are needed because Settings is only in the Student and Tutor menus, and everyone needs a device list. They open from the person's own menu in the header, so the 74 menu destinations do not change.
- They join `linkedPages` in `src/contracts/routes.ts` as `account` and `accountSecurity`, for `signedIn`.
- A signed-in person who opens `/sign-in`, `/register` or `/recover` goes to their first page.
- None of these pages is indexed or stored in a shared cache.

## Viewer

`viewerSchema` keeps its fields and gains:

| Field | Values | Meaning |
| --- | --- | --- |
| `nextStep` | `verifyEmail`, `secondStep`, `confirmDetails`, `verifyPhone` or null | The step still to do |

While `nextStep` is not null, `workspaces` and `permissions` are empty. The viewer carries no email or phone. Those come only from `GET /account`.

## Requests

Every address starts with `/api/v1`. All replies are private and never stored. Every write is refused if it comes from another site. "Limited" means limited by account, phone and network.

| Request | Who | Sends | Success | Errors besides the usual |
| --- | --- | --- | --- | --- |
| `GET /viewer` | Anyone | None | `viewer`, or null when signed out | None |
| `GET /auth/availability` | Anyone | None | Whether registration, recovery and phone codes are switched on | None |
| `POST /auth/register` | Signed out | Email, password, names, name order, phone, consent versions, marketing choice, language | 202 and a code challenge | `VALIDATION_FAILED`, `RATE_LIMITED`, `FEATURE_UNAVAILABLE` |
| `POST /auth/register/confirm` | Signed out | Challenge, code | `viewer` | `CODE_INVALID`, `RATE_LIMITED` |
| `POST /auth/sign-in` | Signed out | Email, password | `viewer` | `SIGN_IN_FAILED`, `RATE_LIMITED` |
| `POST /auth/email-code` | At step 2 | Language | 202 and a code challenge | `RATE_LIMITED`, `PROVIDER_UNAVAILABLE` |
| `POST /auth/email-code/confirm` | At step 2 | Challenge, code | `viewer` | `CODE_INVALID`, `RATE_LIMITED` |
| `POST /auth/second-step` | At step 3, or confirming a sensitive change | Authenticator or backup code | `viewer` | `CODE_INVALID`, `RATE_LIMITED` |
| `POST /auth/sign-out` | Anyone | None | 204, even if the session had already ended | None |
| `PUT /account/details` | Step 4, or signed in | Names, name order, phone, whether changes are confirmed | `viewer`, or the fields that differ | `VALIDATION_FAILED`, `PASSWORD_REQUIRED` |
| `POST /account/phone-code` | Step 5, or changing phone | Language | 202 and a code challenge | `RATE_LIMITED`, `PROVIDER_UNAVAILABLE` |
| `POST /account/phone-code/confirm` | Step 5, or changing phone | Challenge, code | `viewer` | `CODE_INVALID`, `RATE_LIMITED` |
| `POST /auth/recovery` | Signed out | Email, language | 202 and a code challenge | `RATE_LIMITED`, `FEATURE_UNAVAILABLE` |
| `POST /auth/recovery/confirm` | Signed out | Challenge, code, new password | 204, and every session ends | `CODE_INVALID`, `VALIDATION_FAILED`, `RATE_LIMITED` |
| `GET /account` | Signed in | None | Own names, email, phone, consents and second step status | None |
| `PUT /account/marketing-consent` | Signed in | On or off | 204 | None |
| `POST /account/confirm-password` | Signed in | Password | 204, valid for 10 minutes in this session | `SIGN_IN_FAILED`, `RATE_LIMITED` |
| `PUT /account/password` | Signed in, password confirmed | New password | 204, and every other session ends | `PASSWORD_REQUIRED`, `VALIDATION_FAILED` |
| `POST /account/email` and `/account/email/confirm` | Signed in, password confirmed | New email, then challenge and code | 202, then 204. The old address is told. | `PASSWORD_REQUIRED`, `CODE_INVALID`, `RATE_LIMITED` |
| `POST /account/second-step` and `/account/second-step/confirm` | Step 3 setup, or signed in with password confirmed | None, then an authenticator code | Setup key, then backup codes shown once | `PASSWORD_REQUIRED`, `CODE_INVALID` |
| `GET /account/devices` | Signed in | Usual list query | List of devices | None |
| `DELETE /account/devices/{id}` | Signed in | None | 204, even if repeated | `NOT_FOUND` for another person's device |
| `POST /account/devices/sign-out-others` | Signed in | None | 204 | None |

- **Code challenge:** an opaque identifier, a partly hidden destination, seconds until it expires and seconds until another can be sent. For registration and recovery the destination is what the person typed, so it reveals nothing.
- **Requests that send a message or create an account** need an `Idempotency-Key`, so trying again after a lost connection never sends a second message.
- **Step 5 is also a sensitive change.** Sign-in itself counts as confirming the password for 10 minutes. Staff also confirm their second step.
- **Same reply, same time.** Sign-in takes as long for an unknown email as for a wrong password.
- **Phone codes** are limited overall as well, so one attacker cannot run up the SMS bill.
- **A device** shows its browser and system, when it was last used and whether it is this one. It shows no address or location. Signing one out needs no password, because a lost device is urgent.

### New error codes

| Code | HTTP | Meaning | English | Traditional Chinese |
| --- | --- | --- | --- | --- |
| `SIGN_IN_FAILED` | 401 | Wrong email or password, or an account that is closed | That email or password isn't right | 電郵或密碼不正確 |
| `CODE_INVALID` | 422 | Wrong, expired, used or replaced code. The page never says which. | That code is wrong or has expired | 驗證碼不正確或已過期 |
| `SECOND_STEP_REQUIRED` | 403 | The staff second step is not done | Confirm it's you with your authenticator app | 請使用驗證應用程式確認身分 |
| `PASSWORD_REQUIRED` | 403 | A sensitive change needs the password again | Enter your password to continue | 請輸入密碼以繼續 |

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
| SMS or mail provider not responding | `PROVIDER_UNAVAILABLE`, with what was typed kept |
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

## Guardian links

S02 has the rules and tests, and S08 has the screens. For S02.0b I propose a link that holds the guardian, one learner, its scopes, an expiry and a removal time. Proposed scopes, from P27: `courses`, `attendance`, `progress`, `assignments`, `examDates` and `approvedFeedback`.

- A link comes only from an accepted invitation, never from a matching name, phone or address.
- The Parent workspace appears while at least one link is active, and goes when none is.
- Essays, chats and notes have no scope, so they cannot be shared by mistake.

## Browser tests Eshan writes

Each runs in English and Traditional Chinese, by keyboard and at 320 px where it has a page.

| Slice | Tests |
| --- | --- |
| S02.2 | Register, sign in and sign out in a second browser. Single name, Chinese name and shared phone. An incomplete profile refused by address and by direct request. A known and an unknown email look the same. An outside `next` is ignored. |
| S02.4 | Recovery ends other sessions. A lost device is signed out from another browser. Wrong, expired and reused codes. A sensitive change asks for the password. |
| S02.6 | Each role sees its own menu. A wrong workspace is refused. Two workspaces switch. A removed role and an ended session while typing. |

A page slice merges only after these pass against the real server, not only against test data.

## Not covered

Table design, provider choice, notification preferences, staff administration screens, and the approved text of terms and privacy.
