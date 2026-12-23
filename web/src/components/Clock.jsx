import { useEffect, useRef, useState } from 'react';
import { formatClock } from '../lib/format.js';

// Draws the server's timer: remaining = remainingMs - (now + offset - startedAt), never below 0.
export function remainingNow(timer, offset = 0) {
  if (!timer) return 0;
  if (timer.startedAt == null) return timer.remainingMs;
  return Math.max(0, timer.remainingMs - (Date.now() + offset - timer.startedAt));
}

export default function Clock({ timer, offset = 0, digits = 'latin', className = '', style, warnColor = '#ff4d5e', onZero, pulse = false }) {
  const [ms, setMs] = useState(() => remainingNow(timer, offset));
  const zeroFired = useRef(false);
  useEffect(() => {
    zeroFired.current = false;
    let raf;
    let last = -1;
    const tick = () => {
      const left = remainingNow(timer, offset);
      const shown = Math.ceil(left / 1000);
      if (shown !== last) {
        last = shown;
        setMs(left);
      }
      if (left <= 0 && timer?.startedAt != null && !zeroFired.current) {
        zeroFired.current = true;
        onZero?.();
      }
      if (timer?.startedAt != null) raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [timer, offset, onZero]);
  const warn = ms <= 10_000 && timer?.startedAt != null;
  return (
    <span dir="ltr" className={`num ${className}${warn && pulse ? ' ov-pulse' : ''}`} style={{ ...style, color: warn ? warnColor : style?.color }} role="timer">
      {formatClock(ms, digits)}
    </span>
  );
}
