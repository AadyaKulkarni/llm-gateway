# Architecture

```mermaid
flowchart LR
    client[Client app] -->|POST /api/chat<br/>Bearer lgw_ key| route[Chat route]
    route --> auth[API key check<br/>SHA-256 lookup]
    route --> router[Router]
    router -->|1. skip if circuit open| b1{{Breaker: openai}}
    router -->|2. stream| p1[OpenAI via AI SDK]
    router -->|fallback| b2{{Breaker: anthropic}}
    router -->|stream| p2[Anthropic via AI SDK]
    route -->|one row per request| db[(PostgreSQL)]
    dash[Dashboard /] -->|aggregates| db
```

## Request lifecycle

1. The route authenticates the bearer key by hash and validates the body.
2. The router walks providers in order. For each one it asks the circuit breaker for permission, then streams with a first-chunk timeout.
3. Retryable errors are retried on the same provider with jittered exponential backoff. Non-retryable errors move to the next provider.
4. The first text chunk is forwarded to the client as soon as it arrives. Once output has started, the gateway never switches providers.
5. When the response ends, one `RequestLog` row records the provider, latency, time to first token, token counts, estimated cost, attempt history, and whether a fallback served the request.

## Components

| Module | Responsibility |
|---|---|
| `src/gateway/router.ts` | Ordering, retries, timeouts, fallback rules |
| `src/gateway/circuit-breaker.ts` | Closed, open, and half-open state per provider |
| `src/gateway/retry.ts` | Backoff with full jitter, abortable sleep |
| `src/gateway/providers.ts` | AI SDK adapter and mock provider |
| `src/gateway/config.ts` | Environment-driven wiring, one breaker per provider |
| `src/gateway/stats.ts` | Percentiles and per-provider summaries for the dashboard |
| `src/lib/request-log.ts` | Persists request outcomes without failing the request |

## Known limits

- **Breaker state is per process.** On serverless platforms each instance keeps its own breaker, so the protection is weaker than a shared store. Moving breaker state to Redis or a similar shared store is the next step.
- **No mid-stream failover.** After the first token, a provider failure is surfaced to the client. Switching providers would repeat or contradict output already sent.
- **Cost figures are estimates.** Rates live in `src/gateway/pricing.ts` and should be checked against provider pricing pages.
