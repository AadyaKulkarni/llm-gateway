import { authenticate } from '@/lib/auth';
import { recordRequest } from '@/lib/request-log';
import { getGatewayConfig } from '@/gateway/config';
import { estimateCostUsd } from '@/gateway/pricing';
import { AllProvidersFailedError, routeChat, type AttemptRecord, type RouteEvent } from '@/gateway/router';
import { parseChatBody } from '@/gateway/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type DoneEvent = Extract<RouteEvent, { type: 'done' }>;

export async function POST(req: Request): Promise<Response> {
  const apiKeyId = await authenticate(req.headers.get('authorization'));
  if (!apiKeyId) {
    return Response.json({ error: 'missing or invalid API key' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'request body must be JSON' }, { status: 400 });
  }

  const parsed = parseChatBody(body);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });

  const config = getGatewayConfig();
  const controller = new AbortController();
  req.signal.addEventListener('abort', () => controller.abort(), { once: true });

  const started = Date.now();
  const events = routeChat(config.targets, parsed.messages, controller.signal, config.route)[
    Symbol.asyncIterator
  ]();

  // Wait for the first event before responding. If no provider produces anything,
  // the client gets a clean 503 instead of an empty stream.
  let first: IteratorResult<RouteEvent>;
  try {
    first = await events.next();
  } catch (err) {
    const attempts = err instanceof AllProvidersFailedError ? err.attempts : [];
    await recordRequest({
      apiKeyId,
      status: 'ERROR',
      provider: null,
      model: null,
      fallbackUsed: false,
      attempts,
      ttftMs: null,
      latencyMs: Date.now() - started,
      inputTokens: null,
      outputTokens: null,
      costUsd: null,
      errorMessage: errorMessage(err),
    });
    return Response.json(
      { error: 'all providers failed', attempts: summarizeAttempts(attempts) },
      { status: 503 },
    );
  }

  const encoder = new TextEncoder();
  let done: DoneEvent | undefined;
  let streamError: unknown;
  let logged = false;
  let pending: IteratorResult<RouteEvent> | undefined = first;
  const headerProvider = !first.done && first.value.type === 'text' ? first.value.provider : undefined;

  const finish = async (extraError?: unknown) => {
    if (logged) return;
    logged = true;
    const error = extraError ?? streamError;
    await recordRequest({
      apiKeyId,
      status: error ? 'ERROR' : 'SUCCESS',
      provider: done?.provider ?? headerProvider ?? null,
      model: done?.model ?? null,
      fallbackUsed: done?.fallbackUsed ?? false,
      attempts: done?.attempts ?? (error instanceof AllProvidersFailedError ? error.attempts : []),
      ttftMs: done?.ttftMs ?? null,
      latencyMs: Date.now() - started,
      inputTokens: done?.usage?.inputTokens ?? null,
      outputTokens: done?.usage?.outputTokens ?? null,
      costUsd: done ? estimateCostUsd(done.model, done.usage) : null,
      errorMessage: error ? errorMessage(error) : null,
    });
  };

  const stream = new ReadableStream<Uint8Array>({
    async pull(streamController) {
      try {
        const next = pending ?? (await events.next());
        pending = undefined;
        if (next.done) {
          await finish();
          streamController.close();
          return;
        }
        if (next.value.type === 'text') {
          streamController.enqueue(encoder.encode(next.value.text));
        } else {
          done = next.value;
        }
      } catch (err) {
        // Output has already started, so the client keeps what it received and the failure is logged.
        streamError = err;
        await finish();
        streamController.close();
      }
    },
    async cancel() {
      controller.abort();
      await finish(new Error('client disconnected'));
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(headerProvider ? { 'X-Gateway-Provider': headerProvider } : {}),
    },
  });
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function summarizeAttempts(attempts: AttemptRecord[]) {
  return attempts.map(({ provider, attempt, outcome }) => ({ provider, attempt, outcome }));
}
