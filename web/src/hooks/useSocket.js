import { useEffect, useState } from 'react';
import { createSocket } from '../lib/socket.js';

// One socket per page; status is online | reconnecting | offline.
export function useSocket(opts, enabled = true) {
  const [socket, setSocket] = useState(null);
  const [status, setStatus] = useState('reconnecting');
  const key = JSON.stringify(opts);
  useEffect(() => {
    if (!enabled) return undefined;
    const s = createSocket(opts);
    let offTimer = null;
    const up = () => {
      clearTimeout(offTimer);
      setStatus('online');
    };
    const down = () => {
      setStatus('reconnecting');
      clearTimeout(offTimer);
      offTimer = setTimeout(() => setStatus('offline'), 4000);
    };
    s.on('connect', up);
    s.on('disconnect', down);
    s.on('connect_error', down);
    setSocket(s);
    return () => {
      clearTimeout(offTimer);
      s.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);
  return { socket, status };
}
