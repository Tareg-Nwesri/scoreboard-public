// Socket.IO server: handshake (cookie -> role), rooms, sync, presence, viewer count, rate limit.
import { Server } from 'socket.io';
import { getKnex } from '../db/knex.js';
import { config } from '../config.js';
import { staffActor } from '../http/auth.js';
import * as S from '../http/schemas.js';
import { AppError, toPublicError } from '../http/errors.js';
import { loadMatchState, toPublicState } from '../services/matchState.js';
import { registerActions } from './handlers.js';
import { setIo, eventStatePayload } from './bus.js';
import { initPresence, staffOnline, staffOffline, viewerJoin, viewerLeave, viewerCount, presenceFor } from './presence.js';

export function createRealtime(httpServer, sessionMiddleware) {
  const io = new Server(httpServer, {
    path: '/socket.io',
    maxHttpBufferSize: 16 * 1024,
    pingInterval: 10_000,
    pingTimeout: 20_000,
    serveClient: false,
  });
  io.engine.use(sessionMiddleware);

  // Handshake: the browser's Origin must be our own site; then work out who this is.
  io.use(async (socket, next) => {
    try {
      const origin = socket.handshake.headers.origin;
      const host = socket.handshake.headers.host;
      if (origin && !(origin === new URL(config.PUBLIC_URL).origin || origin.endsWith('//' + host))) {
        return next(new Error('FORBIDDEN'));
      }
      const session = socket.request.session;
      const auth = socket.handshake.auth ?? {};
      let actor = null;
      if (auth.staffId) actor = await staffActor(session, auth.staffId);
      if (!actor && auth.as === 'admin' && session?.adminId) {
        actor = { role: 'admin', id: session.adminId, name: 'admin', locale: session.locale ?? 'ar' };
      }
      socket.data.actor = actor ?? { role: 'public' };
      next();
    } catch (e) {
      next(new Error(e.code ?? 'UNAUTHENTICATED'));
    }
  });

  io.on('connection', (socket) => {
    const actor = socket.data.actor;
    const isStaff = actor.role === 'referee' || actor.role === 'operator';
    if (isStaff) {
      staffOnline(socket);
      socket.join(`event:${actor.eventId}:staff`);
      getKnex()('staff').where({ id: actor.id }).update({ last_seen_at: Date.now() }).catch(() => {});
      io.to(`event:${actor.eventId}:staff`).emit('staff:presence', [...presenceFor(actor.eventId)]);
    }

    // 20 actions per second per connection.
    let windowStart = Date.now();
    let count = 0;
    const allow = () => {
      const t = Date.now();
      if (t - windowStart > 1000) {
        windowStart = t;
        count = 0;
      }
      return ++count <= 20;
    };

    const joined = []; // viewer-count entries to undo on disconnect

    socket.on('join', async (msg, ack) => {
      if (typeof ack !== 'function') ack = () => {};
      try {
        const { room, client, viewerId } = S.Join.parse(msg);
        const m = /^(event|match):(\d+)(?::(public|staff))?$/.exec(room);
        if (!m) throw new AppError('FORBIDDEN');
        const id = Number(m[2]);
        const knex = getKnex();
        if (m[1] === 'event' && m[3] === 'public') {
          const e = await knex('events').where({ id }).first();
          if (!e) throw new AppError('NOT_FOUND');
          socket.join(room);
          if (actor.role === 'public' && client) {
            const vid = client === 'overlay' ? null : String(viewerId ?? socket.id);
            viewerJoin(id, client, vid);
            joined.push({ eventId: id, client, vid });
          }
          const state = e.on_screen_match_id ? toPublicState(await loadMatchState(knex, e.on_screen_match_id)) : null;
          return ack({ ok: true, event: await eventStatePayload(id), match: state, viewers: e.show_viewer_count ? viewerCount(id) : null });
        }
        if (actor.role === 'public') throw new AppError('FORBIDDEN');
        if (m[1] === 'event' && m[3] === 'staff') {
          if (actor.role !== 'admin' && actor.eventId !== id) throw new AppError('FORBIDDEN');
          socket.join(room);
          return ack({ ok: true, event: await eventStatePayload(id), viewers: viewerCount(id), online: [...presenceFor(id)] });
        }
        if (m[1] === 'match' && !m[3]) {
          const state = await loadMatchState(knex, id);
          if (!state) throw new AppError('MATCH_NOT_FOUND');
          if (actor.role !== 'admin' && actor.eventId !== state.eventId) throw new AppError('FORBIDDEN');
          socket.join(room);
          return ack({ ok: true, match: state });
        }
        throw new AppError('FORBIDDEN');
      } catch (err) {
        ack({ ok: false, error: toPublicError(err, actor.locale) });
      }
    });

    socket.on('leave', (msg) => {
      if (typeof msg?.room === 'string' && msg.room.startsWith('match:')) socket.leave(msg.room);
    });

    // After a reconnect: send the current state if the screen's copy is older.
    socket.on('sync', async (msg, ack) => {
      if (typeof ack !== 'function') ack = () => {};
      try {
        const { matchId, version } = S.Sync.parse(msg);
        const state = await loadMatchState(getKnex(), matchId);
        if (!state) return ack({ ok: false });
        const isPublic = actor.role === 'public';
        if (!isPublic && actor.role !== 'admin' && actor.eventId !== state.eventId) return ack({ ok: false });
        if (version != null && state.version <= version) return ack({ ok: true, same: true });
        ack({ ok: true, match: isPublic ? toPublicState(state) : state });
      } catch (err) {
        ack({ ok: false, error: toPublicError(err, actor.locale) });
      }
    });

    registerActions(socket, { allow });

    socket.on('disconnect', () => {
      if (isStaff) {
        staffOffline(socket);
        io.to(`event:${actor.eventId}:staff`).emit('staff:presence', [...presenceFor(actor.eventId)]);
      }
      for (const j of joined) viewerLeave(j.eventId, j.client, j.vid);
    });
  });

  setIo(io);
  initPresence(io);
  return io;
}
