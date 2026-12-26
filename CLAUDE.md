# DSE Celestial

DSE Celestial is a paid, bilingual HKDSE platform. Preserve English and zh-HK.
This repository is `officialsukhad/DSE`. The briefs call it `DSC`.

## Before editing

- Read the active issue, the relevant brief sections, current decisions and the prior handoff.
- Verify the branch, owner, contract and working tree.
- Use only the issue's paths. Coordinate schema, lockfile and shared contract writes.
- Branch from `staging` and open pull requests into `staging`. Where a brief says `main`, use `staging`.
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

There are none yet. S01.1 adds the verified install, development, migration and test commands here.

## Known hazards

- `docs/reference/DSE-Celestial.html` is a demo. Do not edit it, copy its code or serve it in production.
- Its reviews, people, programmes and figures are fictional.
- It is large and holds embedded images. Search it instead of reading it whole.
- GitHub targets `main` by default when a pull request is opened. Change the base to `staging`.

## Where things are

- Brief: `docs/brief/DSC-02-Claude-Code-Prompt.md`. Read only the sections the issue needs.
- Team process: `docs/brief/DSC-01-Production-Workflow.md`
- Requirements and demo inventory: `docs/product/`
- Architecture decisions: `docs/architecture/decisions/`
- Owners and write paths: `docs/ownership.md`
- Open decisions, risks and dependencies: `docs/operations/`
- Handoffs: `docs/handoffs/`
