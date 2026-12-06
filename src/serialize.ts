import { fromPaise } from './money.js';
import type { Account, Transaction, User } from './types.js';

export const publicUser = (u: User) => ({
  id: u.id,
  username: u.username,
  role: u.role,
  fullName: u.fullName,
  email: u.email,
  phone: u.phone,
});

export const publicAccount = (a: Account) => ({
  id: a.id,
  accountNumber: a.accountNumber,
  maskedNumber: `XXXXXX${a.accountNumber.slice(-4)}`,
  type: a.type,
  balance: fromPaise(a.balance),
  minimumBalance: fromPaise(a.minBalance),
  currency: a.currency,
  status: a.status,
});

export const publicTxn = (t: Transaction) => ({
  id: t.id,
  accountId: t.accountId,
  date: t.date,
  type: t.type,
  category: t.category,
  amount: fromPaise(t.amount),
  balanceAfter: fromPaise(t.balanceAfter),
  description: t.description,
  reference: t.reference,
});
