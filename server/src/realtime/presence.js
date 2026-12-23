// Who is online (staff) and how many people watch (FR-25). Memory only; nothing personal is stored.
import { getKnex } from '../db/knex.js';

const staffSockets = new Map(); // staffId -> Set(socket)
const viewers = new Map(); // eventId -> { viewers: Map(viewerId -> count), overlays: number }
let io = null;
const lastSent = new Map();

export function initPresence(server) {
  io = server;
  const t = setInterval(() => tick().catch(() => {}), 5000);
  t.unref();
}

export function staffOnline(socket) {
  const id = socket.data.actor.id;
  if (!staffSockets.has(id)) staffSockets.set(id, new Set());
  staffSockets.get(id).add(socket);
}
export function staffOffline(socket) {
  const id = socket.data.actor.id;
  staffSockets.get(id)?.delete(socket);
  if (!staffSockets.get(id)?.size) staffSockets.delete(id);
}
export function presenceFor(eventId) {
  const ids = new Set();
  for (const [id, set] of staffSockets) {
    for (const s of set) if (s.data.actor.eventId === eventId) ids.add(id);
  }
  return ids;
}
export function disconnectStaff(staffId) {
  for (const s of staffSockets.get(staffId) ?? []) {
    s.emit('auth:revoked');
    s.disconnect(true);
  }
}

function bucket(eventId) {
  if (!viewers.has(eventId)) viewers.set(eventId, { viewers: new Map(), overlays: 0 });
  return viewers.get(eventId);
}
export function viewerJoin(eventId, client, viewerId) {
  const b = bucket(eventId);
  if (client === 'overlay') b.overlays++;
  else b.viewers.set(viewerId, (b.viewers.get(viewerId) ?? 0) + 1);
}
export function viewerLeave(eventId, client, viewerId) {
  const b = bucket(eventId);
  if (client === 'overlay') b.overlays = Math.max(0, b.overlays - 1);
  else {
    const n = (b.viewers.get(viewerId) ?? 1) - 1;
    if (n <= 0) b.viewers.delete(viewerId);
    else b.viewers.set(viewerId, n);
  }
}
export function viewerCount(eventId) {
  const b = bucket(eventId);
  return { viewers: b.viewers.size, overlays: b.overlays };
}

const peaks = new Map(); // eventId -> { peak, savedAt }
async function tick() {
  if (!io) return;
  const knex = getKnex();
  const eventIds = new Set([...viewers.keys(), ...[...staffSockets.values()].flatMap((set) => [...set].map((s) => s.data.actor.eventId))]);
  for (const eventId of eventIds) {
    if (!eventId) continue;
    const c = viewerCount(eventId);
    let p = peaks.get(eventId);
    if (!p) {
      const e = await knex('events').where({ id: eventId }).first();
      p = { peak: e?.peak_viewers ?? 0, savedAt: 0, dirty: false, showPublic: !!e?.show_viewer_count };
      peaks.set(eventId, p);
    }
    if (c.viewers > p.peak) {
      p.peak = c.viewers;
      p.dirty = true;
    }
    if (p.dirty && Date.now() - p.savedAt > 60_000) {
      await knex('events').where({ id: eventId }).update({ peak_viewers: p.peak, peak_viewers_at: Date.now() });
      p.savedAt = Date.now();
      p.dirty = false;
    }
    const e = await knex('events').where({ id: eventId }).select('show_viewer_count').first();
    const payload = { ...c, peak: p.peak };
    const key = JSON.stringify(payload);
    if (lastSent.get(eventId) !== key) {
      lastSent.set(eventId, key);
      io.to(`event:${eventId}:staff`).emit('viewers:count', payload);
      if (e && (e.show_viewer_count === true || e.show_viewer_count === 1)) {
        io.to(`event:${eventId}:public`).emit('viewers:count', payload);
      }
    }
    const online = presenceFor(eventId);
    io.to(`event:${eventId}:staff`).emit('staff:presence', [...online]);
  }
}
