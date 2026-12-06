const num = (name: string, fallback: number): number => {
  const v = process.env[name];
  const n = v === undefined ? NaN : Number(v);
  return Number.isFinite(n) ? n : fallback;
};

/** All limits are in rupees here; the store works in paise. */
export const config = {
  port: num('PORT', 3000),
  /** Session lifetime. Set SESSION_TTL_SECONDS=20 to practise session-timeout tests. */
  sessionTtlSeconds: num('SESSION_TTL_SECONDS', 900),
  perTransferLimit: num('PER_TRANSFER_LIMIT', 100000) * 100,
  dailyTransferLimit: num('DAILY_TRANSFER_LIMIT', 200000) * 100,
  maxBillPayment: num('MAX_BILL_PAYMENT', 50000) * 100,
  maxFailedLogins: num('MAX_FAILED_LOGINS', 5),
  tokenSecret: process.env.TOKEN_SECRET ?? 'kw-sandbox-not-a-secret',
};
