// Public leaderboard (/board/:slug) and its OBS version (/overlay/:slug/board, transparent).
// ?day=<id> opens a saved day; ?top=N limits the OBS list (default: every team); ?lang=en overrides the language.
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useLeaderboard, dayTitle, dayDate } from '../hooks/useLeaderboard.js';
import { useI18n } from '../i18n.js';
import Logo from '../components/Logo.jsx';
import LeaderboardTable from '../components/LeaderboardTable.jsx';
import { themeOf } from '../lib/theme.js';
import { useFollowOnAir } from '../hooks/useFollowOnAir.js';

export default function Board({ obs = false }) {
  const { slug } = useParams();
  useFollowOnAir(slug);
  const [params, setParams] = useSearchParams();
  const dayId = params.get('day') ? Number(params.get('day')) : null;
  const { data, error } = useLeaderboard(slug, dayId);
  const { t, lang, setLang } = useI18n();
  const wantLang = params.get('lang') ?? data?.event.language;
  useEffect(() => {
    if (wantLang) setLang(wantLang, { remember: false });
  }, [wantLang, setLang]);
  useEffect(() => {
    if (data) document.title = `${t('board.title')} · ${data.event.name}`;
  }, [data, t]);
  if (obs) return <ObsBoard data={data} top={Number(params.get('top')) || null} />;

  if (error) return <div style={{ padding: 24 }}>{t('app.notFound')}</div>;
  if (!data) return <div style={{ padding: 24 }} className="muted">{t('app.loading')}</div>;
  const ev = data.event;
  const th = themeOf(ev);
  const isToday = data.day.closedAt == null;
  const anyPlayed = data.rows.some((r) => r.played > 0 || r.manual);
  const pick = (id) => setParams(id ? { day: String(id) } : {});

  return (
    <div style={{ maxInlineSize: 760, marginInline: 'auto', minBlockSize: '100vh', display: 'flex', flexDirection: 'column' }}>
      <style>{'@keyframes sb-pulse{0%,100%{opacity:1}50%{opacity:.3}}.sb-dot{animation:sb-pulse 1.6s ease-in-out infinite}'}</style>
      <header style={{ background: th.c, color: '#fff', padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 12 }}>
        {ev.logoUrl && <Logo url={ev.logoUrl} size={40} />}
        <div className="grow">
          <h1 className="h" style={{ margin: 0, fontSize: 21, lineHeight: 1.2 }}><bdi>{ev.name}</bdi></h1>
          <div style={{ fontSize: 13, color: 'var(--muted-2)' }}>{t('board.title')} · {dayTitle(data.day, t, lang)}</div>
        </div>
        {isToday && (
          <div className="h" style={{ display: 'flex', alignItems: 'center', gap: 6, background: th.a, padding: '4px 8px', fontSize: 15 }}>
            <span className="sb-dot" style={{ inlineSize: 8, blockSize: 8, borderRadius: '50%', background: '#fff' }} />
            {t('board.live')}
          </div>
        )}
      </header>

      {data.days.length > 1 && (
        <nav aria-label={t('board.days')} style={{ display: 'flex', gap: 6, overflowX: 'auto', padding: '12px 16px 0' }}>
          {data.days.map((d) => {
            const on = d.id === data.day.id;
            return (
              <button key={d.id} type="button" aria-pressed={on} onClick={() => pick(d.closedAt == null ? null : d.id)} className={on ? 'btn' : 'btn-ghost'} style={{ whiteSpace: 'nowrap', flex: 'none' }}>
                {d.closedAt == null ? t('board.today') : dayTitle(d, t, lang)}
              </button>
            );
          })}
        </nav>
      )}

      <main style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
          <h2 className="h" style={{ margin: 0, fontSize: 24 }}>{dayTitle(data.day, t, lang)}</h2>
          <span className="small muted">{isToday ? t('board.since', { time: dayDate(data.day.startedAt, lang) }) : `${dayDate(data.day.startedAt, lang)} – ${dayDate(data.day.closedAt, lang)}`}</span>
        </div>
        {data.rows.length === 0 ? <div className="card muted">{t('board.empty')}</div> : <LeaderboardTable rows={data.rows} digits={ev.digits} size={window.innerWidth < 560 ? 'compact' : 'page'} />}
        {isToday && !anyPlayed && data.rows.length > 0 && <div className="small muted">{t('board.noMatches')}</div>}
      </main>

      <footer style={{ marginBlockStart: 'auto', padding: '20px 16px', textAlign: 'center', fontSize: 13, color: 'var(--muted)' }}>
        <Link to={`/live/${ev.slug}`} style={{ fontWeight: 600 }}>{t('nav.live')}</Link>
        <div style={{ marginBlockStart: 6 }}>{t('public.auto')}</div>
      </footer>
    </div>
  );
}

