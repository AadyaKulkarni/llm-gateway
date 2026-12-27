import { beforeEach, describe, expect, it } from 'vitest';
import { CircuitBreaker } from '@/gateway/circuit-breaker';
import { AllProvidersFailedError, routeChat, type RouteEvent, type Target } from '@/gateway/router';
import { ProviderError, type ChatMessage, type Provider, type ProviderEvent } from '@/gateway/types';

type Step = 'ok' | 'retryable' | 'fatal' | 'midstream' | 'hang';

const messages: ChatMessage[] = [{ role: 'user', content: 'hi' }];
const baseOptions = { maxAttempts: 2, baseDelayMs: 0, maxDelayMs: 0, firstChunkTimeoutMs: 50, random: () => 0 };

let clock = 0;

/** A provider that follows a scripted sequence of outcomes, one per call. */
function scripted(name: string, plan: Step[]): Provider & { calls: number } {
  let index = 0;
  const provider = {
    name,
    model: `${name}-model`,
    calls: 0,
    async *stream(_messages: ChatMessage[], signal: AbortSignal): AsyncIterable<ProviderEvent> {
      provider.calls += 1;
      const step = plan[Math.min(index++, plan.length - 1)];

      if (step === 'retryable') throw new ProviderError('503', { retryable: true, status: 503 });
      if (step === 'fatal') throw new ProviderError('401', { retryable: false, status: 401 });
      if (step === 'hang') {
        await new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
      }

      yield { type: 'text', text: 'a' };
      if (step === 'midstream') throw new ProviderError('connection reset', { retryable: true });
      yield { type: 'text', text: 'b' };
      yield { type: 'done', usage: { inputTokens: 1, outputTokens: 2 } };
    },
  };
  return provider;
}

function target(provider: Provider, failureThreshold = 3): Target {
  return {
    provider,
    breaker: new CircuitBreaker(provider.name, {
      failureThreshold,
      resetTimeoutMs: 1000,
      now: () => clock,
    }),
  };
}

async function collect(events: AsyncIterable<RouteEvent>): Promise<RouteEvent[]> {
  const out: RouteEvent[] = [];
  for await (const event of events) out.push(event);
  return out;
}

function route(targets: Target[], options = baseOptions) {
  return collect(routeChat(targets, messages, new AbortController().signal, options));
}

function lastDone(events: RouteEvent[]) {
  const done = events.at(-1);
  if (done?.type !== 'done') throw new Error('expected a done event');
  return done;
}

describe('routeChat', () => {
  beforeEach(() => {
    clock = 0;
  });

  it('uses the primary provider when it is healthy', async () => {
    const primary = scripted('primary', ['ok']);
    const secondary = scripted('secondary', ['ok']);

    const events = await route([target(primary), target(secondary)]);
    const done = lastDone(events);

    expect(done.provider).toBe('primary');
    expect(done.fallbackUsed).toBe(false);
    expect(done.attempts).toHaveLength(1);
    expect(primary.calls).toBe(1);
    expect(secondary.calls).toBe(0);
  });

  it('retries a transient failure on the same provider', async () => {
    const primary = scripted('primary', ['retryable', 'ok']);

    const done = lastDone(await route([target(primary)]));

    expect(primary.calls).toBe(2);
    expect(done.provider).toBe('primary');
    expect(done.attempts.map((a) => a.outcome)).toEqual(['error', 'success']);
    expect(done.fallbackUsed).toBe(false);
  });

  it('falls back after retries on the primary are exhausted', async () => {
    const primary = scripted('primary', ['retryable']);
    const secondary = scripted('secondary', ['ok']);

    const done = lastDone(await route([target(primary), target(secondary)]));

    expect(primary.calls).toBe(2);
    expect(done.provider).toBe('secondary');
    expect(done.fallbackUsed).toBe(true);
  });

  it('does not retry non-retryable errors and moves straight to the next provider', async () => {
    const primary = scripted('primary', ['fatal']);
    const secondary = scripted('secondary', ['ok']);

    const done = lastDone(await route([target(primary), target(secondary)]));

    expect(primary.calls).toBe(1);
    expect(done.provider).toBe('secondary');
  });

  it('skips a provider whose circuit is open without sending a request', async () => {
    const primary = scripted('primary', ['retryable']);
    const secondary = scripted('secondary', ['ok']);
    const targets = [target(primary, 1), target(secondary)];

    await route(targets);
    const callsAfterFirstRequest = primary.calls;
    await route(targets);

    expect(callsAfterFirstRequest).toBe(1);
    expect(primary.calls).toBe(1);
  });

  it('times out a provider that never starts streaming and retries it', async () => {
    const primary = scripted('primary', ['hang', 'ok']);

    const done = lastDone(await route([target(primary)]));

    expect(done.attempts[0].outcome).toBe('timeout');
    expect(done.provider).toBe('primary');
    expect(primary.calls).toBe(2);
  });

  it('surfaces a failure after output has started instead of switching providers', async () => {
    const primary = scripted('primary', ['midstream']);
    const secondary = scripted('secondary', ['ok']);

    await expect(route([target(primary), target(secondary)])).rejects.toThrow('connection reset');
    expect(secondary.calls).toBe(0);
  });

  it('throws AllProvidersFailedError with the attempt history when every provider fails', async () => {
    const primary = scripted('primary', ['fatal']);
    const secondary = scripted('secondary', ['fatal']);

    const error = await route([target(primary), target(secondary)]).catch((e) => e);

    expect(error).toBeInstanceOf(AllProvidersFailedError);
    expect((error as AllProvidersFailedError).attempts.map((a) => a.provider)).toEqual(['primary', 'secondary']);
  });
});
