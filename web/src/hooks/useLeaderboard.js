import { useCallback, useEffect, useState } from 'react';
import { createSocket } from '../lib/socket.js';

// Leaderboard for public pages and OBS: REST load, then refetch when the server says it changed
// (a match finished or the day was reset). A slow poll covers missed notices.
export function useLeaderboard(slug, dayId = null, { enabled = true } = {}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(async () => {
    const q = dayId ? `?day=${dayId}` : '';
    const res = await fetch(`/api/leaderboard/${encodeURIComponent(slug)}${q}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(res.status === 404 ? 'NOT_FOUND' : 'INTERNAL');
    const d = await res.json();
    setData(d);
    return d;
  }, [slug, dayId]);

  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    let socket = null;
    const refresh = () => alive && load().catch(() => {});
    load()
      .then((d) => {
        if (!alive) return;
        socket = createSocket({});
        socket.joinRoom(`event:${d.event.id}:public`, {}, () => refresh());
        socket.on('leaderboard:changed', refresh);
      })
      .catch((e) => alive && setError(e.message));
    const poll = setInterval(refresh, 30_000);
    return () => {
      alive = false;
      clearInterval(poll);
      socket?.close();
    };
  }, [load, enabled]);

  return { data, error, reload: load };
}

export function dayTitle(day, t, lang) {
  if (!day) return '';
  if (day.label) return day.label;
  if (day.closedAt == null) return t('board.todayTitle');
  return new Date(day.startedAt).toLocaleDateString(lang === 'ar' ? 'ar-u-nu-latn' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}

export function dayDate(ts, lang) {
  return new Date(ts).toLocaleString(lang === 'ar' ? 'ar-u-nu-latn' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
}
