# 0007 Caching

Status: Accepted, 26 December 2026, by Sukhad Sahay. Proposed by Eshan Jain.

## Context

Shared caching speeds public pages but could leak private records.

## Decision

Use Upstash Redis for approved public data and rate limits only. Learner, parent, payment, exam, media and entitlement responses are private and never stored in a shared cache. Invalidate through the outbox after commit, using a publication version in the key.

## Consequences

- Prices, seats and permissions are rechecked in the database at use.
- If Redis fails, public pages read the database and high-risk actions use a stricter fallback limit.
