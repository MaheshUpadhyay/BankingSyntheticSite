import { Router } from 'express';
import { requireAuth } from '../auth.js';
import { config } from '../config.js';
import { badRequest, notFound, unprocessable } from '../errors.js';
import { fromPaise, toPaise } from '../money.js';
import { db } from '../store.js';
import type { BillPayment } from '../types.js';
import { getOwnedAccount } from './accounts.js';

export const billsRouter = Router();
billsRouter.use(requireAuth);

const view = (p: BillPayment) => {
  const biller = db.billers.find((b) => b.id === p.billerId);
  return {
    id: p.id,
    reference: p.reference,
    status: p.status,
    accountId: p.accountId,
    billerId: p.billerId,
    billerName: biller?.name ?? p.billerId,
    consumerNumber: p.consumerNumber,
    amount: fromPaise(p.amount),
    createdAt: p.createdAt,
  };
};

billsRouter.get('/billers', (_req, res) => {
  res.json({ items: db.billers });
});

billsRouter.post('/payments', (req, res) => {
  const userId = req.auth!.userId;
  const body = (req.body ?? {}) as Record<string, unknown>;

  const missing: string[] = [];
  if (typeof body.accountId !== 'string' || !body.accountId) missing.push('accountId');
  if (typeof body.billerId !== 'string' || !body.billerId) missing.push('billerId');
  if (typeof body.consumerNumber !== 'string' || !body.consumerNumber) missing.push('consumerNumber');
  if (missing.length) throw badRequest('VALIDATION_ERROR', 'Some fields are missing or invalid', { fields: missing });

  const amount = toPaise(body.amount);
  const account = getOwnedAccount(userId, body.accountId as string);
  const biller = db.billers.find((b) => b.id === body.billerId);
  if (!biller) throw notFound('BILLER_NOT_FOUND', 'Unknown biller');
  if (!new RegExp(biller.consumerNumberPattern).test(body.consumerNumber as string)) {
    throw badRequest('INVALID_CONSUMER_NUMBER', `Consumer number should be: ${biller.consumerNumberHint}`, { field: 'consumerNumber' });
  }
  if (account.status === 'FROZEN') throw unprocessable('ACCOUNT_FROZEN', 'The source account is frozen');
  if (amount > config.maxBillPayment) {
    throw unprocessable('BILL_LIMIT_EXCEEDED', `A single bill payment cannot exceed INR ${fromPaise(config.maxBillPayment)}`);
  }
  if (account.balance - amount < account.minBalance) {
    throw unprocessable('INSUFFICIENT_FUNDS', 'Insufficient funds (a minimum balance must be maintained)');
  }

  const reference = db.nextRef('BILL');
  db.post(account, 'DEBIT', 'BILL_PAYMENT', amount, biller.name);
  const payment: BillPayment = {
    id: `bp_${db.billPayments.length + 1}`,
    reference,
    userId,
    accountId: account.id,
    billerId: biller.id,
    consumerNumber: body.consumerNumber as string,
    amount,
    status: 'PAID',
    createdAt: new Date().toISOString(),
  };
  db.billPayments.push(payment);
  db.record(db.nameOf(userId), 'BILL_PAYMENT', 'SUCCESS', `${reference} ${biller.id} INR ${fromPaise(amount)}`);
  res.status(201).json({ ...view(payment), accountBalanceAfter: fromPaise(account.balance) });
});

billsRouter.get('/payments', (req, res) => {
  const items = db.billPayments
    .filter((p) => p.userId === req.auth!.userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(view);
  res.json({ items });
});
