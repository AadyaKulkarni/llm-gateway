import { describe, expect, it } from 'vitest';
import { percentile, summarize } from '@/gateway/stats';
import { parseChatBody, MAX_MESSAGES } from '@/gateway/validate';
import { estimateCostUsd } from '@/gateway/pricing';
import { extractBearerKey, generateApiKey, hashApiKey, KEY_PREFIX } from '@/gateway/keys';

describe('percentile (nearest rank)', () => {
  const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  it('computes median and p95', () => {
    expect(percentile(values, 50)).toBe(5);
    expect(percentile(values, 95)).toBe(10);
    expect(percentile(values, 90)).toBe(9);
  });

  it('returns null for an empty list', () => {
    expect(percentile([], 50)).toBeNull();
  });
});

describe('summarize', () => {
  it('groups by provider and computes success and fallback rates', () => {
    const summary = summarize([
      { provider: 'openai', status: 'SUCCESS', latencyMs: 100, ttftMs: 40, fallbackUsed: false },
      { provider: 'openai', status: 'SUCCESS', latencyMs: 300, ttftMs: 60, fallbackUsed: false },
      { provider: 'anthropic', status: 'SUCCESS', latencyMs: 200, ttftMs: 50, fallbackUsed: true },
      { provider: 'anthropic', status: 'ERROR', latencyMs: 900, ttftMs: null, fallbackUsed: false },
    ]);

    expect(summary.requests).toBe(4);
    expect(summary.successRate).toBe(0.75);
    expect(summary.fallbackRate).toBeCloseTo(1 / 3);

    const openai = summary.providers.find((p) => p.provider === 'openai');
    expect(openai?.successRate).toBe(1);
    expect(openai?.p50LatencyMs).toBe(100);

    const anthropic = summary.providers.find((p) => p.provider === 'anthropic');
    expect(anthropic?.successRate).toBe(0.5);
    expect(anthropic?.p95LatencyMs).toBe(200);
  });

  it('returns null rates when there is no traffic', () => {
    const summary = summarize([]);
    expect(summary.successRate).toBeNull();
    expect(summary.providers).toEqual([]);
  });
});

describe('parseChatBody', () => {
  it('accepts a valid body', () => {
    const result = parseChatBody({ messages: [{ role: 'user', content: 'hello' }] });
    expect(result.ok).toBe(true);
  });

  it('rejects a missing messages array', () => {
    expect(parseChatBody({}).ok).toBe(false);
    expect(parseChatBody(null).ok).toBe(false);
  });

  it('rejects an empty or oversized message list', () => {
    expect(parseChatBody({ messages: [] }).ok).toBe(false);
    const tooMany = Array.from({ length: MAX_MESSAGES + 1 }, () => ({ role: 'user', content: 'x' }));
    expect(parseChatBody({ messages: tooMany }).ok).toBe(false);
  });

  it('rejects unknown roles and non-string content', () => {
    expect(parseChatBody({ messages: [{ role: 'tool', content: 'x' }] }).ok).toBe(false);
    expect(parseChatBody({ messages: [{ role: 'user', content: 42 }] }).ok).toBe(false);
  });
});

describe('API keys', () => {
  it('generates prefixed, unique keys', () => {
    const a = generateApiKey();
    const b = generateApiKey();
    expect(a.startsWith(KEY_PREFIX)).toBe(true);
    expect(a).not.toBe(b);
  });

  it('hashes deterministically without exposing the key', () => {
    const key = generateApiKey();
    expect(hashApiKey(key)).toBe(hashApiKey(key));
    expect(hashApiKey(key)).not.toContain(key);
  });

  it('parses only well-formed bearer headers', () => {
    const key = generateApiKey();
    expect(extractBearerKey(`Bearer ${key}`)).toBe(key);
    expect(extractBearerKey(`Basic ${key}`)).toBeNull();
    expect(extractBearerKey('Bearer sk-not-ours')).toBeNull();
    expect(extractBearerKey(null)).toBeNull();
  });
});

describe('estimateCostUsd', () => {
  it('prices tokens per million', () => {
    const cost = estimateCostUsd('gpt-4o-mini', { inputTokens: 1_000_000, outputTokens: 1_000_000 });
    expect(cost).toBeCloseTo(0.75);
  });

  it('returns null for unknown models', () => {
    expect(estimateCostUsd('unknown-model', { inputTokens: 1, outputTokens: 1 })).toBeNull();
  });
});
