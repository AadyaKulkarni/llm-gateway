import { Prisma } from '@prisma/client';
import { prisma } from './db';
import type { AttemptRecord } from '@/gateway/router';

export interface RequestLogInput {
  apiKeyId: string | null;
  status: 'SUCCESS' | 'ERROR';
  provider: string | null;
  model: string | null;
  fallbackUsed: boolean;
  attempts: AttemptRecord[];
  ttftMs: number | null;
  latencyMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  errorMessage: string | null;
}

/** Records one request. A logging failure is reported but never fails the request itself. */
export async function recordRequest(input: RequestLogInput): Promise<void> {
  try {
    await prisma.requestLog.create({
      data: {
        apiKeyId: input.apiKeyId,
        status: input.status,
        provider: input.provider,
        model: input.model,
        fallbackUsed: input.fallbackUsed,
        attemptCount: input.attempts.length,
        ttftMs: input.ttftMs,
        latencyMs: input.latencyMs,
        inputTokens: input.inputTokens,
        outputTokens: input.outputTokens,
        costUsd: input.costUsd,
        errorMessage: input.errorMessage,
        attemptLog: input.attempts as unknown as Prisma.InputJsonValue,
      },
    });
  } catch (err) {
    console.error('failed to record request log', err);
  }
}
