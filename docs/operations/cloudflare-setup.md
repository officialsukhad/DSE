# Putting the site on Cloudflare

These steps start after pull requests 21 and 23 are merged into `staging`. They were checked against Cloudflare's documentation on 26 December 2026. Nobody has tried them on the real account yet.

Each step has one owner. Do a step only if it is yours, so nothing is set up twice.

**Never paste a password, key, token or database address into chat, an issue, a pull request or a file.** Type them only into Cloudflare's own page. The address of the site is not a secret.

## Part 1: a private preview, on the free plan

This shows the pages in both languages. Nobody can register or sign in on it yet.

1. **Eshan: invite Sukhad** to the Cloudflare account, under Manage Account, then Members. Give the role Workers Platform Admin. The repository is on Sukhad's personal GitHub account, and Cloudflare [only lists repositories of your own GitHub account and your organisations](https://developers.cloudflare.com/changelog/post/2026-11-10-user-scoped-github-repositories/). So connecting Eshan's GitHub is not enough.
2. **Eshan: lock every Worker before anything goes online.** In Workers & Pages, find [Protect all Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) and select Enable Access. Choose All traffic and the policy Cloudflare account, then Apply Access. If Cloudflare asks, finish the Zero Trust setup first. Only members of the account can then open the site.
3. **Eshan: find the account's address.** Workers & Pages shows it as "Your subdomain", such as `example.workers.dev`. Send it to Eshan's Claude.
4. **Eshan's Claude: open a small pull request** that changes `wrangler.jsonc`: `APP_ENV` is `preview`, `APP_ORIGIN` is `https://dse-staging.<your subdomain>.workers.dev`, and `workers_dev` is `true`. Do not merge it before step 6.
5. **Sukhad: connect the repository.** Sign in to Cloudflare with the invitation. In Workers & Pages, select Create application, then GitHub. Install Cloudflare's GitHub app on `realsukhad`, for the `DSE` repository only. Pick `DSE` and use these settings:

   | Setting | Value |
   | --- | --- |
   | Name | `dse-staging`, exactly |
   | Build command | `pnpm run build:cloudflare` |
   | Deploy command | `pnpm exec opennextjs-cloudflare deploy` |
   | Root directory | Leave as it is |

   The first build uses `main`, which has no app, so it is expected to fail.
6. **Sukhad: choose the branch.** In the Worker, open Settings, Build, Branch control. Set the branch to `staging` and turn off Enable Preview Builds.
7. **Eshan or Sukhad: merge the pull request from step 4.** That starts the first real build.

### Check that it worked

- In a private window, the address asks you to sign in to Cloudflare and shows nothing of the site.
- After signing in, `/en` and `/zh-HK` open, and `/en/nothing-here` shows our "not found" page.
- `/api/v1/health` answers `PROVIDER_UNAVAILABLE`. That is right while there is no database.
- The build in Cloudflare shows the newest commit of `staging`.

Then check requirements E07 (Brotli) and E23 (load balancing), and record the results in the requirement matrix.

## Part 2: sign-in

Do not start this until all four are ready:

| Needed | Owner | Why |
| --- | --- | --- |
| Workers Paid, from $5 a month | Eshan | One password check needs 100 to 150 ms. The free plan allows 10 ms. The site stays on the free plan until then. |
| A Brevo account with the site's own domain, set up as record 0013 says (decision 7) | Eshan, then Sukhad connects it | Registration is off online until codes can be sent. Brevo's address blocking must be off, because Workers have no fixed address. |
| A way to prepare a hosted database | Sukhad | `db:bootstrap` and `db:migrate` refuse any database that is not on your own computer. |
| A tested encrypted connection from a Worker, with or without Hyperdrive | Sukhad | Only local connections were tested. If Hyperdrive is used, turn its caching off. |

The Postgres on each PC cannot be used, because Cloudflare cannot reach it. Create a separate Neon project for staging, with Postgres 17 in Singapore and made-up data only (decision 25). Make the four roles with SQL, never in the console, because roles made there can ignore row policies.

Then **Sukhad** adds these in the Worker, under Settings, Variables and Secrets, each with the type Secret:

| Name | What it is |
| --- | --- |
| `DATABASE_URL` | The hosted database as the `dse_request` role |
| `AUTH_DATABASE_URL` | The same database as the `dse_auth` role |
| `PAYMENTS_DATABASE_URL` | The same database as the `dse_payments` role. Leave it out until something is sold. |
| `JOBS_DATABASE_URL` | The same database as the `dse_jobs` role, which sends the emails about orders. |
| `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY` | From Upstash QStash. All three or none. Without them the server sends at once, and tries a failed email again only at the next order. |
| `RECEIPT_ISSUER` | The seller's name, address and business registration number, from the client, for the website, receipts and emails. Set it before the first course is published. Production sells nothing without it. |
| `AUTH_SECRET` | At least 32 random characters, used nowhere else |
| `SECOND_STEP_SECRET` | Another 32 or more random characters. Keep a safe copy: without it, every member of staff must set up their authenticator app again. |

Never use the administrator or `dse_migrator` login there. Last, a pull request changes `APP_ENV` to `staging`.

It works when `/api/v1/health` answers `ok`, and a made-up person can register, sign in and sign out.

## Not part of this

The live site gets its own Worker, database and secrets later, with no automatic deployment. See record 0012.
