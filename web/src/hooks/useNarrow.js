// True while the screen is phone-sized (same breakpoint as the .adm-* rules in base.css).
import { useEffect, useState } from 'react';

export const PHONE_QUERY = '(max-width: 760px)';

export function useNarrow(query = PHONE_QUERY) {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return narrow;
}