// OBS: drawn for a 1280-wide screen and scaled, like the match overlay.
function ObsBoard({ data, top }) {
  const { t, lang } = useI18n();
  const [scale, setScale] = useState(() => window.innerWidth / 1280);
  useEffect(() => {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    document.body.style.overflow = 'hidden';
    document.body.style.cursor = 'none';
    const onResize = () => setScale(window.innerWidth / 1280);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  if (!data) return null;
  return (
    <div style={{ position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ transform: `scale(${scale})` }}>
        <LeaderboardPanel data={data} top={top} t={t} lang={lang} />
      </div>
    </div>
  );
}

// The leaderboard as drawn on OBS (860 wide at mockup size, 1220 with two columns). Also used by the
// match overlay's full-screen view, where `stagger` makes the rows slide in one after another.
// Every team is shown (unless `top` limits it): up to 8 in one column, more in two columns, with
// rows made shorter so the whole list fits a 1280x720 screen.
const ONE_COLUMN_MAX = 8;
const ROWS_SPACE = 590; // height left for rows under the title bars, at mockup size
export function LeaderboardPanel({ data, top = null, t, lang, stagger = false }) {
  const th = themeOf(data.event);
  const rows = top ? data.rows.slice(0, top) : data.rows;
  const two = rows.length > ONE_COLUMN_MAX;
  const perCol = two ? Math.ceil(rows.length / 2) : rows.length;
  const rowHeight = two ? Math.max(30, Math.min(56, Math.floor(ROWS_SPACE / perCol) - 6)) : null;
  const table = (list, offset = 0) => (
    <LeaderboardTable rows={list} digits={data.event.digits} size="obs" stagger={stagger} dense={two} rowHeight={rowHeight} offset={offset} />
  );
  return (
    <div style={{ inlineSize: two ? 1220 : 860, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div className="ov-title" style={{ background: th.c, color: '#fff', padding: '8px 30px 10px', clipPath: 'polygon(12px 0,calc(100% - 12px) 0,100% 100%,0 100%)', textAlign: 'center' }}>
        <h1 className="h" style={{ margin: 0, fontSize: 24, lineHeight: 1.3 }}><bdi>{data.event.name}</bdi></h1>
      </div>
      <div className="ov-lb-head" style={{ alignSelf: 'stretch', background: th.a, color: '#fff', padding: '10px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span className="h" style={{ fontSize: 26 }}>{dayTitle(data.day, t, lang)}</span>
        <span style={{ fontWeight: 700, fontSize: 15, opacity: 0.9 }}>{t('board.title')}</span>
      </div>
      {two ? (
        <div style={{ alignSelf: 'stretch', marginBlockStart: 6, display: 'flex', gap: 16, alignItems: 'flex-start' }}>
          <div style={{ flex: 1, minInlineSize: 0 }}>{table(rows.slice(0, perCol))}</div>
          <div style={{ flex: 1, minInlineSize: 0 }}>{table(rows.slice(perCol), perCol)}</div>
        </div>
      ) : (
        <div style={{ alignSelf: 'stretch', marginBlockStart: 6 }}>{table(rows)}</div>
      )}
    </div>
  );
}
