# 0001 Application stack

Status: Accepted, 26 December 2026, by Sukhad Sahay. Proposed by Eshan Jain. Record [0012](0012-cloudflare.md) moves the hosting to Cloudflare.

## Context

The repository has no application code, and DSC-02 section B1 asks for one modular TypeScript app.

## Decision

Build one Next.js App Router application with React on Cloudflare Workers, at the repository root. Use pnpm with one lockfile, Node 24 LTS and TypeScript 6.0. Keep server code in `src/server/<domain>/`, web code in `src/app/` and `src/components/`, and shared schemas in `src/contracts/`.

## Consequences

- TypeScript 7 waits until the lint tools support it.
- The demo is not ported as code. It builds pages from strings with inline handlers, which a strict content security policy would block. Its colours, artwork, wording and rules are reused.
- S01.1 confirms and pins every version in `docs/operations/dependencies.md`.
