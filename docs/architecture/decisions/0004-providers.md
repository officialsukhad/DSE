# 0004 Provider boundaries

Status: Accepted, 26 December 2026, by Sukhad Sahay. Proposed by Eshan Jain.

## Context

No provider account has been verified, and several approvals may be slow.

## Decision

Put each provider behind an interface with a fake for local use. A feature whose provider is not configured is disabled with a truthful message. Zoom handles live classes, and Bunny Stream handles recordings and approved replays.

## Consequences

- A release guard rejects fakes for enabled features in production.
- Test results must say whether a vendor was mocked or really called.
- Cloudflare sends the email, and there is no SMS (decision 7 and record 0013). Payment and AI vendors remain open.
