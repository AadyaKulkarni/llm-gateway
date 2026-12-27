# 0003: The gateway owns retries

**Status:** accepted

## Context

The AI SDK retries failed calls by default. Retrying inside the SDK and again in the gateway would multiply attempts, and the attempts would not appear in the gateway's logs.

## Decision

Every SDK call runs with `maxRetries: 0`. Retry policy, backoff, and attempt history all live in `router.ts`, so each attempt is counted and visible in one place.

## Consequences

- The attempt history stored per request is complete.
- Retry behavior is tested directly in `test/router.test.ts`.
