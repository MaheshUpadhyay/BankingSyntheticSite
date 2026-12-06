import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { errorHandler, notFoundHandler } from './errors.js';
import { accountsRouter } from './routes/accounts.js';
import { adminRouter } from './routes/admin.js';
import { authRouter } from './routes/auth.js';
import { billsRouter } from './routes/bills.js';
import { profileRouter } from './routes/profile.js';
import { transfersRouter } from './routes/transfers.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(here, '..', 'public');
const openapiPath = path.resolve(here, '..', 'openapi.json');

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '50kb' }));

  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'X-Sandbox': 'synthetic-data-only',
    });
    next();
  });

  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.get('/api', (_req, res) => {
    res.json({
      service: 'kw-bank-sandbox',
      note: 'Practice API with synthetic data. Log in at POST /api/auth/login, then send Authorization: Bearer <token>.',
      health: '/api/health',
      openapi: '/api/docs/openapi.json',
      endpoints: ['/api/auth', '/api/accounts', '/api/transfers', '/api/bills', '/api/profile', '/api/admin'],
    });
  });
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'kw-bank-sandbox', sessionTtlSeconds: config.sessionTtlSeconds });
  });
  app.get('/api/docs/openapi.json', (_req, res) => {
    res.sendFile(openapiPath);
  });

  app.use('/api/auth', authRouter);
  app.use('/api/accounts', accountsRouter);
  app.use('/api/transfers', transfersRouter);
  app.use('/api/bills', billsRouter);
  app.use('/api/profile', profileRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api', notFoundHandler);

  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/', (_req, res) => res.redirect('/login.html'));
  app.use(express.static(publicDir, { extensions: ['html'] }));

  app.use(errorHandler);
  return app;
}
