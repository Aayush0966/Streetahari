import type { FastifyPluginAsync } from 'fastify';
import type pg from 'pg';

export const healthRoutes: FastifyPluginAsync<{ db?: pg.Pool }> = async (app, { db }) => {
  app.get('/health', async () => {
    let database: 'ok' | 'down' | 'not_configured' = 'not_configured';
    if (db) {
      try {
        await db.query('SELECT 1');
        database = 'ok';
      } catch {
        database = 'down';
      }
    }
    return { status: 'ok', database };
  });
};
