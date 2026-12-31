# DSE
under-dev DSE app

## Set up

You need Git and Node 24.24.0. Newer versions such as Node 26 are not supported.

Work from `staging`. A plain clone gives you `main`, which holds approved releases only:

```sh
git clone --branch staging https://github.com/officialsukhad/DSE.git
cd DSE
```

**If you already have another Node version on Windows**, you can keep it. Download [Node 24.24.0 as a zip](https://nodejs.org/dist/v24.24.0/node-v24.24.0-win-x64.zip) and unpack it into a folder of its own. Then run this in each PowerShell window you use for this project, with your own folder:

```powershell
$env:PATH = "C:\path\to\node-v24.24.0-win-x64;$env:PATH"
node --version
```

It must print `v24.24.0`. Other windows keep your usual version.

Install pnpm once with `npm install --global pnpm@12.31.0`. If PowerShell says a script cannot be loaded, type `npm.cmd` and `pnpm.cmd` instead of `npm` and `pnpm`. Then install the project's packages:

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

To register or sign in locally, open the newest file in `.simulated-messages` to see the code that would have been sent.

**If you set this up before S05**, add `LOCAL_FILES_DIR=.local-files` to `.env.local`, then run `pnpm run db:bootstrap` and `pnpm run db:migrate` again. Without it, nobody can send files or videos.

**If you set this up before S02.1**, add `AUTH_DATABASE_URL`, `AUTH_SECRET` and `SIMULATED_MESSAGES_DIR` to `.env.local`, with the local values in `.env.example`. Then run `pnpm install --frozen-lockfile`, `pnpm run db:bootstrap` and `pnpm run db:migrate` again. Your data stays.

**If you set this up before S02.3**, add `SECOND_STEP_SECRET` to `.env.local`, with the local value in `.env.example`. Then run `pnpm install --frozen-lockfile` and `pnpm run db:migrate`.

**If you set this up before S02.5**, run `pnpm run db:migrate`. To make the first Super admin, register an account in the site, then run this with its email:

```sh
pnpm run staff:first-admin someone@example.com
```

**The first Super admin of an online site** is made from your own computer, before registration opens. This asks for the online database's address as `dse_migrator`, shows the target, and waits for a yes. The address is not saved. It then says how that person sets their password.

```sh
pnpm run staff:first-admin someone@example.com --hosted
```

[This page](docs/operations/online-database.md) has the steps for a new online database, and for staff who lost their authenticator app.

**If you set this up before S04**, add `PAYMENTS_DATABASE_URL` and `JOBS_DATABASE_URL` to `.env.local`, with the local values in `.env.example`. Then run `pnpm run db:bootstrap` and `pnpm run db:migrate`. Your data stays.

**To pay on your own computer**, no money moves and no payment page exists. Copy the address that the payment button opens, which starts with `https://payments.example.invalid/`, and say what the made-up payment service should answer:

```sh
pnpm run payment:simulate "<address>" paid
```

For a refund that Finance approved, copy its identifier from the address of its page, and give the amount in cents:

```sh
pnpm run payment:simulate refund <refund id> 56700 succeeded
```

**If you set this up before S14**, run `pnpm run db:migrate`. The new settings in `.env.example` (`LAUNCH_GATE`, `GIFTS`, `GROUP_PLACES`, `SCHOOL_LICENCES`, `SITE_FIGURES` and the two for the former shop) can stay blank. [This page](docs/operations/settings-and-keys.md) says what each one does.

**If registration closes on your own computer**, the site has counted 210 emails in 24 hours. Set `EMAIL_DAILY_LIMIT` in `.env.local` to a higher number. Nothing is really sent there.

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

With the local database running, also run `pnpm run test:integration`, and `pnpm run test:built` after a build. The test of the backup needs `pg_dump` and `pg_restore` 17 or newer in your path, which come with Postgres.

The browser install is needed once, and again when Playwright is updated.

The site is not hosted anywhere yet. [Record 0012](docs/architecture/decisions/0012-hosting.md) says what is planned.

CI runs these checks on Linux and Windows, and the database tests on Linux, for every pull request into `staging`. After a merge it skips them if exactly the same files already passed in the pull request. The dependency and secret checks always run. They run on [GitHub's own computers](docs/operations/check-server.md).

`CLAUDE.md` has the project rules. `docs/` has the brief, decisions and handoffs.
