import type { Usage } from './types';

/**
 * USD per one million tokens. These are placeholder rates for cost estimates in
 * the dashboard. Verify them against each provider's pricing page before relying on them.
 */
const RATES_PER_MILLION: Record<string, { input: number; output: number }> = {
  'gpt-4o-mini': { input: 0.15, output: 0.6 },
  'claude-3-5-haiku-latest': { input: 0.8, output: 4 },
  'mock-1': { input: 0, output: 0 },
};

export function estimateCostUsd(model: string, usage: Usage | undefined): number | null {
  const rate = RATES_PER_MILLION[model];
  if (!rate || !usage) return null;
  return (usage.inputTokens * rate.input + usage.outputTokens * rate.output) / 1_000_000;
}
