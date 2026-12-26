# 0005 Time zone and money

Status: Accepted, 26 December 2026, by Sukhad Sahay. Proposed by Eshan Jain.

## Context

Publishing, deadlines and the daily game depend on Hong Kong dates, and refunds must balance exactly.

## Decision

Store times in UTC. Use `Asia/Hong_Kong` for publishing schedules, deadlines and the game date. Store money as integer cents with an explicit currency, HKD for this catalogue.

## Consequences

- No floating-point totals.
- Tests cover 23:59 to 00:00 Hong Kong time.
- Migration totals are reconciled per currency.
