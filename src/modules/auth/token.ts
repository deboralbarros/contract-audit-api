import { createHmac, timingSafeEqual } from 'node:crypto';

export interface TokenClaims {
  sub: string;
  role: 'MANAGER' | 'ANALYST';
  exp: number; // seconds since epoch
}

const b64 = (v: Buffer | string) => Buffer.from(v).toString('base64url');
const HEADER = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));

/** Minimal HS256 JWT on node:crypto: one fixed algorithm, so there is no "alg" negotiation to attack. */
export function signToken(claims: TokenClaims, secret: string): string {
  const body = `${HEADER}.${b64(JSON.stringify(claims))}`;
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
}

/** Returns the claims, or null for anything malformed, tampered with or expired. */
export function verifyToken(token: string, secret: string, nowSeconds: number): TokenClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== HEADER) return null;
  const expected = createHmac('sha256', secret).update(`${parts[0]}.${parts[1]}`).digest();
  const given = Buffer.from(parts[2], 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const c = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as TokenClaims;
    if (typeof c.sub !== 'string' || (c.role !== 'MANAGER' && c.role !== 'ANALYST') || typeof c.exp !== 'number') return null;
    return c.exp > nowSeconds ? c : null;
  } catch {
    return null;
  }
}
