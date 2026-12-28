# API catalogue, version 1

Every address starts with `/api/v1`. Add a row here, and its schema in `src/contracts/`, before building a request.

## Rules for every request

- **Errors** use `errorResponseSchema` and the codes in `src/contracts/errors.ts`. The web app reads them with `readErrorResponse`.
- **Lists** take `cursor` and `limit` (20 by default, 100 at most) and return `items` and `nextCursor`. An empty list is a success.
- **Repeatable writes** need an `Idempotency-Key` header holding a UUID. The same key and body return the first result. The same key with a different body returns `CONFLICT`.
- **Identity** comes from the session only. A role or person named in a header or body is never trusted.
- **Bodies** have a size limit. Going over it returns `PAYLOAD_TOO_LARGE`.

- **Usual errors** are not repeated in the table: `UNAUTHENTICATED`, `FORBIDDEN`, `VALIDATION_FAILED` for a body or query, `PAYLOAD_TOO_LARGE`, `INTERNAL` and `TIMEOUT`. A request with an `Idempotency-Key` can also return `CONFLICT`.
- **A session with a sign-in step left** gets `PROFILE_INCOMPLETE`, or `SECOND_STEP_REQUIRED` at the staff second step, from every request that is not part of that step. It can always read `GET /viewer` and sign out.
- **A step that is already done**, perhaps in another tab, returns `CONFLICT`. Read `GET /viewer` again. Accepting the same terms or giving the same details twice is not an error.
- **Writes from another site**, or without an `Origin` header, return `ACTION_FORBIDDEN`. Browsers add that header by themselves. Tests must send it.

"Key" under Repeatable means that the `Idempotency-Key` header is required.

## Requests

