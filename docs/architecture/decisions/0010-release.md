# 0010 Release and rollback

Status: Accepted, 26 December 2026, by Sukhad Sahay. Proposed by Eshan Jain.

## Context

A push must never publish a commercial release.

## Decision

Use one Vercel project for previews and staging, and a second, release-only project for production with no automatic deployments from Git. Each has its own database, cache, queue, keys and callbacks. Production builds an explicitly approved commit on `main`.

## Consequences

- Migrations expand first and contract later.
- A failed health check may restore one known-good build, once. It never reverses data, money or grades.
- Database backups do not include stored files, so files need their own backup.
