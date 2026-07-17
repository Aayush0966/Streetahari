import { z } from 'zod';

const schema = z.object({
  PORT: z.coerce.number().int().default(3000),
  HOST: z.string().default('0.0.0.0'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  DATABASE_URL: z.string().default('postgres://itahari:itahari@localhost:5432/itahari'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  ORIGIN_LAT: z.coerce.number().default(26.663),
  ORIGIN_LON: z.coerce.number().default(87.2745),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return schema.parse(env);
}
