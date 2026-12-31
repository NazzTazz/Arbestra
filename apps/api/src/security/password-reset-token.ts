import { createHmac, timingSafeEqual } from 'node:crypto';

/** A link is good for one hour. */
export const PASSWORD_RESET_TTL_MS = 60 * 60_000;

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The link of a forgotten password holds a signature, not a stored secret: the
 * signature covers the password hash of the account, so that the first change
 * of password ends every link sent before it. Nothing to store or to purge.
 */
function signature(secret: string, accountId: string, expiresAt: number, passwordHash: string): Buffer {
  return createHmac('sha256', secret)
    .update(['arbestra.password-reset.v1', accountId, expiresAt, passwordHash].join('\n'))
    .digest();
}

export function createPasswordResetToken(
  secret: string,
  account: { id: string; passwordHash: string },
  now = Date.now(),
): string {
  const expiresAt = now + PASSWORD_RESET_TTL_MS;
  return [
    account.id,
    expiresAt,
    signature(secret, account.id, expiresAt, account.passwordHash).toString('base64url'),
  ].join('.');
}

/** What a token claims, before any check of its signature. */
export function readPasswordResetToken(token: string): { accountId: string; expiresAt: number; mac: Buffer } | null {
  const [accountId, expiry, mac, ...extra] = token.split('.');
  if (!accountId || !expiry || !mac || extra.length || !ID.test(accountId) || !/^\d{13,15}$/.test(expiry)) return null;
  return { accountId, expiresAt: Number(expiry), mac: Buffer.from(mac, 'base64url') };
}

export function verifyPasswordResetToken(
  secret: string,
  token: string,
  account: { id: string; passwordHash: string },
  now = Date.now(),
): boolean {
  const claim = readPasswordResetToken(token);
  if (!claim || claim.accountId !== account.id || claim.expiresAt <= now) return false;
  const expected = signature(secret, account.id, claim.expiresAt, account.passwordHash);
  return claim.mac.length === expected.length && timingSafeEqual(claim.mac, expected);
}
