import { createApp } from './app.js';
import { config } from './config.js';

createApp().listen(config.port, () => {
  console.log(`KW Bank Sandbox (synthetic data, not a real bank)`);
  console.log(`  Web screens : http://localhost:${config.port}/`);
  console.log(`  REST API    : http://localhost:${config.port}/api`);
  console.log(`  OpenAPI spec: http://localhost:${config.port}/api/docs/openapi.json`);
  console.log(`  Session TTL : ${config.sessionTtlSeconds}s`);
});
