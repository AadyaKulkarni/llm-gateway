# Failure-injection results

Simulated run, not measured against live provider APIs. Reproduce with `pnpm simulate`.

## Setup

- Requests: 2000, sent one after another
- Primary outage: requests 600–999 (400 requests), primary fails every attempt
- Primary background failure rate outside the outage: 10.0%
- Secondary failure rate: 2.0%
- Max attempts per provider: 2. Backoff disabled so the comparison isolates routing behavior
- Random seed: 42

## Results

| Configuration | Success rate | Served by fallback | Primary attempts (total) | Primary attempts during outage |
|---|---|---|---|---|
| A. Single provider, retries only | 79.3% | 0 | 2562 | 800 |
| B. Fallback, no circuit breaker | 100.0% | 418 | 2557 | 800 |
| C. Fallback + circuit breaker | 100.0% | 517 | 1657 | 10 |

## Scenarios

- **A. Single provider, retries only**: No fallback, no circuit breaker.
- **B. Fallback, no circuit breaker**: Fails over after retries, but keeps probing the down primary on every request.
- **C. Fallback + circuit breaker**: Opens the circuit after 3 consecutive failures and sends probes at intervals.
