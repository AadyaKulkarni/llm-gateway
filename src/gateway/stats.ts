export interface StatRow {
  provider: string | null;
  status: 'SUCCESS' | 'ERROR';
  latencyMs: number;
  ttftMs: number | null;
  fallbackUsed: boolean;
}

export interface ProviderStats {
  provider: string;
  requests: number;
  successRate: number;
  p50LatencyMs: number | null;
  p95LatencyMs: number | null;
  p50TtftMs: number | null;
}

export interface Summary {
  requests: number;
  successRate: number | null;
  fallbackRate: number | null;
  p50LatencyMs: number | null;
  p95LatencyMs: number | null;
  providers: ProviderStats[];
}

/** Nearest-rank percentile. Returns null for an empty list. */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1];
}

function ratio(part: number, whole: number): number | null {
  return whole === 0 ? null : part / whole;
}

export function summarize(rows: StatRow[]): Summary {
  const successes = rows.filter((r) => r.status === 'SUCCESS');

  const byProvider = new Map<string, StatRow[]>();
  for (const row of rows) {
    const key = row.provider ?? 'none';
    byProvider.set(key, [...(byProvider.get(key) ?? []), row]);
  }

  const providers: ProviderStats[] = [...byProvider.entries()].map(([provider, group]) => {
    const ok = group.filter((r) => r.status === 'SUCCESS');
    return {
      provider,
      requests: group.length,
      successRate: ok.length / group.length,
      p50LatencyMs: percentile(ok.map((r) => r.latencyMs), 50),
      p95LatencyMs: percentile(ok.map((r) => r.latencyMs), 95),
      p50TtftMs: percentile(
        ok.flatMap((r) => (r.ttftMs === null ? [] : [r.ttftMs])),
        50,
      ),
    };
  });

  return {
    requests: rows.length,
    successRate: ratio(successes.length, rows.length),
    fallbackRate: ratio(successes.filter((r) => r.fallbackUsed).length, successes.length),
    p50LatencyMs: percentile(successes.map((r) => r.latencyMs), 50),
    p95LatencyMs: percentile(successes.map((r) => r.latencyMs), 95),
    providers: providers.sort((a, b) => b.requests - a.requests),
  };
}
