import type { CircuitBreaker } from './circuit-breaker';
import { backoffDelayMs, sleep } from './retry';
import { ProviderError, type ChatMessage, type Provider, type Usage } from './types';

export interface Target {
  provider: Provider;
  breaker: CircuitBreaker;
}

export interface RouteOptions {
  /** Attempts per provider, including the first one. */
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  /** Gives up on a provider that has not started streaming after this long. */
  firstChunkTimeoutMs: number;
  random?: () => number;
  now?: () => number;
}

export interface AttemptRecord {
  provider: string;
  attempt: number;
  outcome: 'success' | 'error' | 'timeout' | 'skipped_open';
  error?: string;
  durationMs: number;
}

export type RouteEvent =
  | { type: 'text'; provider: string; text: string }
  | {
      type: 'done';
      provider: string;
      model: string;
      usage?: Usage;
      attempts: AttemptRecord[];
      fallbackUsed: boolean;
      ttftMs: number;
      latencyMs: number;
    };

export class AllProvidersFailedError extends Error {
  constructor(readonly attempts: AttemptRecord[]) {
    super('All providers failed');
    this.name = 'AllProvidersFailedError';
  }
}

function toProviderError(err: unknown): ProviderError {
  if (err instanceof ProviderError) return err;
  return new ProviderError(err instanceof Error ? err.message : String(err), {
    retryable: true,
    cause: err,
  });
}

/**
 * Streams a response from the first healthy provider.
 *
 * Failover rules:
 * - Retryable errors are retried on the same provider with backoff.
 * - Non-retryable errors move straight to the next provider.
 * - A provider whose circuit is open is skipped without a request.
 * - Once output has been sent to the client, a failure is surfaced rather than
 *   switching providers, because a second provider would repeat or contradict
 *   what the client already received.
 */
export async function* routeChat(
  targets: Target[],
  messages: ChatMessage[],
  signal: AbortSignal,
  options: RouteOptions,
): AsyncGenerator<RouteEvent> {
  const now = options.now ?? Date.now;
  const started = now();
  const attempts: AttemptRecord[] = [];

  for (const [index, { provider, breaker }] of targets.entries()) {
    for (let attempt = 1; attempt <= options.maxAttempts; attempt++) {
      if (!breaker.tryAcquire()) {
        attempts.push({ provider: provider.name, attempt, outcome: 'skipped_open', durationMs: 0 });
        break;
      }

      const attemptStarted = now();
      const controller = new AbortController();
      const forwardAbort = () => controller.abort(signal.reason);
      signal.addEventListener('abort', forwardAbort, { once: true });

      let timedOut = false;
      let timer: ReturnType<typeof setTimeout> | undefined = setTimeout(() => {
        timedOut = true;
        controller.abort(new Error('first chunk timeout'));
      }, options.firstChunkTimeoutMs);

      let emitted = false;
      let ttftMs = 0;
      let usage: Usage | undefined;

      try {
        for await (const event of provider.stream(messages, controller.signal)) {
          if (event.type === 'text') {
            if (!emitted) {
              emitted = true;
              clearTimeout(timer);
              timer = undefined;
              ttftMs = now() - started;
            }
            yield { type: 'text', provider: provider.name, text: event.text };
          } else {
            usage = event.usage;
          }
        }

        if (!emitted) throw new ProviderError('empty response', { retryable: true });

        breaker.recordSuccess();
        attempts.push({
          provider: provider.name,
          attempt,
          outcome: 'success',
          durationMs: now() - attemptStarted,
        });
        yield {
          type: 'done',
          provider: provider.name,
          model: provider.model,
          usage,
          attempts,
          fallbackUsed: index > 0,
          ttftMs,
          latencyMs: now() - started,
        };
        return;
      } catch (err) {
        const durationMs = now() - attemptStarted;

        if (signal.aborted) {
          // The client went away. That says nothing about the provider's health.
          breaker.release();
          throw err;
        }

        const failure = timedOut
          ? new ProviderError(`${provider.name} did not start streaming in time`, { retryable: true })
          : toProviderError(err);
        breaker.recordFailure();

        if (emitted) {
          attempts.push({ provider: provider.name, attempt, outcome: 'error', error: failure.message, durationMs });
          throw failure;
        }

        attempts.push({
          provider: provider.name,
          attempt,
          outcome: timedOut ? 'timeout' : 'error',
          error: failure.message,
          durationMs,
        });

        if (!failure.retryable || attempt === options.maxAttempts) break;
        await sleep(
          backoffDelayMs(attempt, { baseDelayMs: options.baseDelayMs, maxDelayMs: options.maxDelayMs, random: options.random }),
          signal,
        );
      } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', forwardAbort);
      }
    }
  }

  throw new AllProvidersFailedError(attempts);
}
