import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { config } from './config.js';
import { forbidden, unauthorized } from './errors.js';
import type { AuthInfo, Role } from './types.js';

const b64 = (buf: Buffer | string) => Buffer.from(buf).toString('base64url');

export function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 32).toString('hex');
}

export function verifyPassword(password: string, salt: string, hash: string): boolean {
  const a = Buffer.from(hashPassword(password, salt), 'hex');
  const b = Buffer.from(hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Tokens that were logged out. In-memory only, like the rest of the sandbox. */
export const revokedTokens = new Set<string>();

const sign = (data: string) => b64(crypto.createHmac('sha256', config.tokenSecret).update(data).digest());

export function issueToken(userId: string, role: Role): { token: string; expiresAt: number } {
  const exp = Math.floor(Date.now() / 1000) + config.sessionTtlSeconds;
  const payload: AuthInfo = { userId, role, jti: crypto.randomUUID(), exp };
  const body = b64(JSON.stringify(payload));
  return { token: `${body}.${sign(body)}`, expiresAt: exp };
}

export function readToken(token: string): AuthInfo | 'expired' | null {
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = sign(body);
  const ok = expected.length === sig.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig));
  if (!ok) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as AuthInfo;
    if (payload.exp * 1000 < Date.now()) return 'expired';
    if (revokedTokens.has(payload.jti)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const header = req.header('authorization');
  if (!header || !header.startsWith('Bearer ')) {
    throw unauthorized('AUTH_REQUIRED', 'Missing bearer token');
  }
  const result = readToken(header.slice(7));
  if (result === 'expired') throw unauthorized('TOKEN_EXPIRED', 'Session expired, please log in again');
  if (!result) throw unauthorized('INVALID_TOKEN', 'Token is invalid or has been logged out');
  req.auth = result;
  next();
}

export function requireRole(role: Role) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (req.auth?.role !== role) throw forbidden('FORBIDDEN', `This endpoint needs the ${role} role`);
    next();
  };
}
