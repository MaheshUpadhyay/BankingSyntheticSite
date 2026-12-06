import { Router } from 'express';
import { requireAuth } from '../auth.js';
import { config } from '../config.js';
import { ApiError, badRequest, forbidden, notFound, unprocessable } from '../errors.js';
import { fromPaise, toPaise } from '../money.js';
import { db } from '../store.js';
import type { Transfer } from '../types.js';
import { getOwnedAccount } from './accounts.js';

export const transfersRouter = Router();
transfersRouter.use(requireAuth);

const view = (t: Transfer) => ({
  id: t.id,
  reference: t.reference,
  status: t.status,
  fromAccountId: t.fromAccountId,
  toAccountNumber: t.toAccountNumber,
  amount: fromPaise(t.amount),
  currency: t.currency,
  remarks: t.remarks,
  createdAt: t.createdAt,
});

transfersRouter.post('/', (req, res) => {
  const userId = req.auth!.userId;
  const body = (req.body ?? {}) as Record<string, unknown>;

  const problems: string[] = [];
  if (typeof body.fromAccountId !== 'string' || !body.fromAccountId) problems.push('fromAccountId');
  if (typeof body.toAccountNumber !== 'string' || !/^\d{10}$/.test(body.toAccountNumber)) problems.push('toAccountNumber');
  if (body.remarks !== undefined && (typeof body.remarks !== 'string' || body.remarks.length > 50 || !/^[\w\s.,\-]*$/.test(body.remarks))) {
    problems.push('remarks');
  }
  if (problems.length) {
    throw badRequest('VALIDATION_ERROR', 'Some fields are missing or invalid', { fields: problems });
  }
  const amount = toPaise(body.amount);
  const fromAccountId = body.fromAccountId as string;
  const toAccountNumber = body.toAccountNumber as string;
  const remarks = (body.remarks as string | undefined) ?? '';

  // Idempotency: the same key with the same payload returns the original result.
  const key = req.header('idempotency-key');
  if (key) {
    const previous = db.idempotency.get(`${userId}:${key}`);
    if (previous) {
      const same = previous.fromAccountId === fromAccountId && previous.toAccountNumber === toAccountNumber && previous.amount === amount;
      if (!same) throw new ApiError(409, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different request');
      res.set('Idempotent-Replay', 'true').status(200).json(view(previous));
      return;
    }
  }

  const from = getOwnedAccount(userId, fromAccountId);
  if (from.status === 'FROZEN') throw unprocessable('ACCOUNT_FROZEN', 'The source account is frozen');
  const to = db.accounts.find((a) => a.accountNumber === toAccountNumber);
  if (!to) throw notFound('BENEFICIARY_NOT_FOUND', 'No account exists with that account number');
  if (to.id === from.id) throw badRequest('SAME_ACCOUNT', 'Source and destination accounts must be different');
  if (to.status === 'FROZEN') throw unprocessable('BENEFICIARY_ACCOUNT_FROZEN', 'The destination account cannot receive funds');

  if (amount > config.perTransferLimit) {
    throw unprocessable('PER_TRANSFER_LIMIT_EXCEEDED', `A single transfer cannot exceed INR ${fromPaise(config.perTransferLimit)}`, { limit: fromPaise(config.perTransferLimit) });
  }
  const today = new Date().toISOString().slice(0, 10);
  const sentToday = db.transactions
    .filter((t) => t.accountId === from.id && t.type === 'DEBIT' && t.category === 'TRANSFER' && t.date.startsWith(today))
    .reduce((s, t) => s + t.amount, 0);
  if (sentToday + amount > config.dailyTransferLimit) {
    throw unprocessable('DAILY_LIMIT_EXCEEDED', `Daily transfer limit of INR ${fromPaise(config.dailyTransferLimit)} would be exceeded`, {
      limit: fromPaise(config.dailyTransferLimit),
      alreadySentToday: fromPaise(sentToday),
    });
  }
  if (from.balance - amount < from.minBalance) {
    throw unprocessable('INSUFFICIENT_FUNDS', 'Insufficient funds (a minimum balance must be maintained)', {
      availableToTransfer: fromPaise(Math.max(0, from.balance - from.minBalance)),
    });
  }

  const reference = db.nextRef('TRF');
  db.post(from, 'DEBIT', 'TRANSFER', amount, `Transfer to ${to.accountNumber}${remarks ? ` - ${remarks}` : ''}`);
  db.post(to, 'CREDIT', 'TRANSFER', amount, `Transfer from ${from.accountNumber}${remarks ? ` - ${remarks}` : ''}`);

  const transfer: Transfer = {
    id: `tr_${db.transfers.length + 1}`,
    reference,
    userId,
    fromAccountId: from.id,
    toAccountNumber,
    amount,
    currency: 'INR',
    remarks,
    status: 'COMPLETED',
    createdAt: new Date().toISOString(),
  };
  db.transfers.push(transfer);
  if (key) db.idempotency.set(`${userId}:${key}`, transfer);
  db.record(db.nameOf(userId), 'TRANSFER', 'SUCCESS', `${reference} INR ${fromPaise(amount)} ${from.accountNumber} -> ${toAccountNumber}`);

  res.status(201).json({ ...view(transfer), fromBalanceAfter: fromPaise(from.balance) });
});

transfersRouter.get('/', (req, res) => {
  const items = db.transfers
    .filter((t) => t.userId === req.auth!.userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(view);
  res.json({ items });
});

transfersRouter.get('/:id', (req, res) => {
  const t = db.transfers.find((x) => x.id === req.params.id);
  if (!t) throw notFound('TRANSFER_NOT_FOUND', 'Transfer not found');
  if (t.userId !== req.auth!.userId) throw forbidden('NOT_TRANSFER_OWNER', 'You do not have access to this transfer');
  res.json(view(t));
});
