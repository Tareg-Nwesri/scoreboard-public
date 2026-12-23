// One Socket.IO client per page. Remembers the rooms it joined and joins them again after a
// reconnect (the join answer carries the current state, so it doubles as the catch-up).
import { io } from 'socket.io-client';

export function createSocket(opts = {}) {
  return import.meta.env.VITE_MIRROR === '1' ? createMirrorSocket() : createIoSocket(opts);
}

function createIoSocket({ as, staffId } = {}) {
  const socket = io({
    path: '/socket.io',
    transports: ['websocket', 'polling'],
    auth: as === 'admin' ? { as: 'admin' } : staffId ? { staffId: Number(staffId) } : {},
    reconnectionDelay: 500,
    reconnectionDelayMax: 3000,
  });
  const rooms = new Map(); // room -> { payload, onJoin }
  socket.joinRoom = (room, extra = {}, onJoin) => {
    rooms.set(room, { payload: { room, ...extra }, onJoin });
    if (socket.connected) socket.emit('join', { room, ...extra }, (ack) => onJoin?.(ack));
  };
  socket.leaveRoom = (room) => {
    rooms.delete(room);
    if (socket.connected) socket.emit('leave', { room });
  };
  socket.on('connect', () => {
    for (const { payload, onJoin } of rooms.values()) socket.emit('join', payload, (ack) => onJoin?.(ack));
  });
  return socket;
}

// Public mirror (Cloudflare Worker + Durable Object): a plain WebSocket at /ws that only ever
// receives { room, event, payload }. Same small interface as above, for the public hooks.
function createMirrorSocket() {
  const handlers = new Map();
  const rooms = new Map();
  let ws = null;
  let closed = false;
  let ping = null;
  let delay = 500;
  const fire = (event, payload) => (handlers.get(event) ?? []).forEach((fn) => fn(payload));
  const api = {
    connected: false,
    on(event, fn) {
      handlers.set(event, [...(handlers.get(event) ?? []), fn]);
      return api;
    },
    off(event, fn) {
      handlers.set(event, (handlers.get(event) ?? []).filter((x) => x !== fn));
      return api;
    },
    joinRoom(room, _extra, onJoin) {
      rooms.set(room, onJoin);
      if (api.connected) onJoin?.({ ok: true });
    },
    leaveRoom(room) {
      rooms.delete(room);
    },
    close() {
      closed = true;
      clearInterval(ping);
      ws?.close();
    },
  };
  const open = () => {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws`);
    ws.onopen = () => {
      api.connected = true;
      delay = 500;
      fire('connect');
      for (const onJoin of rooms.values()) onJoin?.({ ok: true });
      ping = setInterval(() => ws.readyState === 1 && ws.send('ping'), 25_000);
    };
    ws.onmessage = (m) => {
      if (m.data === 'pong') return;
      try {
        const { room, event, payload } = JSON.parse(m.data);
        if (!room || rooms.has(room)) fire(event, payload);
      } catch {
        /* ignore */
      }
    };
    ws.onclose = () => {
      clearInterval(ping);
      if (api.connected) fire('disconnect');
      api.connected = false;
      if (!closed) setTimeout(open, (delay = Math.min(delay * 2, 5000)));
    };
  };
  open();
  return api;
}
