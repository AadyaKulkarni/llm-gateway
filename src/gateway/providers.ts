import { APICallError, streamText, type LanguageModel, type ModelMessage } from 'ai';
import { sleep } from './retry';
import { ProviderError, type ChatMessage, type Provider, type ProviderEvent } from './types';

/**
 * Wraps a Vercel AI SDK language model as a gateway provider.
 * SDK-level retries are disabled (maxRetries: 0) because the gateway owns retries,
 * so every attempt is counted and logged in one place.
 */
export function aiSdkProvider(options: {
  name: string;
  model: string;
  languageModel: LanguageModel;
}): Provider {
  const { name, model, languageModel } = options;

  return {
    name,
    model,
    async *stream(messages: ChatMessage[], signal: AbortSignal): AsyncIterable<ProviderEvent> {
      try {
        const result = streamText({
          model: languageModel,
          messages: messages as ModelMessage[],
          abortSignal: signal,
          maxRetries: 0,
        });

        for await (const part of result.fullStream) {
          if (part.type === 'text-delta') {
            yield { type: 'text', text: part.text };
          } else if (part.type === 'error') {
            throw part.error;
          }
        }

        const usage = await result.totalUsage;
        yield {
          type: 'done',
          usage: { inputTokens: usage.inputTokens ?? 0, outputTokens: usage.outputTokens ?? 0 },
        };
      } catch (err) {
        throw toAdapterError(err, name);
      }
    },
  };
}

function toAdapterError(err: unknown, name: string): ProviderError {
  if (err instanceof ProviderError) return err;
  if (APICallError.isInstance(err)) {
    const status = err.statusCode;
    const retryable = err.isRetryable ?? (status === undefined || status === 429 || status >= 500);
    return new ProviderError(`${name}: ${err.message}`, { retryable, status, cause: err });
  }
  return new ProviderError(`${name}: ${err instanceof Error ? err.message : String(err)}`, {
    retryable: true,
    cause: err,
  });
}

/** Deterministic-friendly mock provider for tests, simulations, and keyless local runs. */
export function mockProvider(options: {
  name: string;
  latencyMs: number;
  /** Called once per attempt. Returns true to fail before streaming starts. */
  shouldFail: () => boolean;
  /** Called once per attempt. Returns true to hang until the gateway times out. */
  shouldHang?: () => boolean;
  words?: string[];
}): Provider {
  const words = options.words ?? ['This', 'is', 'a', 'mock', 'response.'];

  return {
    name: options.name,
    model: 'mock-1',
    async *stream(messages: ChatMessage[], signal: AbortSignal): AsyncIterable<ProviderEvent> {
      if (options.shouldHang?.()) {
        await new Promise((_, reject) => {
          if (signal.aborted) reject(signal.reason);
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        });
      }

      await sleep(options.latencyMs, signal);

      if (options.shouldFail()) {
        throw new ProviderError(`${options.name} returned 503`, { retryable: true, status: 503 });
      }

      for (const word of words) {
        yield { type: 'text', text: `${word} ` };
      }

      const inputChars = messages.reduce((total, m) => total + m.content.length, 0);
      yield {
        type: 'done',
        usage: { inputTokens: Math.ceil(inputChars / 4), outputTokens: words.length },
      };
    },
  };
}
