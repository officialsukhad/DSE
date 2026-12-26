# DSE
under-dev DSE app

## Set up

You need Git and Node 24.24.0. Install pnpm once with `npm install --global pnpm@12.31.0`.

```sh
pnpm install --frozen-lockfile
```

Copy `.env.example` to `.env.local` and fill in the local values it describes. Then start the app at http://localhost:3000:

```sh
pnpm run dev
```

## Check a change

```sh
pnpm run lint
pnpm run typecheck
pnpm run test:unit
pnpm run build
pnpm exec playwright install chromium
pnpm run test:e2e
```

The browser install is needed once, and again when Playwright is updated. CI runs these checks on Linux and Windows for every pull request into `staging`.

`CLAUDE.md` has the project rules. `docs/` has the brief, decisions and handoffs.
