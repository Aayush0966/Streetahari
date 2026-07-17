import Fastify from 'fastify';
import cors from '@fastify/cors';
import type pg from 'pg';
import type { Config } from './config.js';
import { healthRoutes } from './routes/health.js';

export interface AppDeps {
  config: Config;
  db?: pg.Pool;
}

export async function buildApp({ config, db }: AppDeps) {
  const app = Fastify({
    logger: config.NODE_ENV === 'test' ? false : { level: 'info' },
  });

  await app.register(cors, { origin: config.CORS_ORIGIN });

  await app.register(healthRoutes, { prefix: '/api', db });
  // Routes to come (plan §14): search, pins, claims, fixes, overrides, weather,
  // residents, timeline. Presence over WebSocket lives in src/realtime/.

  return app;
}