| Request | Actor | Input | Success | Errors | Repeatable | Side effects | Tests | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `GET /health` | Anyone | None | 200, `healthResponseSchema` | `PROVIDER_UNAVAILABLE` | Read only | None | `tests/integration/health.test.ts` | Built in S01.4 |
| `GET /viewer` | Anyone | None | 200, `currentViewerResponseSchema` | None | Read only | None | `tests/integration/sign-in.test.ts` | Built in S02.1 |
| `GET /auth/availability` | Anyone | None | 200, `availabilityResponseSchema` | None | Read only | None | `tests/integration/registration.test.ts` | Built in S02.1 |
| `POST /auth/register` | Signed out | `registerRequestSchema` | 202, `codeChallengeSchema` | `RATE_LIMITED`, `FEATURE_UNAVAILABLE`, `CONFLICT` for old terms | Key | Starts an account that nothing can use yet. Emails a code, or tells the owner of an existing account. | `tests/integration/registration.test.ts` | Built in S02.1 |
| `POST /auth/register/confirm` | Signed out | `confirmCodeRequestSchema` | 200, `viewerResponseSchema` | `CODE_INVALID`, `RATE_LIMITED` | No, a code works once | Verifies the email and starts a session | `tests/integration/registration.test.ts` | Built in S02.1 |
| `POST /auth/register/resend` | Signed out | `resendCodeRequestSchema` | 202, `codeChallengeSchema` | `RATE_LIMITED`, `NOT_FOUND` if the registration is over | Key | Emails a new code. The old one stops working. | `tests/integration/registration.test.ts` | Built in S02.1 |
| `POST /auth/sign-in` | Signed out | `signInRequestSchema` | 200, `viewerResponseSchema` | `SIGN_IN_FAILED`, `RATE_LIMITED` | No | Starts a session | `tests/integration/sign-in.test.ts` | Built in S02.1 |
| `POST /auth/email-code` | At step 2, or before setting up a second step | `sendCodeRequestSchema` | 202, `codeChallengeSchema` | `RATE_LIMITED`, `PROVIDER_UNAVAILABLE` | Key | Emails a code | `tests/integration/sign-in.test.ts` | At step 2: built in S02.1. For a second step: built in S02.3 |
| `POST /auth/email-code/confirm` | At step 2 | `confirmCodeRequestSchema` | 200, `viewerResponseSchema` | `CODE_INVALID`, `RATE_LIMITED` | No, a code works once | Verifies the email | `tests/integration/sign-in.test.ts` | Built in S02.1 |
| `POST /auth/second-step` | At step 3, or before a sensitive change | `secondStepRequestSchema` | 200, `viewerResponseSchema` | `CODE_INVALID`, `RATE_LIMITED` | No, a code works once | Counts as confirmed for 10 minutes | `tests/integration/second-step.test.ts` | Built in S02.3 |
| `POST /auth/sign-out` | Anyone | None | 204 | None | Yes | Ends this session | `tests/integration/sign-in.test.ts` | Built in S02.1 |
| `POST /account/terms` | At step 4 | `acceptTermsRequestSchema` | 200, `viewerResponseSchema` | `CONFLICT` for old terms | Yes | Records what was accepted, and when | `tests/integration/sign-in.test.ts` | Built in S02.1 |
| `PUT /account/details` | At step 5, or signed in | `detailsRequestSchema` | 200, `detailsResponseSchema` | `RATE_LIMITED`, `PASSWORD_REQUIRED`, `SECOND_STEP_REQUIRED` | Yes | May change names and the phone, at once. The owner is told by email. | `tests/integration/sign-in.test.ts` | At sign-in: built in S02.1. Later changes: built in S02.3 |
| `POST /auth/recovery` | Signed out | `recoveryRequestSchema` | 202, `codeChallengeSchema` | `RATE_LIMITED`, `FEATURE_UNAVAILABLE` | Key | Emails a code if the account exists | `tests/integration/recovery.test.ts` | Built in S02.3 |
| `POST /auth/recovery/confirm` | Signed out | `confirmRecoveryRequestSchema` | 204 | `CODE_INVALID`, `RATE_LIMITED` | No, a code works once | Sets the password and ends every session | `tests/integration/recovery.test.ts` | Built in S02.3 |
| `GET /account` | Signed in | None | 200, `accountResponseSchema` | None | Read only | None | `tests/integration/account.test.ts` | Built in S02.3 |
| `PUT /account/parent-contact` | Student | `parentContactRequestSchema` | 200, `parentContactSchema` | `PASSWORD_REQUIRED`, `SECOND_STEP_REQUIRED`, `ACTION_FORBIDDEN` | Yes | Saves the contact and when it changed. The student is told by email. | `tests/integration/account.test.ts` | Built in S02.3 |
| `DELETE /account/parent-contact` | Student | None | 204 | `PASSWORD_REQUIRED`, `SECOND_STEP_REQUIRED`, `ACTION_FORBIDDEN` | Yes | Removes the contact. The student is told by email. | `tests/integration/account.test.ts` | Built in S02.3 |
| `PUT /account/marketing-consent` | Signed in | `marketingConsentRequestSchema` | 204 | None | Yes | Records the choice, when, and which text was shown | `tests/integration/account.test.ts` | Built in S02.3 |
| `POST /account/confirm-password` | Signed in | `confirmPasswordRequestSchema` | 204 | `SIGN_IN_FAILED`, `RATE_LIMITED` | Yes | Counts as confirmed for 10 minutes | `tests/integration/account.test.ts` | Built in S02.3 |
| `PUT /account/password` | Signed in | `changePasswordRequestSchema` | 204 | `PASSWORD_REQUIRED`, `SECOND_STEP_REQUIRED` | Yes | Ends every other session. The owner is told by email. | `tests/integration/account.test.ts` | Built in S02.3 |
| `POST /account/email` | Signed in | `changeEmailRequestSchema` | 202, `codeChallengeSchema` | `PASSWORD_REQUIRED`, `SECOND_STEP_REQUIRED`, `RATE_LIMITED` | Key | Emails a code to the new address, or tells the owner of an existing account | `tests/integration/account.test.ts` | Built in S02.3 |
| `POST /account/email/confirm` | Signed in | `confirmCodeRequestSchema` | 204 | `PASSWORD_REQUIRED`, `SECOND_STEP_REQUIRED`, `CODE_INVALID`, `RATE_LIMITED` | No, a code works once | Changes the email. The old address is told. | `tests/integration/account.test.ts` | Built in S02.3 |
| `POST /account/second-step` | Staff, at step 3 for the first time or signed in | `confirmCodeRequestSchema`, with the emailed code | 200, `secondStepSetupResponseSchema` | `ACTION_FORBIDDEN` without a staff workspace, `PASSWORD_REQUIRED`, `SECOND_STEP_REQUIRED`, `CODE_INVALID`, `RATE_LIMITED` | No, a code works once | Makes a key that is not used until confirmed | `tests/integration/second-step.test.ts` | Built in S02.3 |
| `POST /account/second-step/confirm` | As above | `confirmSecondStepSetupRequestSchema` | 200, `confirmSecondStepSetupResponseSchema` | `ACTION_FORBIDDEN` without a staff workspace, `PASSWORD_REQUIRED`, `SECOND_STEP_REQUIRED`, `CODE_INVALID`, `RATE_LIMITED` | No, a code works once | Turns the second step on. The owner is told by email. | `tests/integration/second-step.test.ts` | Built in S02.3 |
| `GET /account/devices` | Signed in | `pageQuerySchema` | 200, `devicesResponseSchema` | None | Read only | None | `tests/integration/account.test.ts` | Built in S02.3 |
| `DELETE /account/devices/{id}` | Signed in | None | 204 | `NOT_FOUND` | Yes | Ends that session | `tests/integration/account.test.ts` | Built in S02.3 |
| `POST /account/devices/sign-out-others` | Signed in | None | 204 | None | Yes | Ends every other session | `tests/integration/account.test.ts` | Built in S02.3 |
| `GET /admin/staff` | `role.grant` | `pageQuerySchema` | 200, `staffResponseSchema` | None | Read only | None | `tests/integration/staff.test.ts` | Built in S02.5 |
| `POST /admin/staff/invitations` | `role.grant` | `inviteStaffRequestSchema` | 200, `inviteStaffResponseSchema` | `ACTION_FORBIDDEN` for one's own email, `PASSWORD_REQUIRED`, `SECOND_STEP_REQUIRED`, `RATE_LIMITED`, `PROVIDER_UNAVAILABLE` | Key | Invites or gives access, and emails the person. Audited. | `tests/integration/staff.test.ts` | Built in S02.5 |
| `DELETE /admin/staff/invitations/{id}` | `role.grant` | None | 204 | `NOT_FOUND`, `CONFLICT` if already used | Yes | Withdraws the invitation. Audited. | `tests/integration/staff.test.ts` | Built in S02.5 |
| `PUT /admin/staff/{id}/workspaces` | `role.grant` | `setStaffWorkspacesRequestSchema` | 200, `staffMemberSchema` | `NOT_FOUND`, `CONFLICT`, `ACTION_FORBIDDEN`, `PASSWORD_REQUIRED`, `SECOND_STEP_REQUIRED` | Yes, if the person already has exactly these workspaces | Changes staff access from the person's next request. Audited. | `tests/integration/staff.test.ts` | Built in S02.5 |

