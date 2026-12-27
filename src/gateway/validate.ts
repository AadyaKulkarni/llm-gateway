import type { ChatMessage, Role } from './types';

export const MAX_MESSAGES = 50;
export const MAX_CONTENT_CHARS = 20_000;

const ROLES: ReadonlySet<string> = new Set<Role>(['system', 'user', 'assistant']);

export type ParseResult = { ok: true; messages: ChatMessage[] } | { ok: false; error: string };

/** Validates a chat request body before it reaches any provider. */
export function parseChatBody(body: unknown): ParseResult {
  const raw =
    typeof body === 'object' && body !== null ? (body as { messages?: unknown }).messages : undefined;

  if (!Array.isArray(raw)) return fail('body must be an object with a messages array');
  if (raw.length === 0) return fail('messages must not be empty');
  if (raw.length > MAX_MESSAGES) return fail(`messages may contain at most ${MAX_MESSAGES} items`);

  const messages: ChatMessage[] = [];
  for (const [i, item] of raw.entries()) {
    if (typeof item !== 'object' || item === null) return fail(`messages[${i}] must be an object`);
    const { role, content } = item as Record<string, unknown>;
    if (typeof role !== 'string' || !ROLES.has(role)) {
      return fail(`messages[${i}].role must be system, user, or assistant`);
    }
    if (typeof content !== 'string') return fail(`messages[${i}].content must be a string`);
    if (content.length > MAX_CONTENT_CHARS) {
      return fail(`messages[${i}].content exceeds ${MAX_CONTENT_CHARS} characters`);
    }
    messages.push({ role: role as Role, content });
  }

  return { ok: true, messages };
}

function fail(error: string): ParseResult {
  return { ok: false, error };
}
