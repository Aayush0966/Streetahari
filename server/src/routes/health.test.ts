import { describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';

describe('GET /api/health', () => {
  it('responds ok without a database', async () => {
    const app = await buildApp({ config: loadConfig({ NODE_ENV: 'test' }) });
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', database: 'not_configured' });
    await app.close();
  });
});
