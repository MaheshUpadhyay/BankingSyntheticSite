import { Router } from 'express';
import { issueToken, requireAuth, revokedTokens, verifyPassword } from '../auth.js';
import { config } from '../config.js';
import { ApiError, badRequest, unauthorized } from '../errors.js';
import { publicUser } from '../serialize.js';
import { db } from '../store.js';

export const authRouter = Router();

authRouter.post('/login', (req, res) => {
  const { username, password } = (req.body ?? {}) as { username?: unknown; password?: unknown };
  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
    throw badRequest('VALIDATION_ERROR', 'username and password are required', {
      fields: [
        ...(typeof username !== 'string' || !username.trim() ? ['username'] : []),
        ...(typeof password !== 'string' || !password ? ['password'] : []),
      ],
    });
  }

  const user = db.users.find((u) => u.username === username.trim().toLowerCase());
  if (!user) {
    db.record(username, 'LOGIN', 'FAILURE', 'Unknown user');
    throw unauthorized('INVALID_CREDENTIALS', 'Invalid username or password');
  }
  if (user.locked) {
    db.record(user.username, 'LOGIN', 'FAILURE', 'Account locked');
    throw new ApiError(423, 'ACCOUNT_LOCKED', 'Account is locked after too many failed attempts. Contact the bank admin.');
  }
  if (!verifyPassword(password, user.salt, user.passwordHash)) {
    user.failedAttempts += 1;
    if (user.failedAttempts >= config.maxFailedLogins) {
      user.locked = true;
      db.record(user.username, 'ACCOUNT_LOCKED', 'FAILURE', `Locked after ${user.failedAttempts} failed attempts`);
    } else {
      db.record(user.username, 'LOGIN', 'FAILURE', `Bad password (attempt ${user.failedAttempts})`);
    }
    throw unauthorized('INVALID_CREDENTIALS', 'Invalid username or password');
  }

  user.failedAttempts = 0;
  const { token, expiresAt } = issueToken(user.id, user.role);
  db.record(user.username, 'LOGIN', 'SUCCESS', 'Logged in');
  res.json({ token, tokenType: 'Bearer', expiresIn: config.sessionTtlSeconds, expiresAt: new Date(expiresAt * 1000).toISOString(), user: publicUser(user) });
});

authRouter.post('/logout', requireAuth, (req, res) => {
  revokedTokens.add(req.auth!.jti);
  const user = db.users.find((u) => u.id === req.auth!.userId);
  db.record(user?.username ?? 'unknown', 'LOGOUT', 'SUCCESS', 'Logged out');
  res.status(204).end();
});

authRouter.get('/me', requireAuth, (req, res) => {
  const user = db.users.find((u) => u.id === req.auth!.userId);
  if (!user) throw unauthorized('INVALID_TOKEN', 'User no longer exists');
  res.json({ user: publicUser(user), expiresAt: new Date(req.auth!.exp * 1000).toISOString() });
});
