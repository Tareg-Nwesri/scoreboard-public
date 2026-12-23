// The fights the draw has made so far: red (first drawn) against blue (second), face-off style.
import { useI18n } from '../i18n.js';
import { themeOf } from '../lib/theme.js';
import { formatNumber } from '../lib/format.js';

export default function DrawPairs({ drawn, teams, event, big = false, revealId = null, startNo = 1 }) {
  const { t, lang } = useI18n();
  const th = themeOf(event);
  const rtl = lang === 'ar';
  const d = event?.digits;
  const pairs = [];
  for (let i = 0; i < drawn.length; i += 2) pairs.push([drawn[i], drawn[i + 1] ?? null]);
  const fs = big ? 30 : 18;
  const h = big ? 64 : 44;
  const name = (id) => teams[id]?.name ?? '';
  const side = (id, colour, first) => (
    <div className={id === revealId ? 'draw-pop' : undefined} style={{
      flex: 1, minInlineSize: 0, background: id ? colour : big ? 'rgba(255,255,255,.85)' : '#e9ebef', color: id ? '#fff' : 'var(--muted)', blockSize: h,
      display: 'flex', alignItems: 'center', justifyContent: first ? 'flex-end' : 'flex-start', padding: `0 ${big ? 22 : 12}px`,
      clipPath: (first === rtl) ? `polygon(0 0,100% 0,calc(100% - ${big ? 18 : 12}px) 100%,0 100%)` : `polygon(0 0,100% 0,100% 100%,${big ? 18 : 12}px 100%)`,
      fontSize: fs, whiteSpace: 'nowrap', overflow: 'hidden',
    }}>
      <span className="h" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}><bdi>{id ? name(id) : t('draw.waiting')}</bdi></span>
    </div>
  );
  if (pairs.length === 0) return <div className="muted" style={{ fontSize: big ? 26 : 15, color: big ? '#fff' : undefined }}>{t('draw.noPairs')}</div>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: big ? 12 : 8 }}>
      <style>{'@keyframes draw-pop{0%{transform:scale(.6);opacity:0}60%{transform:scale(1.06);opacity:1}100%{transform:scale(1)}}.draw-pop{animation:draw-pop .5s ease-out both}'}</style>
      {pairs.map(([a, b], i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 0 }}>
          <span className="h" style={{ inlineSize: big ? 64 : 40, color: big ? '#fff' : 'var(--muted)', fontSize: big ? 24 : 14, textShadow: big ? '0 2px 6px rgba(0,0,0,.6)' : undefined }}>{t('public.matchCode', { n: formatNumber(startNo + i, d) })}</span>
          {side(a, th.a, true)}
          <span className="h" style={{ background: th.c, color: '#fff', blockSize: h, display: 'flex', alignItems: 'center', padding: `0 ${big ? 16 : 10}px`, fontSize: big ? 22 : 14 }}>{t('app.vs')}</span>
          {side(b, th.b, false)}
        </div>
      ))}
    </div>
  );
}
