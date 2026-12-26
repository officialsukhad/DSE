# S03 versions of the terms, server handoff

| Item | Value |
| --- | --- |
| Issue and owner | [Issue 38](https://github.com/officialsukhad/DSE/issues/38), server half, Sukhad Sahay |
| Branch and base | `claude/project-thread-j23lzq`, from `staging` at `d6dd87f` |
| Contract | "Versions of the terms" in `docs/contracts/s03-publishing.md`, unchanged |

## What now exists

- **Publishing `terms` or `privacy`** makes that version the one to accept, at the same moment, also when it was scheduled. These two can be replaced and never withdrawn.
- **`version`** in `publicPageSchema`, for every page.
- **`REGISTRATION_OPEN`**, a new setting. Production registration needs it to be `true`, and both pages published. Nothing else needs it.
- **`staff:first-admin <email> --hosted`** makes the first Super admin of an online site, while registration is closed.

## Choices to review

| Choice | Why |
| --- | --- |
| The versions come from one small database function, `app.current_terms` | Sign-in uses another database login, which can read nothing else of the site content |
| They are read for a session only until its steps are done | A finished session is never asked again, so its requests need no extra query |
| Someone who accepts at the very moment of a publication either gets `CONFLICT` or is asked again straight away | Both record what they really accepted, and nobody gets in with the old version |
| `--hosted` asks for the database's address each time and hides it | The address holds a password. This way it is in no file and no command history. |
| `--hosted` also shows the target, waits for a yes, and refuses a server whose certificate it cannot check | It changes a real site |
| `staff:reset-second-step` still works only on this computer's database | The agreement did not ask for more. Hosting still needs a way. |
| The cache's format number went up | A copy from before has no version |

## Behaviour that changed

`GET /auth/availability` and `POST /auth/register` now need the database. Without it they answer `PROVIDER_UNAVAILABLE`, as the contract says.

## Proposed changes to shared files

Not made here, because both of us have to agree.

1. **`docs/contracts/s03-publishing.md`:** remove the bullet that says `terms` and `privacy` cannot be published until this is built.
2. **`CLAUDE.md`:** add to the `staff:first-admin` line that `--hosted` asks for an online database.

## Data, migration and environment impact

- One migration, `20261226210000_terms_versions.sql`: it replaces one function and adds one. No table changes. Run `pnpm run db:migrate` after pulling.
- `REGISTRATION_OPEN` is optional. Leave it blank locally.
- To undo it, revert the pull request and add a migration that puts the earlier `app.content_action_result` back. Do that before anyone publishes the two pages.

## Checks

Run on 26 December 2026 on Linux, with Node 24.24.0 and Postgres 16. CI uses 17.

| Check | Result |
| --- | --- |
| Lint, typecheck, build, `check:bundle`, `db:rehearse` | Passed |
| Unit tests | 1,488 passed |
| Database tests | 486 passed. The new ones are in `terms.test.ts` and `staff-commands.test.ts`. |
| Built site against a database | 10 passed |
| Browser tests, merged with Eshan's half (pull request 43 at `2aa504a`) in a copy that was thrown away | 174 passed, 26 of them with the real server and database |
| `build:cloudflare`, then `wrangler deploy --dry-run` | Passed. Nothing was sent to Cloudflare. |
| `--hosted` by hand, over an encrypted connection to a database on the same machine under a made-up name | Refused an untrusted certificate, worked with a trusted one, and never showed the password |

**Not run:** `--hosted` on Neon or on Windows, and registration in a real production environment. Its rule is tested on its own.

## Before launch

1. The client approves both texts and answers the three questions in issue 38.
2. Make the first Super admin with `--hosted`. That needs working email, because the person sets their password through `/recover`.
3. They publish both pages. Then set `REGISTRATION_OPEN` to `true`.
