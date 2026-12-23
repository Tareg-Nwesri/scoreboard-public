// The one place that sends to screens. Set up by realtime/index.js; a no-op in plain HTTP tests.
import { quickAdds } from '../db/dialect.js';
import { getKnex } from '../db/knex.js';
import { requestMirror } from '../services/mirror.js';
import { mirrorEmit, mirrorEventChanged } from '../services/publicMirror.js';
import { eventView, loadMatchState, toPublicState } from '../services/matchState.js';

let io = null;
export function setIo(server) {
  io = server;
}
export function getIo() {
  return io;
}

export async function eventStatePayload(eventId) {
  const knex = getKnex();
  const e = await knex('events').where({ id: eventId }).first();
  if (!e) return null;
  const [teams, criteria] = await Promise.all([
    knex('teams').where({ event_id: eventId }).orderBy(['sort_order', 'id']),
    knex('criteria').where({ event_id: eventId }).orderBy(['sort_order', 'id']),
  ]);
  return {
    event: eventView(e),
    teams: teams.map((t) => ({ id: t.id, name: t.name, shortName: t.short_name, color: t.color, logoUrl: t.logo_path ? `/uploads/${t.logo_path}` : null })),
    criteria: criteria.map((c) => ({ id: c.id, name: c.name, min: c.min_points, max: c.max_points, quickAdds: quickAdds(c) })),
  };
}

export async function sendEventState(eventId) {
  if (!io) return;
  const payload = await eventStatePayload(eventId);
  io.to(`event:${eventId}:staff`).to(`event:${eventId}:public`).emit('event:state', payload);
  mirrorEmit(`event:${eventId}:public`, 'event:state', payload);
  mirrorEventChanged(eventId, { live: true, board: true }).catch(() => {});
}

// Only called after the transaction has committed.
export async function broadcastMatch(state, { screenChanged = false } = {}) {
  if (!io || !state) return;
  io.to(`match:${state.id}`).to(`event:${state.eventId}:staff`).emit('match:state', state);
  const e = await getKnex()('events').where({ id: state.eventId }).first();
  if (screenChanged) {
    io.to(`event:${state.eventId}:staff`).to(`event:${state.eventId}:public`).emit('screen:changed', { matchId: e.on_screen_match_id });
  }
  if (state.status === 'finished') await sendLeaderboardChanged(state.eventId);
  if (e.on_screen_match_id === state.id || screenChanged) {
    const pub = toPublicState(state);
    io.to(`event:${state.eventId}:public`).emit('match:state', pub);
    mirrorEmit(`event:${state.eventId}:public`, 'match:state', pub);
  }
  if (screenChanged || state.status === 'finished') {
    // Viewers on the mirror reload the snapshot on screen:changed, so send it after the snapshot.
    mirrorEventChanged(state.eventId).catch(() => {});
    if (screenChanged) setTimeout(() => mirrorEmit(`event:${state.eventId}:public`, 'screen:changed', { matchId: e.on_screen_match_id }), 1500);
  }
}

export async function broadcastMatchById(matchId, opts) {
  return broadcastMatch(await loadMatchState(getKnex(), matchId), opts);
}

// Spin-wheel draw: admin, staff screens and the OBS draw page all animate the same spin.
export function sendDraw(view) {
  if (!io || !view) return;
  io.to(`event:${view.eventId}:staff`).to(`event:${view.eventId}:public`).emit('draw:state', view);
}

// Leaderboard screens refetch when a match finishes or the day is reset.
export async function sendLeaderboardChanged(eventId) {
  requestMirror();
  if (!io) return;
  io.to(`event:${eventId}:staff`).to(`event:${eventId}:public`).emit('leaderboard:changed', { eventId });
  mirrorEventChanged(eventId, { live: false, board: true }).catch(() => {});
  setTimeout(() => mirrorEmit(`event:${eventId}:public`, 'leaderboard:changed', { eventId }), 1500);
}

// The on-air event changed: pages opened with the "current" link reload to follow it.
export function sendOnAirChanged(info) {
  if (!io) return;
  io.emit('onair:changed', info);
}

// Finals bracket changed (a fight finished, was reopened, or the seeding was edited).
export function sendBracket(eventId) {
  if (!io) return;
  io.to(`event:${eventId}:staff`).to(`event:${eventId}:public`).emit('bracket:changed', { eventId });
}