The sign-in and account requests are explained in the [S02 web contract](s02-web-proposal.md). Its order of sign-in, limits and rules about never revealing an account apply to every row above.

## Requests for courses and site content

The S03 requests are listed in the [S03 contract](s03-publishing.md), with who may send them, their schemas and their errors. All of them are built, so they are not repeated in the table above. An action that is sent again with the same `Idempotency-Key` returns the record as it is now.

| Requests | Tests |
| --- | --- |
| `/managed-courses` and `/admin/subjects` | `tests/integration/courses.test.ts` |
| `/site-content`, `/pages`, `/articles`, `/faqs`, `/tutors` and `/reviews` | `tests/integration/site-content.test.ts` |
| `/courses`, `/subjects`, `/catalogue/options`, `/batches`, `/search`, `/saved-courses`, `/wishlist` and `/waitlist` | `tests/integration/catalogue.test.ts` |
| The cache, the limit on searches, and what pages read on the server | `tests/integration/cache.test.ts` |

## Requests for buying a course

The S04 requests are listed in the [S04 contract](s04-commerce.md), in the same way. None is built yet.

## Requests for moving, launching and giving

The requests of S14 to S17 are listed in the [S14 to S17 contract](s14-s17-launch.md).

## Better Auth's own endpoints

Better Auth can serve its own addresses, which would skip our error format, limits and sign-in steps. They stay closed:

- **No route serves them.** Nothing passes a request to Better Auth's handler. Our own handlers in `src/app/api/v1/` call its functions on the server. Its own registration is switched off, because it creates an account before the email is proven.
- **We add the attempt limits.** They are in `src/server/limits/limits.ts`. Better Auth's [own limits](https://better-auth.com/docs/concepts/rate-limit) do not cover calls made on the server.
- **One function decides who is signed in.** Every handler and server-rendered page uses the same one in `src/server/`, which applies the sign-in steps.
- **Tests prove it.** `tests/built/sign-in.test.ts` checks that its usual addresses, such as `/api/auth/sign-in/email`, answer 404.
