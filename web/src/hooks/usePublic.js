import { useEffect, useReducer, useRef, useState } from 'react';
import { createSocket } from '../lib/socket.js';

function viewerId() {
  let id = localStorage.getItem('sb.viewerId');
  if (!id) {
    id = Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem('sb.viewerId', id);
  }
  return id;
}

function matchReducer(cur, next) {
  if (next === null) return null;
  if (next === undefined) return cur;
  if (cur && next.matchId === cur.matchId && next.version <= cur.version) return cur;
  const offset = next.timer?.serverNow ? next.timer.serverNow - Date.now() : (cur?._offset ?? 0);
  return { ...next, _offset: offset };
}

// Public page, overlay and embed: first load over REST, then live over the public room.
export function usePublic(slug, client) {
  const [live, setLive] = useState(null); // event, upcoming, results
  const [match, acceptMatch] = useReducer(matchReducer, null);
  const [viewers, setViewers] = useState(null);
  const [status, setStatus] = useState('reconnecting');
  const [error, setError] = useState(null);
  const onScreenId = useRef(null);

  useEffect(() => {
    let alive = true;
    let socket = null;
    const load = async () => {
      const res = await fetch(`/api/live/${encodeURIComponent(slug)}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(res.status === 404 ? 'NOT_FOUND' : 'INTERNAL');
      const data = await res.json();
      if (!alive) return null;
      setLive(data);
      onScreenId.current = data.onScreen?.matchId ?? null;
      acceptMatch(data.onScreen ?? null);
      return data;
    };
    load()
      .then((data) => {
        if (!data || !alive) return;
        socket = createSocket({});
        socket.on('connect', () => setStatus('online'));
        socket.on('disconnect', () => setStatus('reconnecting'));
        socket.joinRoom(`event:${data.event.id}:public`, { client, viewerId: viewerId() }, (ack) => {
          if (!ack?.ok) return;
          if (ack.viewers) setViewers(ack.viewers);
          // After a reconnect, refresh lists too (results may have changed while away).
          load().catch(() => {});
        });
        socket.on('match:state', (s) => {
          if (s.matchId !== onScreenId.current) return;
          acceptMatch(s);
          if (s.status === 'finished') load().catch(() => {});
        });
        socket.on('screen:changed', () => load().catch(() => {}));
        socket.on('event:state', (p) => setLive((cur) => (cur ? { ...cur, event: { ...cur.event, ...pickEvent(p.event) } } : cur)));
        socket.on('viewers:count', setViewers);
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
      socket?.close();
    };
  }, [slug, client]);

  return { live, match, viewers, status, error };
}

function pickEvent(e) {
  const { name, logoUrl, language, digits, theme, overlayLayout, fullView, showViewerCount } = e;
  return { name, logoUrl, language, digits, theme, overlayLayout, fullView, showViewerCount };
}
