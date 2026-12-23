import { useRef, useState } from 'react';

// Must be held for `ms` before it fires, to avoid mistakes (KO button).
export default function HoldButton({ ms = 1000, onFire, children, style, className, disabled, holdLabel }) {
  const [progress, setProgress] = useState(0);
  const timer = useRef(null);
  const start = useRef(0);
  const begin = (e) => {
    if (disabled) return;
    e.preventDefault();
    start.current = Date.now();
    const step = () => {
      const p = Math.min(1, (Date.now() - start.current) / ms);
      setProgress(p);
      if (p >= 1) {
        stop();
        onFire();
      } else timer.current = requestAnimationFrame(step);
    };
    timer.current = requestAnimationFrame(step);
  };
  const stop = () => {
    cancelAnimationFrame(timer.current);
    setProgress(0);
  };
  return (
    <button
      type="button"
      className={className}
      disabled={disabled}
      style={{ position: 'relative', overflow: 'hidden', touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', ...style }}
      onPointerDown={begin}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && !e.repeat && onFire()}
    >
      <span style={{ position: 'absolute', insetBlock: 0, insetInlineStart: 0, inlineSize: `${progress * 100}%`, background: 'rgba(255,255,255,.25)' }} />
      <span style={{ position: 'relative' }}>{children}</span>
      {holdLabel && <span style={{ position: 'relative', display: 'block', fontSize: 11, fontWeight: 500, opacity: 0.8 }}>{holdLabel}</span>}
    </button>
  );
}
