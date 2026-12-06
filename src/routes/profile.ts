import { Router } from 'express';
import { hashPassword, requireAuth, verifyPassword } from '../auth.js';
import { badRequest, unauthorized } from '../errors.js';
import { publicUser } from '../serialize.js';
import { db } from '../store.js';

export const profileRouter = Router();
profileRouter.use(requireAuth);

const me = (id: string) => {
  const user = db.users.find((u) => u.id === id);
  if (!user) throw unauthorized('INVALID_TOKEN', 'User no longer exists');
  return user;
};

profileRouter.get('/', (req, res) => {
  res.json(publicUser(me(req.auth!.userId)));
});

profileRouter.put('/', (req, res) => {
  const user = me(req.auth!.userId);
  const { email, phone } = (req.body ?? {}) as { email?: unknown; phone?: unknown };
  const bad: string[] = [];
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) bad.push('email');
  if (typeof phone !== 'string' || !/^[6-9]\d{9}$/.test(phone)) bad.push('phone');
  if (bad.length) throw badRequest('VALIDATION_ERROR', 'Email or phone is invalid', { fields: bad });
  user.email = email as string;
  user.phone = phone as string;
  db.record(user.username, 'PROFILE_UPDATE', 'SUCCESS', 'Email and phone updated');
  res.json(publicUser(user));
});

profileRouter.post('/change-password', (req, res) => {
  const user = me(req.auth!.userId);
  const { currentPassword, newPassword } = (req.body ?? {}) as { currentPassword?: unknown; newPassword?: unknown };
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
    throw badRequest('VALIDATION_ERROR', 'currentPassword and newPassword are required');
  }
  if (!verifyPassword(currentPassword, user.salt, user.passwordHash)) {
    db.record(user.username, 'PASSWORD_CHANGE', 'FAILURE', 'Current password wrong');
    throw unauthorized('INVALID_CREDENTIALS', 'Current password is incorrect');
  }
  const rules = [
    newPassword.length >= 8,
    /[A-Z]/.test(newPassword),
    /[a-z]/.test(newPassword),
    /\d/.test(newPassword),
    /[^A-Za-z0-9]/.test(newPassword),
  ];
  if (rules.includes(false)) {
    throw badRequest('WEAK_PASSWORD', 'Password needs 8+ characters with upper case, lower case, a digit and a symbol');
  }
  if (newPassword === currentPassword) throw badRequest('PASSWORD_REUSED', 'New password must differ from the current one');
  user.passwordHash = hashPassword(newPassword, user.salt);
  db.record(user.username, 'PASSWORD_CHANGE', 'SUCCESS', 'Password changed');
  res.status(204).end();
});
