# 0011 Branch model

Status: Accepted, 26 December 2026, by Eshan Jain

## Context

Both briefs assume `main` is the trunk, but the briefs and demo were committed to `staging`.

## Decision

`staging` is the trunk. Issue branches start from it and merge back by reviewed squash merge. `main` changes only through an approved release pull request from `staging`.

## Consequences

- Where a brief names `main` as the base, read `staging`.
- GitHub still targets `main` by default, so check the base of every pull request.
- Merge releases into `main` with a merge commit, so the two branches keep a shared history.
- The branch name does not isolate environments. Separate projects and credentials do.
- Branch protection is unavailable on the current GitHub plan, so review is by agreement until it is upgraded.
