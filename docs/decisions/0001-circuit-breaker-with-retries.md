# 0001: Use a circuit breaker in addition to retries

**Status:** accepted

## Context

Retries help with brief errors. During a sustained outage, though, every request still spends its retries (and their timeouts) on a provider that is down. The simulation in `docs/results.md` shows this: without a breaker, the gateway made 800 attempts against the failed primary during a 400-request outage.

## Decision

Each provider has a circuit breaker. After 3 consecutive failures the circuit opens and requests skip that provider immediately. After a reset timeout, exactly one probe is allowed. Success closes the circuit, and failure reopens it.

## Consequences

- During the simulated outage, primary attempts fell from 800 to 10, and success rose from 79.3% to 100%.
- Breaker state is per process. Shared state is a known gap (see architecture doc).
