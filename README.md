# KW Bank Sandbox

A production-like banking practice app for the KnowledgeWare course **Playwright + TypeScript + AI**.
It has web screens and REST APIs, runs entirely in memory (no database), and uses synthetic data only.

**This is not a real bank.** Never point crawlers or AI agents at a real bank's systems: it is unauthorised access and can move real money. Practise here instead.

## Run it

Needs Node.js 18.18 or newer.

```bash
npm install
npm start            # http://localhost:3000
npm test             # 18 API tests
```

Useful settings (environment variables):

| Variable | Default | Why change it |
| --- | --- | --- |
| `PORT` | 3000 | Run on another port |
| `SESSION_TTL_SECONDS` | 900 | Set to 20 to practise session-timeout tests |
| `PER_TRANSFER_LIMIT` | 100000 | Rupees allowed in one transfer |
| `DAILY_TRANSFER_LIMIT` | 200000 | Rupees allowed per source account per day |
| `MAX_FAILED_LOGINS` | 5 | Failed logins before a user is locked |

Restarting the server, or calling `POST /api/admin/reset` as admin, restores the seed data. Do this before each test run.

## Seed data

| User | Password | Role | Accounts |
| --- | --- | --- | --- |
| `customer1` (Asha Verma) | `Pass@1234` | customer | `a1` Savings 5001000001 (INR 1,25,000.50), `a2` Current 5001000002 (INR 48,000) |
| `customer2` (Rahul Mehta) | `Pass@1234` | customer | `a3` Savings 5002000001 (INR 75,000), `a4` Current 5002000002 (**FROZEN**, INR 10,000) |
| `admin` | `Admin@1234` | admin | none (user, account and audit tools) |

Each account has 12 historical transactions over the last 75 days.

## Web screens

| URL | Screen | Roles |
| --- | --- | --- |
| `/login.html` | Login (timeout and logout notices) | all |
| `/dashboard.html` | Account cards, recent transactions | customer |
| `/transfer.html` | Transfer: form, review, confirm, success | customer |
| `/billpay.html` | Pay bills, payment history | customer |
| `/statements.html` | Filters, paging, CSV download | customer |
| `/profile.html` | Contact details, change password | all |
| `/admin.html` | Users (unlock), accounts (freeze), audit log, reset | admin |

Every important element has a `data-testid` (for example `login-username`, `transfer-amount`, `transfer-confirm`, `nav-billpay`, `stmt-row`), so Playwright's `getByTestId` works. The session expires on screen after `SESSION_TTL_SECONDS` and redirects to `/login.html?expired=1`.

## REST API

Machine-readable spec: `GET /api/docs/openapi.json` (OpenAPI 3.0). Give this file to the AI when you ask it to generate API scenarios.

| Method and path | Purpose |
| --- | --- |
| `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` | Session |
| `GET /api/accounts`, `GET /api/accounts/:id` | Accounts (own only; another customer's account is 403) |
| `GET /api/accounts/:id/transactions` | History: `page`, `limit` (1-50), `type`, `category`, `from`, `to` |
| `GET /api/accounts/:id/statement?month=YYYY-MM` | CSV statement |
| `POST /api/transfers`, `GET /api/transfers`, `GET /api/transfers/:id` | Transfers, supports `Idempotency-Key` |
| `GET /api/bills/billers`, `POST /api/bills/payments`, `GET /api/bills/payments` | Bill pay |
| `GET /api/profile`, `PUT /api/profile`, `POST /api/profile/change-password` | Profile |
| `GET /api/admin/users`, `POST /api/admin/users/:id/unlock` | Admin: users |
| `GET /api/admin/accounts`, `POST /api/admin/accounts/:id/freeze` | Admin: accounts |
| `GET /api/admin/audit-log`, `POST /api/admin/reset` | Admin: audit and reset |
| `GET /api/health` | Health check |

Authenticated calls send `Authorization: Bearer <token>`. Errors always look like
`{ "error": { "code": "INSUFFICIENT_FUNDS", "message": "...", "details": { } } }`.

### Business rules (what your scenarios should cover)

- **Login:** wrong credentials give a generic 401; 5 failed attempts lock the user (423) until an admin unlocks them; tokens expire and stop working after logout.
- **Access control:** customers cannot read other customers' accounts or transfers (403) and cannot call admin endpoints (403); unknown ids are 404.
- **Transfers:** amount greater than 0 with at most 2 decimals; max INR 1,00,000 per transfer and INR 2,00,000 per day per source account; savings must keep a minimum balance of INR 1,000; source and destination must differ; frozen accounts cannot send or receive; remarks max 50 characters, letters, digits, spaces and `. , - _` only.
- **Idempotency:** the same `Idempotency-Key` and body returns the original result (200 with `Idempotent-Replay: true`); the same key with a different body is 409.
- **Bill pay:** each biller has a consumer-number format (`ELEC` 10 digits, `MOBILE` 10 digits starting 6-9, `WATER` W + 8 digits, `BROADBAND` BB + 8 digits); max INR 50,000 per payment; same balance and frozen rules as transfers.
- **Profile:** email format, mobile `^[6-9]\d{9}$`; new password needs 8+ characters with upper, lower, digit and symbol, and must differ from the current one.
- **Audit:** logins, failures, lockouts, transfers, bill payments, profile changes and admin actions are logged.

## Using it with the course

1. **Crawl:** point Playwright MCP at `http://localhost:3000` as `customer1`, read-only first. Ask it for a page, form and flow inventory.
2. **UI scenarios and tests:** feed the crawl report to Cursor or Copilot, review the scenarios, then generate Playwright tests that use the `data-testid` locators.
3. **API scenarios and tests:** give the AI `openapi.json` and the business rules above, then generate `APIRequestContext` tests.
4. **Hybrid tests:** create data through the API, verify it in the UI (or the reverse).
5. **Re-crawl after a change:** edit a screen (rename a label, add a field), then have the AI find the impacted scenarios.

Example Playwright config pieces:

```ts
// playwright.config.ts
use: { baseURL: 'http://localhost:3000' },
webServer: { command: 'npm start', cwd: '../kw-bank-sandbox', url: 'http://localhost:3000/api/health', reuseExistingServer: true },
```

```ts
// before each suite
const admin = await request.post('/api/auth/login', { data: { username: 'admin', password: 'Admin@1234' } });
const { token } = await admin.json();
await request.post('/api/admin/reset', { headers: { Authorization: `Bearer ${token}` } });
```

## Project layout

```
src/            Express app, rules, in-memory store, routes
public/         Web screens (plain HTML, CSS and JavaScript)
tests/          API tests (node:test)
openapi.json    API contract
```

## Guardrails for AI agents (keep these in your prompts)

- Synthetic data only: this app never holds real customer data, and your prompts should not either.
- Crawl read-only first. Ask a human before delete, freeze, reset or any money movement the agent was not asked to test.
- Keep secrets in environment variables or GitHub secrets, never in prompts or committed files.
- The token secret in `src/config.ts` is a sandbox value, not a pattern to copy into real systems.
