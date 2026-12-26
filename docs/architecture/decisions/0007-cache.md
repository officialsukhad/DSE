# 0007 Caching

Status: Accepted, 26 December 2026, by Sukhad Sahay. Proposed by Eshan Jain.

## Context

Shared caching speeds public pages but could leak private records.

## Decision

Use Upstash Redis for approved public data and rate limits only. Learner, parent, payment, exam, media and entitlement responses are private and never stored in a shared cache. Invalidate through the outbox after commit, using a publication version in the key.

## Consequences

- Prices, seats and permissions are rechecked in the database at use.
- If Redis fails, public pages read the database and high-risk actions use a stricter fallback limit.

## Amendment, 26 December 2026

Accepted by Sukhad Sahay with the S02.3 plan. **Attempt limits are counted in our own Postgres, not in Upstash.**

- **Why:** they need no new account, and count exactly even when many tries arrive at once. A limit must also refuse when it cannot count. Upstash's own library [allows the request by default](https://upstash.com/docs/redis/sdks/ratelimit-ts/features) when Redis is slow.
- **Instead of the stricter fallback above:** without the database, nobody can sign in anyway, so the request is refused.
- **To change it later:** `AttemptStore` in `src/server/limits/attempts.ts` is the only part that knows where the counts are.
- Upstash stays the choice for approved public data.
