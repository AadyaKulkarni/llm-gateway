export type Role = 'system' | 'user' | 'assistant';

export interface ChatMessage {
  role: Role;
  content: string;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
}

/** Events a provider emits while streaming one response. */
export type ProviderEvent = { type: 'text'; text: string } | { type: 'done'; usage?: Usage };

export interface Provider {
  readonly name: string;
  readonly model: string;
  stream(messages: ChatMessage[], signal: AbortSignal): AsyncIterable<ProviderEvent>;
}

/**
 * Error raised by a provider adapter. `retryable` decides whether the gateway
 * retries the same provider before moving on.
 */
export class ProviderError extends Error {
  readonly retryable: boolean;
  readonly status?: number;

  constructor(message: string, options: { retryable: boolean; status?: number; cause?: unknown }) {
    super(message, { cause: options.cause });
    this.name = 'ProviderError';
    this.retryable = options.retryable;
    this.status = options.status;
  }
}
