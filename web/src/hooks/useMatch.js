import { useCallback, useEffect, useReducer } from 'react';

// Keeps the newest match:state; drops any state whose version is not newer.
// Each accepted state gets _offset = server clock minus this device's clock, for the timer.
function reducer(cur, next) {
  if (!next) return cur;
  if (cur && next.id === cur.id && next.version <= cur.version) return cur;
  const offset = next.timer?.serverNow ? next.timer.serverNow - Date.now() : (cur?._offset ?? 0);
  return { ...next, _offset: offset };
}

export function useMatch(socket, matchId) {
  const [state, accept] = useReducer(reducer, null);
  useEffect(() => {
    if (!socket || !matchId) return undefined;
    const room = `match:${matchId}`;
    socket.joinRoom(room, {}, (ack) => ack?.ok && accept(ack.match));
    const on = (s) => s.id === matchId && accept(s);
    socket.on('match:state', on);
    return () => {
      socket.off('match:state', on);
      socket.leaveRoom(room);
    };
  }, [socket, matchId]);
  const apply = useCallback((s) => s && accept(s), []);
  return [state && state.id === matchId ? state : null, apply];
}
