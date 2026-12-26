# API catalogue, version 1

Every address starts with `/api/v1`. Add a row here, and its schema in `src/contracts/`, before building a request.

## Rules for every request

- **Errors** use `errorResponseSchema` and the codes in `src/contracts/errors.ts`. The web app reads them with `readErrorResponse`.
- **Lists** take `cursor` and `limit` (20 by default, 100 at most) and return `items` and `nextCursor`. An empty list is a success.
- **Repeatable writes** need an `Idempotency-Key` header holding a UUID. The same key and body return the first result. The same key with a different body returns `CONFLICT`.
- **Identity** comes from the session only. A role or person named in a header or body is never trusted.
- **Bodies** have a size limit. Going over it returns `PAYLOAD_TOO_LARGE`.

## Requests

| Request | Actor | Input | Success | Errors | Repeatable | Side effects | Tests | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `GET /health` | Anyone | None | 200, `healthResponseSchema` | `PROVIDER_UNAVAILABLE` | Read only | None | `tests/integration/health.test.ts` | Built in S01.4 |
