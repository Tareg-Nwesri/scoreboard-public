import { useEffect } from 'react';
import { createSocket } from '../lib/socket.js';

// Pages opened with the slug "current" show the on-air event (Admin > Settings). When the admin
// picks another one, reload so every list, room and timer starts fresh on the new event.
export function useFollowOnAir(slug) {
  useEffect(() => {
    if (slug !== 'current' || import.meta.env.VITE_MIRROR === '1') return undefined;
    const socket = createSocket({});
    socket.on('onair:changed', () => window.location.reload());
    return () => socket.close();
  }, [slug]);
}
