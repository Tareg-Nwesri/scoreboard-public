// Spin wheel for the team draw, drawn in the face-off look: team colours (red / blue / centre ink),
// white seams, a dark hub and an angled pointer at the top. Pure SVG, so it scales for phones and OBS.
import { useI18n } from '../i18n.js';
import { themeOf } from '../lib/theme.js';

export const SPIN_MS = 6000;

function colours(n, th) {
  const cycle = [th.a, th.b, th.c];
  const out = Array.from({ length: n }, (_, i) => cycle[i % 3]);
  if (n > 3 && n % 3 === 1) out[n - 1] = th.b; // never two of the same colour side by side
  return out;
}

function short(name, max) {
  const s = String(name ?? '');
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

// teams: [{ id, name }] in wheel order; rotation in degrees (clockwise); highlightId: the team just drawn.
export default function SpinWheel({ teams, rotation = 0, spinning = false, highlightId = null, event, size = 520, label }) {
  const { t } = useI18n();
  const th = themeOf(event);
  const n = teams.length;
  const step = n ? 360 / n : 360;
  const fill = colours(n, th);
  const R = 470;
  const arc = (i) => {
    const a0 = ((i * step - 90) * Math.PI) / 180;
    const a1 = (((i + 1) * step - 90) * Math.PI) / 180;
    const large = step > 180 ? 1 : 0;
    return `M0 0 L${R * Math.cos(a0)} ${R * Math.sin(a0)} A${R} ${R} 0 ${large} 1 ${R * Math.cos(a1)} ${R * Math.sin(a1)} Z`;
  };
  const maxChars = n > 16 ? 12 : n > 10 ? 15 : 18;
  return (
    <svg viewBox="-500 -540 1000 1040" width={size} height={typeof size === 'number' ? size * 1.04 : undefined} role="img" aria-label={label ?? t('draw.wheel')} style={{ display: 'block', overflow: 'visible' }}>
      <g style={{ transform: `rotate(${rotation}deg)`, transition: spinning ? `transform ${SPIN_MS}ms cubic-bezier(.12,.62,.1,1)` : 'none' }}>
        {n === 0 && <circle r={R} fill="#dfe2e7" />}
        {n === 1 && <circle r={R} fill={fill[0]} />}
        {n > 1 && teams.map((tm, i) => (
          <path key={tm.id} d={arc(i)} fill={fill[i]} stroke="#fff" strokeWidth="5" opacity={highlightId && highlightId !== tm.id ? 0.45 : 1} />
        ))}
        {teams.map((tm, i) => {
          const mid = n === 1 ? 0 : (i + 0.5) * step;
          const name = short(tm.name, maxChars);
          const fs = Math.max(20, Math.min(46, (0.5 * 2 * Math.PI * 300) / Math.max(n, 1), 330 / (Math.max(name.length, 4) * 0.56)));
          return (
            // Names on the left half are turned round so they read the right way up when the wheel stops.
            <g key={tm.id} transform={`rotate(${mid > 180 ? mid + 90 : mid - 90})`}>
              <text x={mid > 180 ? -440 : 440} y={0} textAnchor={mid > 180 ? 'start' : 'end'} dominantBaseline="central" fill="#fff" className="h" direction="ltr"
                style={{ direction: 'ltr', unicodeBidi: 'plaintext', fontSize: fs, fontWeight: 700, paintOrder: 'stroke', stroke: 'rgba(0,0,0,.18)', strokeWidth: 3 }}>{name}</text>
            </g>
          );
        })}
      </g>
      <circle r={R + 10} fill="none" stroke={th.c} strokeWidth="20" />
      <circle r={100} fill={th.c} stroke="#fff" strokeWidth="8" />
      <text x={0} y={0} textAnchor="middle" dominantBaseline="central" fill="#fff" className="h" style={{ fontSize: 46, fontWeight: 800 }}>{t('draw.hub')}</text>
      {/* Pointer: an angled tab at the top, like the scoreboard's ends. */}
      <polygon points="-44,-540 44,-540 30,-490 0,-430 -30,-490" fill={th.a} stroke="#fff" strokeWidth="6" strokeLinejoin="round" />
    </svg>
  );
}
