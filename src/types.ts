export type Role = 'customer' | 'admin';

export interface User {
  id: string;
  username: string;
  passwordHash: string;
  salt: string;
  role: Role;
  fullName: string;
  email: string;
  phone: string;
  failedAttempts: number;
  locked: boolean;
}

export interface Account {
  id: string;
  userId: string;
  accountNumber: string;
  type: 'SAVINGS' | 'CURRENT';
  /** Money is stored in paise (integer) to avoid floating point errors. */
  balance: number;
  minBalance: number;
  currency: 'INR';
  status: 'ACTIVE' | 'FROZEN';
}

export type TxnCategory = 'TRANSFER' | 'BILL_PAYMENT' | 'SALARY' | 'ATM' | 'INTEREST' | 'OTHER';

export interface Transaction {
  id: string;
  accountId: string;
  date: string; // ISO timestamp
  type: 'CREDIT' | 'DEBIT';
  category: TxnCategory;
  amount: number; // paise
  balanceAfter: number; // paise
  description: string;
  reference: string;
}

export interface Transfer {
  id: string;
  reference: string;
  userId: string;
  fromAccountId: string;
  toAccountNumber: string;
  amount: number; // paise
  currency: 'INR';
  remarks: string;
  status: 'COMPLETED';
  createdAt: string;
}

export interface Biller {
  id: string;
  name: string;
  category: string;
  consumerNumberPattern: string;
  consumerNumberHint: string;
}

export interface BillPayment {
  id: string;
  reference: string;
  userId: string;
  accountId: string;
  billerId: string;
  consumerNumber: string;
  amount: number; // paise
  status: 'PAID';
  createdAt: string;
}

export interface AuditEntry {
  id: string;
  at: string;
  actor: string;
  action: string;
  outcome: 'SUCCESS' | 'FAILURE';
  detail: string;
}

export interface AuthInfo {
  userId: string;
  role: Role;
  jti: string;
  exp: number;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthInfo;
    }
  }
}
