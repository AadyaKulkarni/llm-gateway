# llm-gateway

A TypeScript gateway that sits between an application and several LLM providers. Clients send one request. The gateway picks a provider, retries transient failures, fails over when a provider is down, streams the response, and logs what happened.

Built with Next.js, the Vercel AI SDK, Prisma, and PostgreSQL.

## What it does

- **Streaming chat endpoint** (`POST /api/chat`) that forwards tokens as they arrive.
- **Ordered failover:** tries providers in a configured order and moves on when one fails before it starts streaming.
- **Retries with jittered backoff** for transient errors, with a per-attempt timeout for providers that never start streaming.
- **Circuit breakers** per provider, so a failing provider is skipped immediately instead of timing out on every request.
- **Request logging** to PostgreSQL: provider, model, latency, time to first token, token counts, estimated cost, and the full attempt history.
- **API key auth** with keys stored as SHA-256 hashes.
- **Dashboard** at `/` with success rate, fallback rate, and p50/p95 latency per provider.

## Results

A failure-injection simulation replays 2,000 requests with a 400-request primary outage. It compares three configurations. The full report, including setup, is in [`docs/results.md`](docs/results.md). Reproduce it with `pnpm simulate`.

| Configuration | Success rate | Served by fallback | Primary attempts during outage |
|---|---|---|---|
| A. Single provider, retries only | 79.3% | 0 | 800 |
| B. Fallback, no circuit breaker | 100.0% | 418 | 800 |
| C. Fallback + circuit breaker | 100.0% | 517 | 10 |

These are simulated results with mock providers and a fixed random seed. They are not measurements against live APIs.

## Quick start

Requirements: Node.js 22, pnpm 10, Docker (for PostgreSQL).

```bash
pnpm install
cp .env.example .env
docker compose up -d db
pnpm exec prisma migrate deploy
pnpm key:create "local-dev"       # copy the printed key
pnpm dev
```

Without provider keys the gateway runs against mock providers, so you can try it end to end:

```bash
curl -N http://localhost:3000/api/chat \
  -H "Authorization: Bearer lgw_your_key" \
  -H "Content-Type: application/json" \
  -d '{"messages":[{"role":"user","content":"Hello"}]}'
```

Or run everything in containers:

```bash
docker compose up --build
```

## Deployment

Live at **https://llm-gateway-cyan.vercel.app**

Deployed on Vercel with Prisma Postgres. The build command runs `prisma migrate deploy`, so each
deploy applies any pending migrations before the app starts.

To issue an API key against the deployed database, put that database's **direct** connection string
(not the pooled one) in a local `.env` as `DATABASE_URL`, then run `pnpm key:create "<name>"`.

```bash
curl -N https://llm-gateway-cyan.vercel.app/api/chat \
  -H "Authorization: Bearer lgw_your_key" \
  -H "Content-Type: application/json" \
  -d '{"messages":[{"role":"user","content":"Hello"}]}'
```

With no provider keys configured, the deployment routes through the mock providers, so the failover
and circuit-breaker behaviour is demonstrable without any provider account.

## Architecture

See [`docs/architecture.md`](docs/architecture.md) for the request lifecycle and component map, and [`docs/decisions/`](docs/decisions) for the design decisions:

- [0001: Circuit breaker in addition to retries](docs/decisions/0001-circuit-breaker-with-retries.md)
- [0002: Fail over only before the first token](docs/decisions/0002-fail-over-only-before-first-token.md)
- [0003: The gateway owns retries](docs/decisions/0003-gateway-owns-retries.md)
- [0004: Store API keys as hashes](docs/decisions/0004-hash-api-keys.md)
- [0005: Deploy on Vercel](docs/decisions/0005-deploy-on-vercel.md)

## Testing

```bash
pnpm typecheck
pnpm test
```

The suite has 32 unit tests covering routing order, retry classification, timeouts, mid-stream failure handling, circuit breaker transitions, backoff, percentile math, request validation, and key handling. CI also applies the migrations to a fresh PostgreSQL database and checks that the schema matches them.

## Configuration

All settings come from environment variables. See [`.env.example`](.env.example).

## Known limits

- Circuit breaker state lives in each process. On serverless hosting, each instance tracks its own state. A shared store such as Redis is the next step.
- Once a response has started streaming, failures are surfaced to the client instead of switching providers.
- Cost estimates use placeholder rates in `src/gateway/pricing.ts` and need checking against current provider pricing.
- Rate limiting per API key is not implemented yet.

## Stack

TypeScript · Next.js 16 · Vercel AI SDK 5 · Prisma 6 · PostgreSQL 16 · Vitest · Docker · GitHub Actions
