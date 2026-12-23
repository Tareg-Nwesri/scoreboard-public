// Backup copy to a second database (e.g. MariaDB/MySQL on a home server). Backup ONLY: the app
// never reads from it, and a slow or missing backup server can never block or break live scoring.
// Every BACKUP_EVERY_MIN minutes, and shortly after a match finishes or a day is reset, it takes
// one consistent snapshot of the SQLite data and replaces the copy in one transaction on the backup
// side. Tables are named sb_<table>; secret/hash/password columns and sessions are left out.
import Knex from 'knex';
import { config } from '../config.js';
import { getKnex } from '../db/knex.js';

const SKIP_TABLES = /^(knex_|sqlite_|sessions$)/;
const SKIP_COLS = /(hash|secret|password)/i;
const status = { enabled: false, running: false, lastOkAt: null, lastError: null, lastErrorAt: null, rows: 0, tables: 0 };
let target = null;
let timer = null;
let soon = null;
let failures = 0;

export const mirrorStatus = () => ({ ...status });

export function startMirror() {
  if (!config.BACKUP_DB_URL) return false;
  target = Knex({ client: config.BACKUP_DB_CLIENT, connection: config.BACKUP_DB_URL, pool: { min: 0, max: 2 }, acquireConnectionTimeout: 15000 });
  status.enabled = true;
  const every = Math.max(1, config.BACKUP_EVERY_MIN) * 60_000;
  timer = setInterval(() => runMirror(), every);
  timer.unref?.();
  setTimeout(() => runMirror(), 5_000).unref?.();
  console.log(`Backup copy on: every ${config.BACKUP_EVERY_MIN} min to ${config.BACKUP_DB_CLIENT} (${safeHost(config.BACKUP_DB_URL)})`);
  return true;
}

export async function stopMirror() {
  clearInterval(timer);
  clearTimeout(soon);
  await target?.destroy();
}

// Ask for a copy soon (after a finish / reset); several asks within 10 s make one run.
export function requestMirror() {
  if (!status.enabled || soon) return;
  soon = setTimeout(() => {
    soon = null;
    runMirror();
  }, 10_000);
  soon.unref?.();
}

function safeHost(url) {
  try {
    const u = new URL(url);
    return `${u.hostname}:${u.port || 'default'}/${u.pathname.replace(/^\//, '')}`;
  } catch {
    return 'configured';
  }
}

function colType(t, sqlType) {
  return (name, type) => {
    const s = (type || '').toLowerCase();
    if (/int/.test(s)) return t.bigInteger(name);
    if (/real|floa|doub|dec|num/.test(s)) return t.double(name);
    if (/bool/.test(s)) return t.boolean(name);
    if (/varchar\((\d+)\)/.test(s) && Number(s.match(/\((\d+)\)/)[1]) <= 255) return t.string(name, Number(s.match(/\((\d+)\)/)[1]));
    return t.text(name, sqlType);
  };
}

// One consistent read of every table (a single SQLite transaction: a few ms).
async function snapshot() {
  const src = getKnex();
  return src.transaction(async (trx) => {
    const tables = (await trx.raw("select name from sqlite_master where type = 'table' order by name"))
      .map((r) => r.name).filter((n) => !SKIP_TABLES.test(n));
    const out = [];
    for (const name of tables) {
      const cols = (await trx.raw(`pragma table_info("${name}")`)).filter((c) => !SKIP_COLS.test(c.name));
      const rows = await trx(name).select(cols.map((c) => c.name));
      out.push({ name, cols, rows });
    }
    return out;
  });
}

export async function runMirror() {
  if (!target || status.running) return status;
  status.running = true;
  try {
    const data = await snapshot();
    const isMysql = /mysql/.test(config.BACKUP_DB_CLIENT);
    await target.transaction(async (trx) => {
      for (const { name, cols } of data) {
        const tbl = `sb_${name}`;
        if (!(await trx.schema.hasTable(tbl))) {
          await trx.schema.createTable(tbl, (t) => {
            if (isMysql) {
              t.charset('utf8mb4'); // Arabic names, whatever the server's default
              t.collate('utf8mb4_unicode_ci');
            }
            const add = colType(t, isMysql ? 'longtext' : undefined);
            for (const c of cols) add(c.name, c.type);
          });
        } else {
          for (const c of cols) {
            if (!(await trx.schema.hasColumn(tbl, c.name))) await trx.schema.alterTable(tbl, (t) => colType(t, isMysql ? 'longtext' : undefined)(c.name, c.type));
          }
        }
      }
      if (!(await trx.schema.hasTable('sb_backup_runs'))) {
        await trx.schema.createTable('sb_backup_runs', (t) => {
          if (isMysql) t.charset('utf8mb4');
          t.increments('id');
          t.bigInteger('finished_at');
          t.integer('tables');
          t.integer('rows');
        });
      }
      let rows = 0;
      for (const { name, rows: list } of data) {
        await trx(`sb_${name}`).del();
        for (let i = 0; i < list.length; i += 200) await trx(`sb_${name}`).insert(list.slice(i, i + 200));
        rows += list.length;
      }
      await trx('sb_backup_runs').insert({ finished_at: Date.now(), tables: data.length, rows });
      status.rows = rows;
      status.tables = data.length;
    });
    status.lastOkAt = Date.now();
    if (failures) console.log('Backup copy ok again');
    failures = 0;
  } catch (e) {
    failures += 1;
    status.lastError = String(e.code ?? e.message ?? e).slice(0, 200);
    status.lastErrorAt = Date.now();
    if (failures === 1 || failures % 10 === 0) console.error(`Backup copy failed (${failures}x): ${status.lastError}`);
  } finally {
    status.running = false;
  }
  return mirrorStatus();
}
