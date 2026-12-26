# 0002 Identity and password hashing

Status: Accepted, 26 December 2026, by Sukhad Sahay. Proposed by Eshan Jain.

## Context

Argon2id is required when passwords are stored. Supabase Auth uses bcrypt, and Better Auth defaults to scrypt.

## Decision

Use Better Auth on the server with explicit Argon2id hash and verify functions, and store sessions in Postgres. First name, last name, a phone and a verified email are required before protected pages or API calls work. The phone is not verified, since decision 7 of 26 December 2026. These fields never act as credentials. Staff with privileged roles use MFA.

## Consequences

- S02.1 must prove the hash type, timing on the deployed runtime, session revocation and two-user isolation before screens are built on it.
- Set parameters from current OWASP guidance at implementation.
- Whether returning users retype all three fields is open in `docs/operations/decisions.md`.
