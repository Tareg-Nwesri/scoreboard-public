// SQLite backup / restore that is safe while the server runs (uses SQLite's online backup).
//   node src/db/backup.js                 -> <data>/backups/scoreboard-<time>.db (+ uploads copy), keeps the newest 48
//   node src/db/backup.js restore <dir>   -> loads <dir>/scoreboard.db (+ -wal) and <dir>/uploads into this install
// In Docker:  docker compose exec scoreboard node src/db/backup.js
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { config } from '../config.js';

const dataDir = path.dirname(config.DB_FILE);
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);

async function backup() {
  const dir = path.join(dataDir, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const name = `scoreboard-${stamp()}`;
  const db = new Database(config.DB_FILE, { fileMustExist: true });
  await db.backup(path.join(dir, `${name}.db`));
  db.close();
  if (fs.existsSync(config.UPLOAD_DIR)) fs.cpSync(config.UPLOAD_DIR, path.join(dir, `${name}-uploads`), { recursive: true });
  const old = fs.readdirSync(dir).filter((f) => /^scoreboard-.*\.db$/.test(f)).sort().reverse().slice(48);
  for (const f of old) {
    fs.rmSync(path.join(dir, f), { force: true });
    fs.rmSync(path.join(dir, f.replace(/\.db$/, '-uploads')), { recursive: true, force: true });
  }
  console.log(`backup ok: ${path.join(dir, `${name}.db`)}`);
}

async function restore(from) {
  const src = path.join(from, 'scoreboard.db');
  if (!fs.existsSync(src)) throw new Error(`not found: ${src}`);
  // Work on a private copy (with its -wal) so the source folder is never written to.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-restore-'));
  for (const ext of ['', '-wal']) if (fs.existsSync(src + ext)) fs.copyFileSync(src + ext, path.join(tmp, 'scoreboard.db' + ext));
  if (fs.existsSync(config.DB_FILE)) await backup();
  const db = new Database(path.join(tmp, 'scoreboard.db'));
  if (db.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('the database to restore failed its integrity check');
  for (const ext of ['-wal', '-shm']) fs.rmSync(config.DB_FILE + ext, { force: true });
  await db.backup(config.DB_FILE);
  db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  const up = path.join(from, 'uploads');
  if (fs.existsSync(up)) fs.cpSync(up, config.UPLOAD_DIR, { recursive: true });
  console.log(`restore ok: ${src} -> ${config.DB_FILE}${fs.existsSync(up) ? ' (+ uploads)' : ''}`);
}

const [cmd, arg] = process.argv.slice(2);
(cmd === 'restore' ? restore(arg ?? '/import') : backup()).catch((e) => {
  console.error(e.message);
  process.exit(1);
});
