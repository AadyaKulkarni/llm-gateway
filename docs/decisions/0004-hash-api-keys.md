# 0004: Store API keys as SHA-256 hashes

**Status:** accepted

## Context

Client keys authenticate requests to the gateway. A database leak should not expose usable keys.

## Decision

Keys are generated with 192 bits of randomness and prefixed `lgw_`. Only their SHA-256 digest is stored. Lookups hash the incoming key and query the unique `keyHash` column.

## Consequences

- A key is shown once, at creation. A lost key must be replaced.
- A fast hash is adequate here because the keys are high-entropy random strings, not passwords.
