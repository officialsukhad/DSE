# Dependencies

### Packages

S01.1 installed and pinned the rows marked Installed. The others are proposed starting points, using versions published on npm on 26 December 2026, and the issue that first needs one installs it.

| Purpose | Package | Note |
| --- | --- | --- |
| Runtime | Node 24 LTS (24.24.0) | Installed, pinned in `.nvmrc`. Node 26 is also LTS. Node 24 has the longer track record with native modules such as Argon2. |
| Package manager | pnpm 12.31.0 | Installed. One lockfile, one owner per change |
| Framework | next 16.5.3, react 19.3.1, server-only 0.0.1 | Installed |
| Language | typescript 6.0.3 | Installed. Not 7.1.2: Next's lint configuration currently requires a version below 6.1 |
| Identity | better-auth 1.7.32, @noble/hashes 2.5.1 | Installed. Never go below better-auth 1.7.16, which fixed twelve security problems. @noble/hashes makes the Argon2id hashes, because native packages do not run on Cloudflare. The tests compare it with the native @node-rs/argon2 2.2.2. |
| Authenticator apps | otpauth 9.6.0 | Installed. Checks the codes. Better Auth's own plugin accepts one code twice, so we do not use it. |
| Phone numbers | libphonenumber-js 1.13.19 | Installed. Checks that an international number can exist. |
| Database | pg 8.23.1, kysely 0.29.10 | Installed. Kysely writes typed SQL. Migrations stay as plain SQL files. |
| Local database | Postgres 17.12 | Neon offers it too. `compose.yaml` and CI pin the same image. |
| Lint | eslint 10.17.0, eslint-config-next 16.5.3 | Installed. ESLint 9 reached end of life in August 2026. Three plugins do not declare ESLint 10 yet, so `pnpm-workspace.yaml` allows them by name. |
| Validation | zod 4.6.7 | Installed. Source of the contract types |
| Cache and jobs | @upstash/redis 1.41.1, @upstash/ratelimit 2.2.4, @upstash/qstash 2.13.0 |  |
| Translation | next-intl 4.17.5 | Installed. English and zh-HK, with missing-key checks |
| Accessible controls | react-aria-components 1.23.0 | Installed. Menus, tabs, dialogs and keyboard drag |
| Tests | vitest 5.1.2, @playwright/test 1.66.1 | Installed |
| Accessibility tests | @axe-core/playwright 4.14.1, vite 8.4.6 | Installed. Vite serves `e2e/gallery/` to the browser tests, and Vitest already used this version. |
| Hosting | @opennextjs/cloudflare 1.21.2, wrangler 4.177.0 | Installed. They build the app for Cloudflare Workers and run that build locally. |
| Tracing | @vercel/otel 2.3.0, @opentelemetry/api 1.9.1, @opentelemetry/sdk-trace-base 2.12.2 | Installed. The first works on any host and sends nothing to Vercel. Not api 1.10.0: the other OpenTelemetry packages do not accept it yet. |
| Added later | pdfjs-dist 6.5.438 in S05, @zoom/meetingsdk 6.10.5 in S11 | Not installed before they are needed |

All listed npm packages carry permissive licences except @axe-core/playwright (MPL-2.0), which is used only in tests. The Zoom package's npm entry says MIT, but Zoom's own SDK terms still need checking.

### Provider accounts

No provider account has been seen or verified. Request the slow ones early.

| Provider | Needed by | Request | Lead time risk |
| --- | --- | --- | --- |
| Cloudflare | S01 | Client-owned account, both developers as members, Access for staging | Low |
| Neon, for the database | S02 staging | Separate staging and production projects, in Singapore | Low. Its history covers the database only, so files need their own backup. |
| Upstash | S03, for public data | Separate Redis and queue per environment | Low. Attempt limits no longer need it. |
| Brevo, for email | S02 staging | A domain we own, authenticated in Brevo, transactional email activated, and test recipients | Medium. Activation may need their support. There is no SMS. |
| Payments | S04 | Merchant account, HKD methods, sandbox keys | High. Start now. |
| Bunny Stream | S05 | Test library with signed playback | Low |
| Zoom | S11 | App with Meeting SDK credentials | High. Confirm review and host licence rules in S05. |
| AI | S12 | Data-use approval and spending cap | Medium |
| Shopify | S14 | Redacted export first, then read access | Medium. Orders older than 60 days need the `read_all_orders` scope, and Partner apps need approval for it. |

### Order between stages

S00 to S05 must run in sequence, because each stage supplies the access rules for the next. After S05 the order loosens.

| Shared piece | Built in | Needed by |
| --- | --- | --- |
| Session, roles, audit log | S02 | Everything after it |
| Outbox, queue handler, in-app notifications | S04 | S05, S07, S08, S10, S11 |
| Entitlement check | S04 | S05, S06, S10, S11, S12 |
| File intake with quarantine and scanning | S05 | S07, S09, S10 |
| Question versions and batch importer | S06 | S10 |
| Moderation queue and reporting | S09 | S11 chat |
| Course revision identifiers | S03 | S14 import mapping |

S06 and S09 can overlap once S05 closes. S14 needs only S04 and S05, so bring its rehearsal forward if existing Shopify learners must join the pilot.

## Sources

- [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/) and [rollbacks](https://developers.cloudflare.com/workers/configuration/versions-and-deployments/rollbacks/)
- [GitHub protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)
- [Neon plans](https://neon.com/docs/introduction/plans) and [Brevo's free plan](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan)
- [Better Auth email and password](https://better-auth.com/docs/authentication/email-password)
- [Zoom Meeting SDK authorisation](https://developers.zoom.us/docs/meeting-sdk/auth/) and [Bunny Stream security](https://bunny.net/docs/stream/security)
- [Shopify access scopes](https://shopify.dev/docs/api/usage/access-scopes)
