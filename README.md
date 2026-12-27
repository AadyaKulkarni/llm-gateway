# llm-gateway

A TypeScript gateway that sits between an application and several LLM providers. Clients send one request. The gateway picks a provider, handles failures, streams the response back, and records what happened, so the application keeps working when a provider slows down or goes down.

Status: early development. The spec below is the target for the MVP.

## What it does

- Accepts a chat request and streams the response using the Vercel AI SDK.
- Routes to a primary provider and falls back to a second one when the primary fails or times out.
- Retries transient errors with exponential backoff and a per-request timeout.
- Tracks each provider's health with a circuit breaker (closed, open, half-open), so traffic stops going to a provider that keeps failing.
- Logs every request to PostgreSQL: provider, model, latency, status, token counts, estimated cost, and whether a fallback was used.
- Requires an API key for clients. Keys are stored as hashes.

## MVP scope

- Next.js (App Router) with a streaming chat endpoint.
- Two real providers (OpenAI and Anthropic) and a mock provider for tests that can inject errors and latency.
- Prisma schema and migrations on PostgreSQL for API keys and request logs.
- Docker Compose that starts the app and the database together.
- Vitest tests for routing order, retry behavior, and circuit breaker state transitions.
- GitHub Actions CI running lint, type checks, and tests on every pull request.

## Stretch goals

- Dashboard showing p50 and p95 latency, error rate, and failover count per provider.
- Load test that simulates a provider outage and records gateway behavior.
- Per-key rate limiting.

## Non-goals

- Training or hosting a model.
- Multi-tenant billing.
- A polished UI.

## Stack

TypeScript, Node.js LTS, pnpm, Next.js, Vercel AI SDK, Prisma, PostgreSQL, Docker Compose, Vitest, GitHub Actions.

## Configuration

Provider keys are read from environment variables. They are never committed. The MVP runs against the mock provider, so real keys are only needed for real-provider tests.

## Planned deliverables

- Architecture diagram and decision records explaining key choices, such as using a circuit breaker in addition to retries.
- A failure-injection results table: success rate with and without failover, and recovery time after a provider returns.
