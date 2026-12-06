import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { db } from '../src/store.js';

let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;

before(() => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());
beforeEach(() => db.reset());

async function call(path: string, opts: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const res = await fetch(base + path, {
    method: opts.method ?? 'GET',
    headers: {
      ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      ...opts.headers,
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
  return { status: res.status, json, text, headers: res.headers };
}

async function login(username = 'customer1', password = 'Pass@1234'): Promise<string> {
  const r = await call('/api/auth/login', { method: 'POST', body: { username, password } });
  assert.equal(r.status, 200);
  return r.json.token as string;
}

describe('auth', () => {
  it('logs in and returns a token', async () => {
    const r = await call('/api/auth/login', { method: 'POST', body: { username: 'customer1', password: 'Pass@1234' } });
    assert.equal(r.status, 200);
    assert.equal(r.json.tokenType, 'Bearer');
    assert.equal(r.json.user.role, 'customer');
    assert.equal(r.json.user.passwordHash, undefined);
  });

  it('rejects a wrong password with 401 and a generic message', async () => {
    const r = await call('/api/auth/login', { method: 'POST', body: { username: 'customer1', password: 'nope' } });
    assert.equal(r.status, 401);
    assert.equal(r.json.error.code, 'INVALID_CREDENTIALS');
  });

  it('rejects an empty body with 400', async () => {
    const r = await call('/api/auth/login', { method: 'POST', body: {} });
    assert.equal(r.status, 400);
    assert.deepEqual(r.json.error.details.fields, ['username', 'password']);
  });

  it('locks the account after 5 failed logins and admin can unlock it', async () => {
    for (let i = 0; i < 5; i++) {
      await call('/api/auth/login', { method: 'POST', body: { username: 'customer2', password: 'wrong' } });
    }
    const locked = await call('/api/auth/login', { method: 'POST', body: { username: 'customer2', password: 'Pass@1234' } });
    assert.equal(locked.status, 423);
    const admin = await login('admin', 'Admin@1234');
    const unlock = await call('/api/admin/users/u2/unlock', { method: 'POST', token: admin });
    assert.equal(unlock.status, 200);
    await login('customer2');
  });

  it('requires a token and stops working after logout', async () => {
    assert.equal((await call('/api/accounts')).status, 401);
    const token = await login();
    assert.equal((await call('/api/accounts', { token })).status, 200);
    assert.equal((await call('/api/auth/logout', { method: 'POST', token })).status, 204);
    const after = await call('/api/accounts', { token });
    assert.equal(after.status, 401);
    assert.equal(after.json.error.code, 'INVALID_TOKEN');
  });
});

describe('accounts', () => {
  it('lists only my accounts', async () => {
    const token = await login();
    const r = await call('/api/accounts', { token });
    assert.equal(r.json.items.length, 2);
    assert.ok(r.json.items.every((a: any) => a.accountNumber.startsWith('5001')));
  });

  it("forbids reading another customer's account (403) and 404s unknown ids", async () => {
    const token = await login();
    assert.equal((await call('/api/accounts/a3', { token })).status, 403);
    assert.equal((await call('/api/accounts/zzz', { token })).status, 404);
  });

  it('pages and filters transactions', async () => {
    const token = await login();
    const p1 = await call('/api/accounts/a1/transactions?limit=5&page=1', { token });
    assert.equal(p1.json.items.length, 5);
    assert.equal(p1.json.total, 12);
    assert.equal(p1.json.totalPages, 3);
    const credits = await call('/api/accounts/a1/transactions?type=CREDIT&limit=50', { token });
    assert.ok(credits.json.items.every((t: any) => t.type === 'CREDIT'));
    assert.equal((await call('/api/accounts/a1/transactions?limit=500', { token })).status, 400);
  });

  it('downloads a CSV statement', async () => {
    const token = await login();
    const month = new Date().toISOString().slice(0, 7);
    const r = await call(`/api/accounts/a1/statement?month=${month}`, { token });
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type') ?? '', /text\/csv/);
    assert.ok(r.text.startsWith('Date,Reference,Description,Type,Amount,Balance'));
    assert.equal((await call('/api/accounts/a1/statement?month=2026-13', { token })).status, 400);
  });
});

describe('transfers', () => {
  const good = { fromAccountId: 'a1', toAccountNumber: '5002000001', amount: 1500.5, remarks: 'Rent share' };

  it('moves money and updates both balances', async () => {
    const token = await login();
    const before = (await call('/api/accounts/a1', { token })).json.balance as number;
    const r = await call('/api/transfers', { method: 'POST', token, body: good });
    assert.equal(r.status, 201);
    assert.equal(r.json.status, 'COMPLETED');
    assert.equal(r.json.fromBalanceAfter, Math.round((before - 1500.5) * 100) / 100);
    const receiver = await login('customer2');
    assert.equal((await call('/api/accounts/a3', { token: receiver })).json.balance, 76500.5);
  });

  it('rejects insufficient funds, per-transfer limit, frozen accounts and bad input', async () => {
    const token = await login();
    const noFunds = await call('/api/transfers', { method: 'POST', token, body: { ...good, fromAccountId: 'a2', amount: 48000.01 } });
    assert.equal(noFunds.status, 422);
    assert.equal(noFunds.json.error.code, 'INSUFFICIENT_FUNDS');

    const big = await call('/api/transfers', { method: 'POST', token, body: { ...good, amount: 100000.01 } });
    assert.equal(big.json.error.code, 'PER_TRANSFER_LIMIT_EXCEEDED');

    const toFrozen = await call('/api/transfers', { method: 'POST', token, body: { ...good, toAccountNumber: '5002000002' } });
    assert.equal(toFrozen.json.error.code, 'BENEFICIARY_ACCOUNT_FROZEN');

    const unknown = await call('/api/transfers', { method: 'POST', token, body: { ...good, toAccountNumber: '9999999999' } });
    assert.equal(unknown.status, 404);

    const same = await call('/api/transfers', { method: 'POST', token, body: { ...good, toAccountNumber: '5001000001' } });
    assert.equal(same.json.error.code, 'SAME_ACCOUNT');

    const decimals = await call('/api/transfers', { method: 'POST', token, body: { ...good, amount: 10.005 } });
    assert.equal(decimals.json.error.code, 'INVALID_AMOUNT');
    const negative = await call('/api/transfers', { method: 'POST', token, body: { ...good, amount: -5 } });
    assert.equal(negative.status, 400);
    const badRemark = await call('/api/transfers', { method: 'POST', token, body: { ...good, remarks: '<script>' } });
    assert.equal(badRemark.status, 400);

    const other = await call('/api/transfers', { method: 'POST', token, body: { ...good, fromAccountId: 'a3' } });
    assert.equal(other.status, 403);
  });

  it('enforces the daily limit', async () => {
    const token = await login();
    db.accounts.find((a) => a.id === 'a1')!.balance += 500_000_00; // top up so the daily limit is the rule that fires
    const one = await call('/api/transfers', { method: 'POST', token, body: { ...good, amount: 90000 } });
    const two = await call('/api/transfers', { method: 'POST', token, body: { ...good, amount: 90000 } });
    assert.equal(one.status, 201);
    assert.equal(two.status, 201);
    const three = await call('/api/transfers', { method: 'POST', token, body: { ...good, amount: 30000 } });
    assert.equal(three.status, 422);
    assert.equal(three.json.error.code, 'DAILY_LIMIT_EXCEEDED');
  });

  it('is idempotent with an Idempotency-Key', async () => {
    const token = await login();
    const headers = { 'Idempotency-Key': 'abc-123' };
    const first = await call('/api/transfers', { method: 'POST', token, body: good, headers });
    const replay = await call('/api/transfers', { method: 'POST', token, body: good, headers });
    assert.equal(first.status, 201);
    assert.equal(replay.status, 200);
    assert.equal(replay.headers.get('idempotent-replay'), 'true');
    assert.equal(replay.json.reference, first.json.reference);
    const clash = await call('/api/transfers', { method: 'POST', token, body: { ...good, amount: 5 }, headers });
    assert.equal(clash.status, 409);
    assert.equal(db.transfers.length, 1);
  });
});

describe('bills', () => {
  it('pays a bill and validates the consumer number', async () => {
    const token = await login();
    const ok = await call('/api/bills/payments', { method: 'POST', token, body: { accountId: 'a1', billerId: 'ELEC', consumerNumber: '1234567890', amount: 850 } });
    assert.equal(ok.status, 201);
    assert.equal(ok.json.status, 'PAID');
    const bad = await call('/api/bills/payments', { method: 'POST', token, body: { accountId: 'a1', billerId: 'ELEC', consumerNumber: '12AB', amount: 850 } });
    assert.equal(bad.json.error.code, 'INVALID_CONSUMER_NUMBER');
    const history = await call('/api/bills/payments', { token });
    assert.equal(history.json.items.length, 1);
  });
});

describe('profile and admin', () => {
  it('updates contact details with validation', async () => {
    const token = await login();
    const ok = await call('/api/profile', { method: 'PUT', token, body: { email: 'new@example.test', phone: '9123456780' } });
    assert.equal(ok.status, 200);
    const bad = await call('/api/profile', { method: 'PUT', token, body: { email: 'nope', phone: '123' } });
    assert.deepEqual(bad.json.error.details.fields, ['email', 'phone']);
  });

  it('changes password and enforces strength', async () => {
    const token = await login();
    const weak = await call('/api/profile/change-password', { method: 'POST', token, body: { currentPassword: 'Pass@1234', newPassword: 'short' } });
    assert.equal(weak.json.error.code, 'WEAK_PASSWORD');
    const ok = await call('/api/profile/change-password', { method: 'POST', token, body: { currentPassword: 'Pass@1234', newPassword: 'Better#Pass9' } });
    assert.equal(ok.status, 204);
    await login('customer1', 'Better#Pass9');
  });

  it('keeps admin endpoints away from customers', async () => {
    const token = await login();
    const r = await call('/api/admin/users', { token });
    assert.equal(r.status, 403);
    const admin = await login('admin', 'Admin@1234');
    assert.equal((await call('/api/admin/users', { token: admin })).status, 200);
    const audit = await call('/api/admin/audit-log?action=LOGIN', { token: admin });
    assert.ok(audit.json.items.length >= 1);
  });

  it('serves the OpenAPI document and health check', async () => {
    assert.equal((await call('/api/health')).json.status, 'ok');
    const spec = await call('/api/docs/openapi.json');
    assert.equal(spec.json.openapi, '3.0.3');
    assert.equal((await call('/api/nothing-here')).status, 404);
  });
});
