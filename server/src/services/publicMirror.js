// Optional public mirror on Cloudflare (worker/ in this repo). This server stays the only source of
// truth; the mirror just receives what public screens may see and fans it out to viewers.
// Off unless MIRROR_URL and MIRROR_SECRET are set. Pushes are queued, time-limited and best effort:
// a slow or missing mirror can never block or break live scoring. A full re-sync runs every minute.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { getKnex } from '../db/knex.js';
import { livePayload, boardPayload } from '../http/routes/public.js';

const on = () => Boolean(config.MIRROR_URL && config.MIRROR_SECRET);
const DAYS_KEPT = 7;
const sentUploads = new Set();
const dirty = new Map(); // slug -> { live, board }
let flushTimer = null;
let chain = Promise.resolve();
let failures = 0;
const status = { enabled: false, lastOkAt: null, lastError: null, lastErrorAt: null };
export const publicMirrorStatus = () => ({ ...status, enabled: on() });

async function send(pathname, body, contentType = 'application/json') {
  const res = await fetch(new URL(pathname, config.MIRROR_URL), {
    method: 'POST',
    headers: { authorization: `Bearer ${config.MIRROR_SECRET}`, 'content-type': contentType },
    body: contentType === 'application/json' ? JSON.stringify(body) : body,
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`mirror answered ${res.status}`);
}

// Run pushes one after another; a failure is logged and dropped (the next sync heals it).
function queue(job) {
  chain = chain.then(job).then(() => {
    if (failures) console.log('Public mirror ok again');
    failures = 0;
    status.lastOkAt = Date.now();
  }, (e) => {
    failures += 1;
    status.lastError = String(e.message ?? e).slice(0, 200);
    status.lastErrorAt = Date.now();
    if (failures === 1 || failures % 20 === 0) console.error(`Public mirror push failed (${failures}x): ${status.lastError}`);
  });
  return chain;
}

// A live event forwarded to viewers in that room (e.g. match:state, screen:changed).
export function mirrorEmit(room, event, payload) {
  if (!on()) return;
  queue(() => send('/api/push', { broadcast: [{ room, event, payload }] }));
}

// Mark an event's snapshots as changed; pushed together within a second.
export async function mirrorEventChanged(eventId, { live = true, board = false } = {}) {
  if (!on()) return;
  const e = await getKnex()('events').where({ id: eventId }).first();
  if (!e) return;
  const cur = dirty.get(e.slug) ?? { live: false, board: false };
  dirty.set(e.slug, { live: cur.live || live, board: cur.board || board });
  if (!flushTimer) flushTimer = setTimeout(flush, 1000);
}

function logosIn(obj, out = new Set()) {
  if (!obj || typeof obj !== 'object') return out;
  for (const v of Object.values(obj)) {
    if (typeof v === 'string' && v.startsWith('/uploads/')) out.add(v.slice('/uploads/'.length));
    else if (v && typeof v === 'object') logosIn(v, out);
  }
  return out;
}

async function pushUploads(names) {
  for (const name of names) {
    if (sentUploads.has(name) || !/^[\w.-]+$/.test(name)) continue;
    const file = path.join(config.UPLOAD_DIR, name);
    if (!fs.existsSync(file)) continue;
    await send(`/api/push/upload?name=${encodeURIComponent(name)}`, fs.readFileSync(file), 'application/octet-stream');
    sentUploads.add(name);
  }
}

async function snapshots(slug, { live, board }) {
  const items = [];
  if (live) items.push({ key: `live:${slug}`, value: await livePayload(slug) });
  if (board) {
    const current = await boardPayload(slug);
    items.push({ key: `board:${slug}`, value: current });
    for (const d of current.days.slice(0, DAYS_KEPT)) items.push({ key: `board:${slug}:${d.id}`, value: await boardPayload(slug, d.id) });
  }
  return items;
}

function flush() {
  flushTimer = null;
  const work = [...dirty.entries()];
  dirty.clear();
  return queue(async () => {
    for (const [slug, what] of work) {
      const items = await snapshots(slug, what);
      await pushUploads(logosIn(items));
      await send('/api/push', { items });
    }
  });
}

// Everything for every active event (start-up and every minute).
export async function mirrorFullSync() {
  if (!on()) return;
  const events = await getKnex()('events').whereNull('archived_at');
  for (const e of events) dirty.set(e.slug, { live: true, board: true });
  return flush();
}

export function startPublicMirror() {
  if (!on()) return false;
  status.enabled = true;
  console.log(`Public mirror on: ${new URL(config.MIRROR_URL).host}`);
  setTimeout(() => mirrorFullSync().catch(() => {}), 2000).unref?.();
  setInterval(() => mirrorFullSync().catch(() => {}), 60_000).unref?.();
  return true;
}
