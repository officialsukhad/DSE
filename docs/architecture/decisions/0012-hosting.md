# 0012 Hosting

Status: Proposed, 28 December 2026. Decided by Sukhad Sahay. Replaces the hosting parts of 0001 and 0010, and everything that was tried before.

## Decision

The site will be hosted on AWS Amplify. **Nothing is set up yet, and nobody starts until Sukhad says so.** Until then the code belongs to no hosting company: it is a plain Next.js app that runs with `pnpm run build` and `pnpm run start`.

`docs/brief/` stays as the client wrote it. Where a brief names another company for hosting, the database or email, this record and [0013](0013-neon-and-brevo.md) count instead.

## What the code asks of any hosting

- Node 24, and the settings in `.env.example`. A server with a wrong or missing setting answers every request with an error.
- `VISITOR_ADDRESS_HEADER` names the header in which the hosting itself writes the visitor's address. The limits on guesses count by it, so staging and production refuse to start without it. It may hold a port after the address. Never name one that a visitor can send, and after the first release look in the log for `limits.noVisitorAddress`, which says that the header holds no address.
- Private files go to any storage with the interface of Amazon S3, through the five `FILES_` settings. The bucket must be private.
- Passwords are hashed by `@node-rs/argon2`, a native package.
- Traces go to any OpenTelemetry service.

## To check before choosing the details

None of this was looked up or tried yet.

- Which version of Next.js and Node it runs, and whether `src/proxy.ts` and work after a reply (`after`) run there.
- Whether the native password package runs, and how long one check takes.
- How large a request may be, and whether the visitor's address arrives in a header that nobody can fake.
- Whether several servers at once open more connections than the database allows, and whether traces are sent before a server is stopped. Up to 5 seconds of them wait in memory today, and are lost when it stops. How to send them in time depends on how the hosting stops a server, so it is built with the hosting.
- Prices, the region nearest to Hong Kong and to the database, how staging is kept private, and how to go back to an earlier version.
