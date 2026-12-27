import { prisma } from '@/lib/db';
import { summarize, type ProviderStats } from '@/gateway/stats';

export const dynamic = 'force-dynamic';

const WINDOW_HOURS = 24;

export default async function Dashboard() {
  const since = new Date(Date.now() - WINDOW_HOURS * 3600 * 1000);
  const rows = await prisma.requestLog.findMany({
    where: { createdAt: { gte: since } },
    select: { provider: true, status: true, latencyMs: true, ttftMs: true, fallbackUsed: true },
    orderBy: { createdAt: 'desc' },
    take: 20_000,
  });

  const summary = summarize(
    rows.map((r) => ({ ...r, status: r.status === 'SUCCESS' ? 'SUCCESS' : 'ERROR' })),
  );

  return (
    <main style={{ maxWidth: 960, margin: '0 auto', padding: '40px 20px' }}>
      <h1 style={{ marginBottom: 4 }}>llm-gateway</h1>
      <p style={{ color: '#555', marginTop: 0 }}>Last {WINDOW_HOURS} hours of traffic.</p>

      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12, margin: '24px 0' }}>
        <Stat label="Requests" value={summary.requests.toLocaleString()} />
        <Stat label="Success rate" value={pct(summary.successRate)} />
        <Stat label="Fallback rate" value={pct(summary.fallbackRate)} />
        <Stat label="p95 latency" value={ms(summary.p95LatencyMs)} />
      </section>

      <h2>By provider</h2>
      {summary.providers.length === 0 ? (
        <p style={{ color: '#555' }}>No requests yet. Send one to <code>POST /api/chat</code>.</p>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
          <thead>
            <tr>
              {['Provider', 'Requests', 'Success', 'p50 latency', 'p95 latency', 'p50 first token'].map((h) => (
                <th key={h} style={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{summary.providers.map((p) => <ProviderRow key={p.provider} stats={p} />)}</tbody>
        </table>
      )}
    </main>
  );
}

function ProviderRow({ stats }: { stats: ProviderStats }) {
  return (
    <tr>
      <td style={td}>{stats.provider}</td>
      <td style={td}>{stats.requests.toLocaleString()}</td>
      <td style={td}>{pct(stats.successRate)}</td>
      <td style={td}>{ms(stats.p50LatencyMs)}</td>
      <td style={td}>{ms(stats.p95LatencyMs)}</td>
      <td style={td}>{ms(stats.p50TtftMs)}</td>
    </tr>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ background: '#fff', border: '1px solid #e5e5e5', borderRadius: 8, padding: 16 }}>
      <div style={{ color: '#666', fontSize: 13 }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 600, marginTop: 4 }}>{value}</div>
    </div>
  );
}

const th: React.CSSProperties = { textAlign: 'left', padding: '8px 12px', borderBottom: '1px solid #ddd', fontSize: 13, color: '#555' };
const td: React.CSSProperties = { padding: '8px 12px', borderBottom: '1px solid #eee' };

function pct(value: number | null): string {
  return value === null ? '—' : `${(value * 100).toFixed(1)}%`;
}

function ms(value: number | null): string {
  return value === null ? '—' : `${Math.round(value)} ms`;
}
