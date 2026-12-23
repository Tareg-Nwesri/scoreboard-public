// Score number for the overlay boards: pops in the team colour when it changes; with `delta`, a
// "+N" tag rises above it. The first value it shows never animates (so a new match is quiet).
import { useEffect, useRef, useState } from 'react';
import { formatNumber } from '../lib/format.js';
import '../styles/motion.css';

export default function ScoreValue({ value, text, color, digits, delta = false }) {
  const prev = useRef(value);
  const [bump, setBump] = useState(null);
  useEffect(() => {
    const before = prev.current;
    prev.current = value;
    if (typeof value === 'number' && typeof before === 'number' && value !== before) {
      setBump((b) => ({ n: (b?.n ?? 0) + 1, diff: Math.round((value - before) * 10) / 10 }));
    }
  }, [value]);
  return (
    <span className="ov-score" style={{ '--ov-flash': color }}>
      <span key={bump?.n ?? 0} className={bump ? 'ov-pop' : undefined}>{text}</span>
      {delta && bump && (
        <span key={`d${bump.n}`} className="ov-delta" dir="ltr" aria-hidden="true">
          {bump.diff > 0 ? '+' : '−'}{formatNumber(Math.abs(bump.diff), digits)}
        </span>
      )}
    </span>
  );
}
