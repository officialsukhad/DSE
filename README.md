# DSE
under-dev DSE app

## Set up

You need Git and Node 24.24.0. Install pnpm once with `npm install --global pnpm@12.31.0`.

```sh
pnpm install --frozen-lockfile
```

Copy `.env.example` to `.env.local` and fill in the local values it describes. Leave `DATABASE_URL` blank if you do not need data. Then start the app at http://localhost:3000:

```sh
pnpm run dev
```

### Local database

You need Postgres 17. Either install Docker Desktop and run `docker compose up --wait`, or install Postgres for Windows and use its administrator password below.

Copy `.env.database.example` to `.env.database.local` and fill in both files with the local values they describe. Then create the database and its tables:

```sh
pnpm run db:bootstrap
pnpm run db:migrate
```

Run `db:migrate` again whenever `staging` brings a new migration. http://localhost:3000/api/v1/health says `ok` when the app can reach the database.

## Check a change

```sh
pnpm run lint
pnpm run typecheck
pnpm run test:unit
pnpm run build
pnpm exec playwright install chromium
pnpm run test:e2e
```

With the local database running, also run `pnpm run test:integration`.

The browser install is needed once, and again when Playwright is updated. CI runs these checks on Linux and Windows, and the database tests on Linux, for every pull request into `staging`.

`CLAUDE.md` has the project rules. `docs/` has the brief, decisions and handoffs.
