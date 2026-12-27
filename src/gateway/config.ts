import { anthropic } from '@ai-sdk/anthropic';
import { openai } from '@ai-sdk/openai';
import { CircuitBreaker } from './circuit-breaker';
import { aiSdkProvider, mockProvider } from './providers';
import type { RouteOptions, Target } from './router';
import type { Provider } from './types';

export interface GatewayConfig {
  targets: Target[];
  route: RouteOptions;
}

let cached: GatewayConfig | undefined;
const breakers = new Map<string, CircuitBreaker>();

/** Loads configuration once per process. */
export function getGatewayConfig(): GatewayConfig {
  cached ??= loadGatewayConfig(process.env);
  return cached;
}

export function loadGatewayConfig(env: NodeJS.ProcessEnv): GatewayConfig {
  const threshold = intEnv(env, 'GATEWAY_BREAKER_THRESHOLD', 3);
  const resetTimeoutMs = intEnv(env, 'GATEWAY_BREAKER_RESET_MS', 30_000);

  return {
    targets: buildProviders(env).map((provider) => ({
      provider,
      breaker: breakerFor(provider.name, threshold, resetTimeoutMs),
    })),
    route: {
      maxAttempts: intEnv(env, 'GATEWAY_MAX_ATTEMPTS', 2),
      baseDelayMs: intEnv(env, 'GATEWAY_BACKOFF_BASE_MS', 200),
      maxDelayMs: intEnv(env, 'GATEWAY_BACKOFF_MAX_MS', 2000),
      firstChunkTimeoutMs: intEnv(env, 'GATEWAY_FIRST_CHUNK_TIMEOUT_MS', 8000),
    },
  };
}

function buildProviders(env: NodeJS.ProcessEnv): Provider[] {
  const order = (env.PROVIDER_ORDER ?? 'openai,anthropic')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);

  const real: Provider[] = [];
  for (const name of order) {
    if (name === 'openai' && env.OPENAI_API_KEY) {
      const model = env.OPENAI_MODEL ?? 'gpt-4o-mini';
      real.push(aiSdkProvider({ name, model, languageModel: openai(model) }));
    }
    if (name === 'anthropic' && env.ANTHROPIC_API_KEY) {
      const model = env.ANTHROPIC_MODEL ?? 'claude-3-5-haiku-latest';
      real.push(aiSdkProvider({ name, model, languageModel: anthropic(model) }));
    }
  }

  if (real.length > 0 && env.GATEWAY_USE_MOCKS !== 'true') return real;

  // No keys configured: run against mocks so the service is still demoable.
  return [
    mockProvider({ name: 'mock-primary', latencyMs: 30, shouldFail: () => Math.random() < 0.2 }),
    mockProvider({ name: 'mock-secondary', latencyMs: 50, shouldFail: () => Math.random() < 0.02 }),
  ];
}

function breakerFor(name: string, threshold: number, resetTimeoutMs: number): CircuitBreaker {
  let breaker = breakers.get(name);
  if (!breaker) {
    breaker = new CircuitBreaker(name, { failureThreshold: threshold, resetTimeoutMs });
    breakers.set(name, breaker);
  }
  return breaker;
}

function intEnv(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  const raw = env[key];
  if (raw === undefined || raw === '') return fallback;
  const value = Number.parseInt(raw, 10);
  if (Number.isNaN(value) || value < 0) throw new Error(`${key} must be a non-negative integer`);
  return value;
}
