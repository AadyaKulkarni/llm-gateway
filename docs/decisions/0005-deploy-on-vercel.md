# 0005: Deploy on Vercel

**Status:** accepted

## Context

The service is a Next.js app built on the Vercel AI SDK, so Vercel is the native host for this stack. Cloudflare Workers is also viable, but Prisma with PostgreSQL needs a driver adapter and runs in a restricted runtime, which adds setup cost without changing what the project demonstrates.

## Decision

Deploy on Vercel with a managed PostgreSQL database. Run migrations with `pnpm db:migrate` before the first release.

## Consequences

- The Node.js runtime is required (`runtime = 'nodejs'` on the chat route) for Prisma.
- Each instance has its own breaker state (see architecture doc).
