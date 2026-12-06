import { Router } from 'express';
import { requireAuth, requireRole, revokedTokens } from '../auth.js';
import { badRequest, notFound } from '../errors.js';
import { publicAccount, publicUser } from '../serialize.js';
import { db } from '../store.js';

export const adminRouter = Router();
adminRouter.use(requireAuth, requireRole('admin'));

adminRouter.get('/users', (_req, res) => {
  res.json({ items: db.users.map((u) => ({ ...publicUser(u), locked: u.locked, failedAttempts: u.failedAttempts })) });
});

adminRouter.post('/users/:id/unlock', (req, res) => {
  const user = db.users.find((u) => u.id === req.params.id);
  if (!user) throw notFound('USER_NOT_FOUND', 'User not found');
  user.locked = false;
  user.failedAttempts = 0;
  db.record(db.nameOf(req.auth!.userId), 'USER_UNLOCK', 'SUCCESS', user.username);
  res.json({ ...publicUser(user), locked: user.locked });
});

adminRouter.get('/accounts', (_req, res) => {
  res.json({ items: db.accounts.map((a) => ({ ...publicAccount(a), userId: a.userId })) });
});

adminRouter.post('/accounts/:id/freeze', (req, res) => {
  const account = db.accounts.find((a) => a.id === req.params.id);
  if (!account) throw notFound('ACCOUNT_NOT_FOUND', 'Account not found');
  const frozen = (req.body as { frozen?: unknown } | undefined)?.frozen;
  if (typeof frozen !== 'boolean') throw badRequest('VALIDATION_ERROR', 'frozen must be true or false', { fields: ['frozen'] });
  account.status = frozen ? 'FROZEN' : 'ACTIVE';
  db.record(db.nameOf(req.auth!.userId), frozen ? 'ACCOUNT_FREEZE' : 'ACCOUNT_UNFREEZE', 'SUCCESS', account.accountNumber);
  res.json(publicAccount(account));
});

adminRouter.get('/audit-log', (req, res) => {
  const { actor, action } = req.query as Record<string, string | undefined>;
  let rows = [...db.audit];
  if (actor) rows = rows.filter((r) => r.actor === actor);
  if (action) rows = rows.filter((r) => r.action === action);
  rows.reverse();
  res.json({ items: rows.slice(0, 200), total: rows.length });
});

/** Put the sandbox back to its seed data. Useful before every test run. */
adminRouter.post('/reset', (_req, res) => {
  db.reset();
  revokedTokens.clear();
  res.json({ status: 'reset', message: 'Sandbox data restored. Log in again if your session stopped working.' });
});
