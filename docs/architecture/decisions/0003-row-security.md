# 0003 Database access and row security

Status: Accepted, 26 December 2026, by Sukhad Sahay. Proposed by Eshan Jain.

## Context

A Better Auth session is not a Supabase token, so `auth.uid()` cannot be assumed to identify the user.

## Decision

Only the server reaches application data. Each request resolves its session, loads roles, opens a transaction on a restricted role and sets the actor inside that transaction. Row policies cover reads and writes. End-user requests, auth internals, jobs and migrations use separate roles. The request role owns no tables and has no `BYPASSRLS`.

## Consequences

- Missing actor context fails closed.
- Tests run as the restricted role, alternating learners on a reused connection.
- Sensitive schemas stay out of the public Data API.
