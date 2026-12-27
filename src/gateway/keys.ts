import { createHash, randomBytes } from 'node:crypto';

export const KEY_PREFIX = 'lgw_';

/** Creates a new client API key. Only its hash is stored. */
export function generateApiKey(): string {
  return KEY_PREFIX + randomBytes(24).toString('base64url');
}

/** SHA-256 digest. Keys carry 192 bits of randomness, so a fast hash is sufficient. */
export function hashApiKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

/** Parses `Authorization: Bearer lgw_...`. Returns null for anything else. */
export function extractBearerKey(header: string | null): string | null {
  if (!header) return null;
  const match = /^Bearer (lgw_[A-Za-z0-9_-]+)$/.exec(header.trim());
  return match ? match[1] : null;
}
