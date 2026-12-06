import { hashPassword } from './auth.js';
import type {
  Account,
  AuditEntry,
  BillPayment,
  Biller,
  Transaction,
  Transfer,
  TxnCategory,
  User,
} from './types.js';

/**
 * In-memory "database". Everything here is synthetic. Restart the server or call
 * POST /api/admin/reset to get back to a known state.
 */
class Store {
  users: User[] = [];
  accounts: Account[] = [];
  transactions: Transaction[] = [];
  transfers: Transfer[] = [];
  billPayments: BillPayment[] = [];
  audit: AuditEntry[] = [];
  /** key: `${userId}:${idempotencyKey}` */
  idempotency = new Map<string, Transfer>();
  private counter = 0;

  readonly billers: Biller[] = [
    { id: 'ELEC', name: 'City Electricity Board', category: 'Electricity', consumerNumberPattern: '^\\d{10}$', consumerNumberHint: '10 digit consumer number' },
    { id: 'MOBILE', name: 'Bharat Mobile Postpaid', category: 'Mobile', consumerNumberPattern: '^[6-9]\\d{9}$', consumerNumberHint: '10 digit mobile number starting 6-9' },
    { id: 'WATER', name: 'Metro Water Supply', category: 'Water', consumerNumberPattern: '^W\\d{8}$', consumerNumberHint: 'W followed by 8 digits' },
    { id: 'BROADBAND', name: 'FiberNet Broadband', category: 'Broadband', consumerNumberPattern: '^BB\\d{8}$', consumerNumberHint: 'BB followed by 8 digits' },
  ];

  constructor() {
    this.reset();
  }

  nextRef(prefix: string): string {
    this.counter += 1;
    return `${prefix}${String(this.counter).padStart(8, '0')}`;
  }

  reset(): void {
    this.counter = 0;
    this.users = [];
    this.accounts = [];
    this.transactions = [];
    this.transfers = [];
    this.billPayments = [];
    this.audit = [];
    this.idempotency.clear();

    const mkUser = (id: string, username: string, password: string, role: User['role'], fullName: string, email: string, phone: string) => {
      const salt = `salt-${id}`;
      this.users.push({ id, username, passwordHash: hashPassword(password, salt), salt, role, fullName, email, phone, failedAttempts: 0, locked: false });
    };
    mkUser('u1', 'customer1', 'Pass@1234', 'customer', 'Asha Verma', 'asha.verma@example.test', '9876500001');
    mkUser('u2', 'customer2', 'Pass@1234', 'customer', 'Rahul Mehta', 'rahul.mehta@example.test', '9876500002');
    mkUser('u3', 'admin', 'Admin@1234', 'admin', 'Bank Admin', 'admin@example.test', '9876500003');

    this.seedAccount({ id: 'a1', userId: 'u1', accountNumber: '5001000001', type: 'SAVINGS', closing: 12500050, status: 'ACTIVE' });
    this.seedAccount({ id: 'a2', userId: 'u1', accountNumber: '5001000002', type: 'CURRENT', closing: 4800000, status: 'ACTIVE' });
    this.seedAccount({ id: 'a3', userId: 'u2', accountNumber: '5002000001', type: 'SAVINGS', closing: 7500000, status: 'ACTIVE' });
    this.seedAccount({ id: 'a4', userId: 'u2', accountNumber: '5002000002', type: 'CURRENT', closing: 1000000, status: 'FROZEN' });

    this.record('system', 'SANDBOX_RESET', 'SUCCESS', 'Seed data loaded');
  }

  private seedAccount(a: { id: string; userId: string; accountNumber: string; type: Account['type']; closing: number; status: Account['status'] }): void {
    const history: Array<[number, 'CREDIT' | 'DEBIT', TxnCategory, number, string]> = [
      [75, 'CREDIT', 'SALARY', 6000000, 'Salary credit'],
      [70, 'DEBIT', 'ATM', 500000, 'ATM cash withdrawal'],
      [62, 'DEBIT', 'BILL_PAYMENT', 235075, 'City Electricity Board'],
      [55, 'DEBIT', 'TRANSFER', 1000000, 'Transfer to friend'],
      [50, 'CREDIT', 'INTEREST', 31240, 'Interest credit'],
      [45, 'CREDIT', 'SALARY', 6000000, 'Salary credit'],
      [40, 'DEBIT', 'BILL_PAYMENT', 59900, 'Bharat Mobile Postpaid'],
      [33, 'DEBIT', 'ATM', 300000, 'ATM cash withdrawal'],
      [27, 'CREDIT', 'TRANSFER', 750000, 'Transfer received'],
      [15, 'CREDIT', 'SALARY', 6000000, 'Salary credit'],
      [9, 'DEBIT', 'BILL_PAYMENT', 117900, 'FiberNet Broadband'],
      [4, 'DEBIT', 'ATM', 200000, 'ATM cash withdrawal'],
    ];
    const net = history.reduce((s, [, t, , amt]) => s + (t === 'CREDIT' ? amt : -amt), 0);
    let balance = a.closing - net;
    this.accounts.push({
      id: a.id,
      userId: a.userId,
      accountNumber: a.accountNumber,
      type: a.type,
      balance: a.closing,
      minBalance: a.type === 'SAVINGS' ? 100000 : 0,
      currency: 'INR',
      status: a.status,
    });
    for (const [daysAgo, type, category, amount, description] of history) {
      balance += type === 'CREDIT' ? amount : -amount;
      this.transactions.push({
        id: `t_${a.id}_${this.transactions.length + 1}`,
        accountId: a.id,
        date: new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
        type,
        category,
        amount,
        balanceAfter: balance,
        description,
        reference: this.nextRef('SEED'),
      });
    }
  }

  /** Apply a debit or credit and write the ledger line. The caller validates first. */
  post(account: Account, type: 'CREDIT' | 'DEBIT', category: TxnCategory, amount: number, description: string): Transaction {
    account.balance += type === 'CREDIT' ? amount : -amount;
    const txn: Transaction = {
      id: `t_${account.id}_${this.transactions.length + 1}`,
      accountId: account.id,
      date: new Date().toISOString(),
      type,
      category,
      amount,
      balanceAfter: account.balance,
      description,
      reference: this.nextRef('TXN'),
    };
    this.transactions.push(txn);
    return txn;
  }

  nameOf(userId: string): string {
    return this.users.find((u) => u.id === userId)?.username ?? userId;
  }

  record(actor: string, action: string, outcome: AuditEntry['outcome'], detail: string): void {
    this.audit.push({ id: `au_${this.audit.length + 1}`, at: new Date().toISOString(), actor, action, outcome, detail });
  }
}

export const db = new Store();
