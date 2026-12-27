/**
 * Failure-injection simulation. Replays the same request stream against three
 * gateway configurations and records what each one does when the primary provider
 * has a sustained outage. Everything runs against mock providers with a seeded
 * random generator, so results are reproducible. These are simulated numbers, not
 * measurements against live APIs.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { CircuitBreaker } from '../src/gateway/circuit-breaker';
import { mockProvider } from '../src/gateway/providers';
import { routeChat, type RouteOptions, type Target } from '../src/gateway/router';
import type { ChatMessage } from '../src/gateway/types';

const REQUESTS = 2000;
const OUTAGE = { start: 600, end: 1000 };
const PRIMARY_BASE_FAILURE_RATE = 0.1;
const SECONDARY_FAILURE_RATE = 0.02;
const SEED = 42;

const messages: ChatMessage[] = [{ role: 'user', content: 'Summarize this transaction.' }];

/** mulberry32: small, seeded, reproducible PRNG. */
function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Scenario {
  name: string;
  description: string;
  withSecondary: boolean;
  breakerThreshold: number;
  maxAttempts: number;
}

const SCENARIOS: Scenario[] = [
  {
    name: 'A. Single provider, retries only',
    description: 'No fallback, no circuit breaker.',
    withSecondary: false,
    breakerThreshold: Number.POSITIVE_INFINITY,
    maxAttempts: 2,
  },
  {
    name: 'B. Fallback, no circuit breaker',
    description: 'Fails over after retries, but keeps probing the down primary on every request.',
    withSecondary: true,
    breakerThreshold: Number.POSITIVE_INFINITY,
    maxAttempts: 2,
  },
  {
    name: 'C. Fallback + circuit breaker',
    description: 'Opens the circuit after 3 consecutive failures and sends probes at intervals.',
    withSecondary: true,
    breakerThreshold: 3,
    maxAttempts: 2,
  },
];

interface Result {
  name: string;
  requests: number;
  succeeded: number;
  failed: number;
  fallbackServed: number;
  primaryAttempts: number;
  primaryAttemptsDuringOutage: number;
}

async function run(scenario: Scenario): Promise<Result> {
  let tick = 0;
  const random = seededRandom(SEED);
  const inOutage = () => tick >= OUTAGE.start && tick < OUTAGE.end;

  let primaryAttempts = 0;
  let primaryAttemptsDuringOutage = 0;

  const primary = mockProvider({
    name: 'primary',
    latencyMs: 0,
    shouldFail: () => {
      primaryAttempts += 1;
      if (inOutage()) primaryAttemptsDuringOutage += 1;
      return inOutage() || random() < PRIMARY_BASE_FAILURE_RATE;
    },
  });

  const secondary = mockProvider({
    name: 'secondary',
    latencyMs: 0,
    shouldFail: () => random() < SECONDARY_FAILURE_RATE,
  });

  const breakerOptions = {
    failureThreshold: scenario.breakerThreshold,
    resetTimeoutMs: 50,
    now: () => tick,
  };

  const targets: Target[] = [{ provider: primary, breaker: new CircuitBreaker('primary', breakerOptions) }];
  if (scenario.withSecondary) {
    targets.push({ provider: secondary, breaker: new CircuitBreaker('secondary', breakerOptions) });
  }

  const route: RouteOptions = {
    maxAttempts: scenario.maxAttempts,
    baseDelayMs: 0,
    maxDelayMs: 0,
    firstChunkTimeoutMs: 1000,
    random: () => 0,
    now: () => tick,
  };

  let succeeded = 0;
  let failed = 0;
  let fallbackServed = 0;

  for (let i = 0; i < REQUESTS; i++) {
    tick = i;
    try {
      for await (const event of routeChat(targets, messages, new AbortController().signal, route)) {
        if (event.type === 'done') {
          succeeded += 1;
          if (event.fallbackUsed) fallbackServed += 1;
        }
      }
    } catch {
      failed += 1;
    }
  }

  return {
    name: scenario.name,
    requests: REQUESTS,
    succeeded,
    failed,
    fallbackServed,
    primaryAttempts,
    primaryAttemptsDuringOutage,
  };
}

function pct(part: number, whole: number): string {
  return `${((part / whole) * 100).toFixed(1)}%`;
}

async function main() {
  const results: Result[] = [];
  for (const scenario of SCENARIOS) {
    results.push(await run(scenario));
  }

  const outageLength = OUTAGE.end - OUTAGE.start;
  const lines = [
    '# Failure-injection results',
    '',
    'Simulated run, not measured against live provider APIs. Reproduce with `pnpm simulate`.',
    '',
    '## Setup',
    '',
    `- Requests: ${REQUESTS}, sent one after another`,
    `- Primary outage: requests ${OUTAGE.start}–${OUTAGE.end - 1} (${outageLength} requests), primary fails every attempt`,
    `- Primary background failure rate outside the outage: ${pct(PRIMARY_BASE_FAILURE_RATE * 100, 100)}`,
    `- Secondary failure rate: ${pct(SECONDARY_FAILURE_RATE * 100, 100)}`,
    `- Max attempts per provider: 2. Backoff disabled so the comparison isolates routing behavior`,
    `- Random seed: ${SEED}`,
    '',
    '## Results',
    '',
    '| Configuration | Success rate | Served by fallback | Primary attempts (total) | Primary attempts during outage |',
    '|---|---|---|---|---|',
    ...results.map(
      (r) =>
        `| ${r.name} | ${pct(r.succeeded, r.requests)} | ${r.fallbackServed} | ${r.primaryAttempts} | ${r.primaryAttemptsDuringOutage} |`,
    ),
    '',
    '## Scenarios',
    '',
    ...SCENARIOS.map((s) => `- **${s.name}**: ${s.description}`),
    '',
  ];

  const report = lines.join('\n');
  mkdirSync('docs', { recursive: true });
  writeFileSync('docs/results.md', report);
  console.log(report);
}

main();
