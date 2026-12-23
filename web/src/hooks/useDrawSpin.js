// Turns the server's draw state into what the wheel shows. On a new spin the wheel still shows the
// teams that were on it (spin.poolBefore) and turns so the drawn team stops under the pointer; then
// the team is revealed for a moment and the wheel goes on without it. Every screen gets the same
// spin from the server, so they all land on the same team.
import { useEffect, useRef, useState } from 'react';
import { SPIN_MS } from '../components/SpinWheel.jsx';

const REVEAL_MS = 2600;

export function useDrawSpin(view) {
  const [shown, setShown] = useState({ pool: [], rotation: 0, spinning: false, revealId: null, phase: 'idle' });
  const lastSpin = useRef(null);
  const latest = useRef(view);
  const busy = useRef(false);
  const timers = useRef([]);
  latest.current = view;

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  useEffect(() => {
    if (!view) return;
    const spin = view.spin;
    if (lastSpin.current === null) {
      // First load: show the wheel as it is now, no animation for an old spin.
      lastSpin.current = spin?.seq ?? 0;
      setShown((s) => ({ ...s, pool: view.pool }));
      return;
    }
    if (spin && spin.seq > lastSpin.current) {
      lastSpin.current = spin.seq;
      const before = spin.poolBefore ?? [];
      const i = Math.max(0, before.indexOf(spin.teamId));
      const n = Math.max(before.length, 1);
      const step = 360 / n;
      busy.current = true;
      timers.current.forEach(clearTimeout);
      setShown((s) => {
        const start = ((s.rotation % 360) + 360) % 360;
        const jitter = (Math.random() - 0.5) * step * 0.6;
        const land = (((-(i + 0.5) * step + jitter - start) % 360) + 360) % 360;
        return { pool: before, rotation: start, spinning: false, revealId: null, phase: 'spinning', target: start + 6 * 360 + land };
      });
      // Next frame: turn it on, so the browser animates from the start angle.
      timers.current = [
        setTimeout(() => setShown((s) => ({ ...s, rotation: s.target, spinning: true })), 40),
        setTimeout(() => setShown((s) => ({ ...s, spinning: false, revealId: spin.teamId, phase: 'reveal' })), SPIN_MS + 60),
        setTimeout(() => {
          busy.current = false;
          setShown((s) => ({ ...s, pool: latest.current?.pool ?? [], revealId: null, phase: 'idle', rotation: 0 }));
        }, SPIN_MS + 60 + REVEAL_MS),
      ];
      return;
    }
    // Pool chosen, undo, saved: show it now (or after the running spin).
    if (!busy.current) setShown((s) => ({ ...s, pool: view.pool, revealId: null, phase: 'idle' }));
  }, [view]);

  // While the wheel turns, the drawn team is not in the pairs yet.
  const drawn = view ? (shown.phase === 'spinning' ? view.drawn.slice(0, -1) : view.drawn) : [];
  return { ...shown, drawn };
}
