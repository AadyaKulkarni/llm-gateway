import { prisma } from './db';
import { extractBearerKey, hashApiKey } from '@/gateway/keys';

/**
 * Returns the API key record id for a valid, unrevoked key, or null.
 * The lookup is by hash, so the plaintext key is never stored or compared directly.
 */
export async function authenticate(authorization: string | null): Promise<string | null> {
  const key = extractBearerKey(authorization);
  if (!key) return null;

  const record = await prisma.apiKey.findFirst({
    where: { keyHash: hashApiKey(key), revokedAt: null },
    select: { id: true },
  });
  return record?.id ?? null;
}
