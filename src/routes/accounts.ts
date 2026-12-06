import { Router } from 'express';
import { requireAuth } from '../auth.js';
import { badRequest, forbidden, notFound } from '../errors.js';
import { fromPaise } from '../money.js';
import { publicAccount, publicTxn } from '../serialize.js';
import { db } from '../store.js';
import type { Account } from '../types.js';

export const accountsRouter = Router();
accountsRouter.use(requireAuth);

/** Customers only ever see their own accounts. A different customer's account returns 403. */
export function getOwnedAccount(userId: string, accountId: string): Account {
  const account = db.accounts.find((a) => a.id === accountId);
  if (!account) throw notFound('ACCOUNT_NOT_FOUND', 'Account not found');
  if (account.userId !== userId) throw forbidden('NOT_ACCOUNT_OWNER', 'You do not have access to this account');
  return account;
}

accountsRouter.get('/', (req, res) => {
  const items = db.accounts.filter((a) => a.userId === req.auth!.userId).map(publicAccount);
  res.json({ items });
});

accountsRouter.get('/:id', (req, res) => {
  res.json(publicAccount(getOwnedAccount(req.auth!.userId, req.params.id)));
});

const parseDate = (value: unknown, field: string): Date | undefined => {
  if (value === undefined || value === '') return undefined;
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) throw badRequest('INVALID_DATE', `${field} must be an ISO date like 2026-12-31`, { field });
  return d;
};

accountsRouter.get('/:id/transactions', (req, res) => {
  const account = getOwnedAccount(req.auth!.userId, req.params.id);
  const { type, category } = req.query as Record<string, string | undefined>;
  const from = parseDate(req.query.from, 'from');
  const to = parseDate(req.query.to, 'to');
  if (to) to.setUTCHours(23, 59, 59, 999);
  if (type && type !== 'CREDIT' && type !== 'DEBIT') throw badRequest('INVALID_FILTER', 'type must be CREDIT or DEBIT', { field: 'type' });

  const page = Number(req.query.page ?? 1);
  const limit = Number(req.query.limit ?? 10);
  if (!Number.isInteger(page) || page < 1) throw badRequest('INVALID_PAGE', 'page must be a positive integer', { field: 'page' });
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw badRequest('INVALID_LIMIT', 'limit must be between 1 and 50', { field: 'limit' });

  let rows = db.transactions.filter((t) => t.accountId === account.id);
  if (type) rows = rows.filter((t) => t.type === type);
  if (category) rows = rows.filter((t) => t.category === category);
  if (from) rows = rows.filter((t) => new Date(t.date) >= from);
  if (to) rows = rows.filter((t) => new Date(t.date) <= to);
  rows.sort((a, b) => b.date.localeCompare(a.date));

  const total = rows.length;
  res.json({
    items: rows.slice((page - 1) * limit, page * limit).map(publicTxn),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  });
});

/** CSV statement for one month: GET /api/accounts/:id/statement?month=2026-11 */
accountsRouter.get('/:id/statement', (req, res) => {
  const account = getOwnedAccount(req.auth!.userId, req.params.id);
  const month = String(req.query.month ?? '');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw badRequest('INVALID_MONTH', 'month must look like 2026-11', { field: 'month' });
  }
  const rows = db.transactions
    .filter((t) => t.accountId === account.id && t.date.startsWith(month))
    .sort((a, b) => a.date.localeCompare(b.date));

  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const lines = ['Date,Reference,Description,Type,Amount,Balance'];
  for (const t of rows) {
    lines.push([t.date.slice(0, 10), t.reference, esc(t.description), t.type, fromPaise(t.amount).toFixed(2), fromPaise(t.balanceAfter).toFixed(2)].join(','));
  }
  db.record(db.nameOf(req.auth!.userId), 'STATEMENT_DOWNLOAD', 'SUCCESS', `${account.accountNumber} ${month}`);
  res
    .type('text/csv')
    .set('Content-Disposition', `attachment; filename="statement-${account.accountNumber}-${month}.csv"`)
    .send(lines.join('\n') + '\n');
});
