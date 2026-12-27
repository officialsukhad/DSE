# DSE Celestial

DSE Celestial is a paid, bilingual HKDSE platform. Preserve English and zh-HK.
This repository is `realsukhad/DSE`. The briefs call it `DSC`.

## Before editing

- Read the active issue, the relevant brief sections, current decisions and the prior handoff.
- Verify the branch, owner, contract and working tree.
- Use only the issue's paths. Coordinate schema, lockfile and shared contract writes.
- Branch from `staging` and open pull requests into `staging`. Where a brief says `main`, use `staging`.
- Where a brief says Vercel, use Cloudflare. See `docs/architecture/decisions/0012-cloudflare.md`.
- `main` holds approved releases only.

## Rules

- Use trusted server identity, scoped access checks and durable database transactions.
- Never use client totals, role selectors, cache hits or UI visibility as authority.
- Keep credentials, personal records and live data out of chat, fixtures and logs.
- No direct work on `staging` or `main`, force pushes, production actions, real charges or automatic merges.
- Reproduce the issue, implement the smallest working change and test the built result.
- Cover denial, retry, concurrency, both languages and mobile where relevant.
- Report the exact checks, limitations and next action. Stop at the issue boundary.

## Commands

Use Node 24.24.0 and pnpm 12.31.0. Run these from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm run db:bootstrap
pnpm run db:migrate
pnpm run dev
pnpm run lint
pnpm run typecheck
pnpm run test:unit
pnpm run test:integration
pnpm run build
pnpm run test:built
pnpm run start
pnpm run test:e2e
```

- `dev` and `start` need `APP_ENV` and `APP_ORIGIN`. Copy `.env.example` to `.env.local` and fill it in. A server with bad settings answers every request with an error.
- `test:e2e` tests the last build, so run `build` first. It needs `pnpm exec playwright install chromium` once.
- `test:built` runs the last build against its own database.
- `check:bundle` searches the build for server settings. Run it after a build, with a made-up `APP_ORIGIN` set for both.
- `build:cloudflare` builds the app for hosting, and `preview:cloudflare` runs that build on Cloudflare's local runtime. Never deploy from your computer: the build copies `.env.local`.
- On Cloudflare, one request cannot use another's connections or timers, and native Node modules do not run. Wrap anything that holds a connection in `keptWhileSafe` from `src/server/cloudflare.ts`.
- `test:a11y` runs the accessibility part of `test:e2e`. It covers the shared controls in `e2e/gallery/`, not whole pages yet.
- The `db:` commands and `test:integration` need a local Postgres 17 and both settings files. `README.md` has the setup. They refuse a database on another computer.
- `db:rehearse` runs the new migrations, then undoes them.
- `test:integration` creates its own databases and removes them. Your local data is not touched.
- Without `DATABASE_URL` or `AUTH_DATABASE_URL` the app runs, and requests that need data fail with `PROVIDER_UNAVAILABLE`.
- Never edit a migration in `supabase/migrations/` after it merges. Add a new one with a newer timestamp.
- New tables go in the `app` schema. Each migration grants `dse_request` only what the web app needs, and turns on row security.
- Password hashes, sessions and codes are in the `identity` schema. Only `src/server/identity/` uses it, as `dse_auth`.
- Start a request that needs a signed-in person with `requireReady`, and read their data inside `asPerson`. A page uses `currentViewer`.
- Guard a staff request with `requirePermission`, never with a workspace name. Who holds what is in `src/server/identity/permissions.ts`.
- Record a sensitive change with `recordChange`, in the same transaction. Staff access changes only through the functions in the database.
- `staff:first-admin <email>` makes the first Super admin. Adding `--hosted` asks for an online database, so only a person runs that. `staff:reset-second-step <email> <reason>` helps staff who lost their app and backup codes.
- Before a sensitive change, also call `requireProof`. Tell the owner with `tellOwner`.
- Limit guesses with `limitGuesses` and messages with `limitUses`. Those limits are in `src/server/limits/limits.ts`.
- Send every email inside `countEmail` from `src/server/limits/emails.ts`, which keeps the whole site below the provider's daily limit.
- Never use `X-Forwarded-For`, or store or log a visitor's address. Limits use `networkOf`.
- Read a body with `readBody` and its schema. `apiRoute` refuses writes from other sites.
- Wrap a new public read in `cached` from `src/server/cache/cached.ts`. Never pass it anything about a person.
- A database change that visitors can see calls `app.publication_changed()` in the same transaction, so that no old copy is used.
- Locally, emails are written to `SIMULATED_MESSAGES_DIR`. Tests read codes with `tests/support/simulated-messages.ts`.
- Files go through `src/server/files/`. The bytes are in private storage, never in the database, and locally in `LOCAL_FILES_DIR`. Never call storage or a provider inside a database transaction.
- A function that saves a record with files calls `app.use_files`. A file that nothing uses is removed after 7 days.
- A new way to read a file is a line in `app.file_access`, never a check in a handler.
- Lessons, tests and tasks: find what a student may open with `app.open_tests()`, `app.open_tasks()` or `app.has_lesson`, never with your own check.
- A new table about a person needs a line in `app.erase_person` and `app.personal_copy`. A test fails until it has one.
- Money by course comes only from `app.money_parts`. Reports, exports and earnings all read it.
- `AI_ALLOWED`, `SUBSCRIPTIONS` and `REFERRALS` stay off until the client decides. Only stand-ins exist for them.
- A request that must work while the site is only to read is a line in `src/server/http/read-only.ts`.
- What a student sees of a question before submitting comes only from `app.paper_part`. Add a field there by name, and never remove fields from the full question.
- No timer ends a test. Call `endAttempts` before a request that shows attempts, in its own transaction.
- Wrap every `/api/v1` handler in `apiRoute`, and throw `ApiError` for the agreed error codes.
- Log only through `src/server/log.ts`. It writes listed fields only and never an error's message.
- Wrap a query, or a call to a provider, in `traced("area.step", ...)` from `src/server/tracing.ts`. The name is fixed text, never a person's data.
- Traces keep only the details listed in `src/server/tracing.ts`. Next.js puts addresses and error messages in them, and those are removed.
- `pnpm --silent run latency < server.log` shows how slow each API route is, from the server's log.
- Start every file in `src/server/` with `import "server-only";`.

## Known hazards

- `docs/reference/DSE-Celestial.html` is a demo. Do not edit it, copy its code or serve it in production.
- Its reviews, people, programmes and figures are fictional.
- It is large and holds embedded images. Search it instead of reading it whole.
- GitHub targets `main` by default when a pull request is opened. Change the base to `staging`.

## Where things are

- Brief: `docs/brief/DSC-02-Claude-Code-Prompt.md`. Read only the sections the issue needs.
- Team process: `docs/brief/DSC-01-Production-Workflow.md`
- Requirements and demo inventory: `docs/product/`
- Shared contracts: `src/contracts/`, explained in `docs/contracts/`
- Architecture decisions: `docs/architecture/decisions/`
- Owners and write paths: `docs/ownership.md`
- Open decisions, risks and dependencies: `docs/operations/`
- Handoffs: `docs/handoffs/`
