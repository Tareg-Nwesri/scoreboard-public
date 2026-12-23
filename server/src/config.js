// Reads settings from .env (or the environment) and checks them with Zod.
import 'dotenv/config';
import path from 'node:path';
import { z } from 'zod';

const Env = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().default(3000),
  HOST: z.string().default('127.0.0.1'),
  PUBLIC_URL: z.string().default('http://localhost:5173'),
  DB_CLIENT: z.enum(['better-sqlite3', 'pg']).default('better-sqlite3'),
  DB_FILE: z.string().default(path.resolve('data/scoreboard.db')),
  DATABASE_URL: z.string().optional(),
  SESSION_SECRET: z.string().default('dev-only-secret-change-me-dev-only-secret-change-me'),
  UPLOAD_DIR: z.string().default(path.resolve('data/uploads')),
  ADMIN_USERNAME: z.string().default('admin'),
  ADMIN_PASSWORD: z.string().default(''),
  TRUST_PROXY: z.coerce.number().int().default(0),
  LOG_LEVEL: z.string().default('info'),
  WEB_DIST: z.string().default(path.resolve('../web/dist')),
  // Optional backup copy to another database (backup only, never read by the app).
  BACKUP_DB_CLIENT: z.enum(['mysql2', 'pg']).default('mysql2'),
  BACKUP_DB_URL: z.string().default(''),
  BACKUP_EVERY_MIN: z.coerce.number().default(5),
  // Optional public mirror on Cloudflare (worker/): where to push, and the shared push secret.
  MIRROR_URL: z.string().default(''),
  MIRROR_SECRET: z.string().default(''),
});

const parsed = Env.parse(process.env);

if (parsed.NODE_ENV === 'production' && parsed.SESSION_SECRET.startsWith('dev-only')) {
  throw new Error('SESSION_SECRET must be set in production');
}

export const config = parsed;
export const isProd = parsed.NODE_ENV === 'production';
