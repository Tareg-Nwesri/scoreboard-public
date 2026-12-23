import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Knex from 'knex';
import { config } from '../config.js';
import { poolConfig } from './dialect.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export function makeKnex({ client = config.DB_CLIENT, file = config.DB_FILE, url = config.DATABASE_URL } = {}) {
  const connection = client === 'better-sqlite3' ? { filename: file } : url;
  if (client === 'better-sqlite3' && file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  return Knex({
    client,
    connection,
    useNullAsDefault: true,
    pool: poolConfig(client),
    migrations: { directory: path.join(here, 'migrations'), loadExtensions: ['.js'] },
  });
}

// The one shared connection for the app. Tests may replace it with setKnex().
export let knex = null;
export function getKnex() {
  if (!knex) knex = makeKnex();
  return knex;
}
export function setKnex(k) {
  knex = k;
}
