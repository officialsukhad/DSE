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
- The free plan allows 10 ms of processing per request. One password check took about 150 ms on the test machine, so sign-in needs the paid plan.
- Pages built in advance are served from the site's files. The first page that refreshes itself needs a different cache in `open-next.config.ts`.
- Cloudflare's own request logs are off, because they hold full addresses. Our log lines are kept.
- Never deploy from a PC. The build copies `.env.local` into the Worker.

## Sources

- [OpenNext for Cloudflare](https://opennext.js.org/cloudflare)
- [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Access for Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/), [logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/) and [rollbacks](https://developers.cloudflare.com/workers/configuration/versions-and-deployments/rollbacks/)
- [Hyperdrive query caching](https://developers.cloudflare.com/hyperdrive/concepts/query-caching/)
