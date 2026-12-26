# 0012 Hosting on Cloudflare

Status: Proposed, 26 December 2026. Chosen by Eshan Jain. Supersedes the hosting parts of 0001 and 0010.

## Context

The briefs and the first decisions put the app on Vercel. Eshan decided on 26 December 2026 to move fully to Cloudflare. The client's agreement to leave the hosting named in their brief is not recorded yet.

## Decision

Run the Next.js app on Cloudflare Workers through the OpenNext adapter. Pages, the older Cloudflare product, is not used.

Use one Worker, `dse-staging`, for previews and staging. Production gets a second Worker with no automatic deployments from Git. Each has its own database, cache, queue, keys and callbacks. Production builds an explicitly approved commit on `main`.

`docs/brief/` stays as the client wrote it. Where a brief says Vercel, read it this way:

| The brief says | Read it as |
| --- | --- |
| Host on Vercel (DSC-02 B1 and "vercel - hosting", DSC-01 providers) | Host on Cloudflare Workers |
| Vercel team plan, contributors and Git identities (DSC-01 setup step 6) | A client-owned Cloudflare account with both developers as members, and the GitHub app limited to `DSE` |
| Protected staging and generated URLs | Cloudflare Access in front of every address except production |
| Nonproduction and release-only Vercel projects | The two Workers above |
| Vercel's request distribution (E23) | Cloudflare's. A Worker keeps nothing between requests. |
| Compute region near the database | Placement near the database, chosen with the database region |
| Preview promotion can rebuild | Record the tested commit and the final Worker version |
| Vercel instant rollback | A Worker version rollback. It does not undo database changes. |
| Vercel instrumentation | `src/server/tracing.ts`, sending to any OpenTelemetry service |

## Consequences

- `pnpm run dev`, `build` and `start` still run on Node, on both PCs. `build:cloudflare` and `preview:cloudflare` make and run the Cloudflare version. OpenNext does not promise full Windows support, so CI makes that build on Linux.
- The adapter calls support for `src/proxy.ts`, which adds the language to an address, experimental. Test it at every upgrade of Next.js or the adapter.
- One request cannot use another's database connection, so on Cloudflare each request opens its own, through `keptWhileSafe` in `src/server/cloudflare.ts`. Before staging has real traffic, put Hyperdrive or the database's own pooler in between. Hyperdrive caches reads for a minute by default. Turn that off, or one learner could be shown another's rows.
- Native Node modules do not run on Workers, so `@noble/hashes` replaces `@node-rs/argon2` for passwords. The settings and the stored format are the same, and hashes from the native package still work. It is written in JavaScript and is slower.
- The free plan cannot run sign-in. See "Free plan" below.
- Pages built in advance are served from the site's files. The first page that refreshes itself needs a different cache in `open-next.config.ts`.
- Cloudflare's own request logs are off, because they hold full addresses. Our log lines are kept.
- Never deploy from a PC. The build copies `.env.local` into the Worker.

## Free plan

Eshan chose the free plan for now, on 26 December 2026. It was checked against Cloudflare's documentation that day.

| Fact | Value |
| --- | --- |
| Processing time per request, [free](https://developers.cloudflare.com/workers/platform/limits/) | 10 ms. Beyond it, visitors see error 1102. |
| Processing time per request, [paid](https://developers.cloudflare.com/workers/platform/pricing/) | 30 seconds unless raised, from $5 a month for the account |
| One password check | 100 to 150 ms on the test machine. Cloudflare may be slower. |
| A page or a simple request | 2 to 4 ms on Node, once warm. Not measured on Cloudflare. |

So the free plan can probably show the pages, but nobody can register, sign in or set a password on it. The occasional flexibility that Cloudflare mentions does not cover more than ten times the limit.

**The password settings are not lowered to fit.** They are already OWASP's minimum.

| Option | For | Against |
| --- | --- | --- |
| Free for a private preview, and paid from the day sign-in goes online. **Chosen by Eshan, 26 December 2026.** | Costs nothing until it is needed | Sign-in cannot be tested online before then |
| Paid now | The hosted checks of S02 can start once Supabase and Resend are connected | $5 a month earlier |
| Move the password check into a [Durable Object](https://developers.cloudflare.com/durable-objects/platform/limits/), which is on the free plan and lists 30 seconds per request | Stays free | More code around the most sensitive step, and Cloudflare's pages do not say plainly that the free plan gets those 30 seconds. Every other request still has 10 ms, so sign-in could still fail. |

## Sources

- [OpenNext for Cloudflare](https://opennext.js.org/cloudflare)
- [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Access for Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/), [logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/) and [rollbacks](https://developers.cloudflare.com/workers/configuration/versions-and-deployments/rollbacks/)
- [Hyperdrive query caching](https://developers.cloudflare.com/hyperdrive/concepts/query-caching/)
