// Public page (/live/:slug) and the compact embed (/embed/:slug). Mobile first.
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { usePublic } from '../hooks/usePublic.js';
import { useI18n } from '../i18n.js';
import Clock, { remainingNow } from '../components/Clock.jsx';
import Logo from '../components/Logo.jsx';
import WinnerCard from '../components/WinnerCard.jsx';
import { formatNumber } from '../lib/format.js';
import { themeOf } from '../lib/theme.js';
import { useFollowOnAir } from '../hooks/useFollowOnAir.js';

export default function Public({ compact = false }) {
  const { slug } = useParams();
  useFollowOnAir(slug);
  const [params] = useSearchParams();
  const { live, match, viewers, error } = usePublic(slug, compact ? 'embed' : 'viewer');
  const { t, setLang } = useI18n();
  const lang = params.get('lang') ?? live?.event.language;
  useEffect(() => {
    if (lang) setLang(lang, { remember: false });
  }, [lang, setLang]);
  useEffect(() => {
    if (live) document.title = live.event.name;
  }, [live]);

  if (error) return <div style={{ padding: 24 }}>{t('app.notFound')}</div>;
  if (!live) return <div style={{ padding: 24 }} className="muted">{t('app.loading')}</div>;
  const ev = live.event;
  const d = ev.digits;
  const th = themeOf(ev);
  const isLive = match && ['running', 'paused', 'ko_pending', 'judging', 'on_screen'].includes(match.status);

  return (
    <div style={{ maxInlineSize: compact ? 'none' : 560, marginInline: 'auto', minBlockSize: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--bg)' }}>
      <style>{'@keyframes sb-pulse{0%,100%{opacity:1}50%{opacity:.3}}.sb-dot{animation:sb-pulse 1.6s ease-in-out infinite}'}</style>
      <header style={{ background: th.c, color: '#fff', padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 12 }}>
        {ev.logoUrl && <Logo url={ev.logoUrl} size={40} />}
        <div className="grow">
          <h1 className="h" style={{ margin: 0, fontSize: 21, lineHeight: 1.2 }}><bdi>{ev.name}</bdi></h1>
          {match && <div style={{ fontSize: 13, color: 'var(--muted-2)' }}>{t('public.round', { round: match.round ?? '', n: formatNumber(match.orderNo, d) }).replace(/^ · /, '')}</div>}
        </div>
        {isLive && (
          <div className="h" style={{ display: 'flex', alignItems: 'center', gap: 6, background: th.a, padding: '4px 8px', fontSize: 15 }}>
            <span className="sb-dot" style={{ inlineSize: 8, blockSize: 8, borderRadius: '50%', background: '#fff' }} />
            {t('public.live')}
          </div>
        )}
      </header>

      {!match && <p className="muted" style={{ padding: 16 }}>{t('public.nothing')}</p>}
      {match && <Scoreboard match={match} ev={ev} th={th} compact={compact} />}

      {match && !compact && match.byCriterion?.length > 0 && match.byCriterion[0].a != null && (
        <section className="card" style={{ margin: '20px 16px 0' }}>
          <h2 className="h" style={{ margin: '0 0 12px', fontSize: 20, fontWeight: 700 }}>{t('public.byCriterion')}</h2>
          {match.byCriterion.map((c) => {
            const sum = c.a + c.b || 1;
            return (
              <div key={c.id} style={{ marginBlockEnd: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, fontWeight: 600, marginBlockEnd: 4 }}>
                  <span style={{ color: 'var(--red-ink)' }}>{formatNumber(c.a, d)}</span><bdi>{c.name}</bdi><span style={{ color: 'var(--blue-ink)' }}>{formatNumber(c.b, d)}</span>
                </div>
                <div style={{ display: 'flex', blockSize: 10, gap: 2, background: 'var(--line)' }}>
                  <div style={{ inlineSize: `${(c.a / sum) * 100}%`, background: th.a }} />
                  <div style={{ inlineSize: `${(c.b / sum) * 100}%`, background: th.b }} />
                </div>
              </div>
            );
          })}
        </section>
      )}

      {!compact && live.upcoming.length > 0 && (
        <section className="card" style={{ margin: '16px 16px 0' }}>
          <h2 className="h" style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 700 }}>{t('public.next')}</h2>
          {live.upcoming.map((m) => (
            <div key={m.matchId} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderBlockStart: '1px solid var(--line)' }}>
              <span className="h" style={{ color: 'var(--muted)', inlineSize: 40 }}>{t('public.matchCode', { n: formatNumber(m.orderNo, d) })}</span>
              <span className="grow" style={{ fontWeight: 600 }}><bdi>{m.teamA?.name}</bdi> {t('app.vs')} <bdi>{m.teamB?.name}</bdi></span>
              {m.round && <span className="small muted"><bdi>{m.round}</bdi></span>}
            </div>
          ))}
        </section>
      )}

      {!compact && live.results.length > 0 && (
        <section className="card" style={{ margin: '16px 16px 0' }}>
          <h2 className="h" style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 700 }}>{t('public.results')}</h2>
          {live.results.map((r) => {
            const aWon = r.winnerTeamId === r.teamA.id;
            const w = aWon ? r.teamA : r.teamB;
            const l = aWon ? r.teamB : r.teamA;
            return (
              <div key={r.matchId} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderBlockStart: '1px solid var(--line)', fontSize: 15 }}>
                <span className="grow">
                  {r.winnerTeamId ? <><b><bdi>{w.name}</bdi></b> {t('public.beat')} <bdi>{l.name}</bdi></> : <><bdi>{r.teamA.name}</bdi> {t('public.drew')} <bdi>{r.teamB.name}</bdi></>}
                  {r.teamA.total != null && <span className="muted small"> ({formatNumber(w.total, d)}–{formatNumber(l.total, d)})</span>}
                </span>
                <span className="h" style={{ background: r.winMethod === 'ko' ? th.a : 'var(--ink)', color: '#fff', padding: '2px 8px', fontSize: 14, fontWeight: 700 }}>{r.winnerTeamId ? t(`win.${r.winMethod ?? 'points'}`) : t('win.draw')}</span>
              </div>
            );
          })}
        </section>
      )}

      <footer style={{ marginBlockStart: 'auto', padding: '20px 16px', textAlign: 'center', fontSize: 13, color: 'var(--muted)' }}>
        {viewers && ev.showViewerCount && <div style={{ marginBlockEnd: 4 }}>{t('public.watching', { n: formatNumber(viewers.viewers, d) })}</div>}
        {!compact && <div style={{ marginBlockEnd: 6 }}><Link to={`/board/${ev.slug}`} style={{ fontWeight: 700 }}>{t('board.seeBoard')}</Link></div>}
        {!compact && t('public.auto')}
      </footer>
    </div>
  );
}

function Scoreboard({ match, ev, th, compact }) {
  const { t } = useI18n();
  const d = ev.digits;
  const total = (tm) => (tm.total == null ? (tm.cardsWon != null ? t('public.cardsWon', { n: formatNumber(tm.cardsWon, d) }) : '–') : formatNumber(tm.total, d));
  const row = (tm, color, first) => (
    <div style={{ background: color, color: '#fff', padding: first ? '18px 18px 34px' : '34px 18px 18px', marginBlockStart: first ? 0 : -18, clipPath: first ? 'polygon(0 0,100% 0,100% 100%,0 82%)' : 'polygon(0 0,100% 18%,100% 100%,0 100%)', display: 'flex', alignItems: 'center', gap: 12 }}>
      <Logo url={tm.logoUrl} text={tm.shortName} size={56} color={color} />
      <div className="h grow" style={{ fontSize: compact ? 24 : 30, lineHeight: 1.1 }}><bdi>{tm.name}</bdi></div>
      <div className="num" style={{ fontSize: tm.total == null && tm.cardsWon != null ? 28 : compact ? 64 : 88, lineHeight: 1 }}>{total(tm)}</div>
    </div>
  );
  return (
    <>
      <div style={{ position: 'relative', margin: '16px 16px 0' }}>
        {row(match.teamA, th.a, true)}
        {row(match.teamB, th.b, false)}
        <div style={{ position: 'absolute', insetInlineStart: '50%', insetBlockStart: '50%', transform: 'translate(50%,-50%)', background: th.c, color: '#fff', padding: '6px 16px', textAlign: 'center', boxShadow: '0 4px 12px rgba(0,0,0,.25)' }} className="center-chip">
          <Clock timer={match.timer} offset={match._offset} digits={d} style={{ fontSize: 34, display: 'block', lineHeight: 1.1 }} />
          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted-2)' }}>{match.koPending ? t('public.koReview') : t(`status.${match.status}`)}</div>
        </div>
      </div>
      {!compact && <TimerBar timer={match.timer} offset={match._offset} th={th} />}
      <style>{"[dir=ltr] .center-chip{transform:translate(-50%,-50%)!important}"}</style>
      {match.teamA.total == null && match.teamA.cardsWon == null && match.status !== 'finished' && (
        <div className="small muted" style={{ margin: '8px 16px 0' }}>{t('public.hidden')}</div>
      )}
      {match.status === 'finished' && (
        <div style={{ margin: '12px 16px 0' }}><WinnerCard match={match} event={ev} compact /></div>
      )}
      {!compact && match.refereeCount > 1 && (
        <div className="small muted" style={{ margin: '6px 16px 0' }}>{t(`modes.${match.combineMethod}`)} · {t('public.referees', { n: formatNumber(match.refereeCount, d) })}</div>
      )}
    </>
  );
}

// Thin bar under the board that drains with the match clock.
function TimerBar({ timer, offset, th }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (timer?.startedAt == null) return undefined;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [timer]);
  if (!timer?.lengthMs) return null;
  const left = Math.min(1, remainingNow(timer, offset) / timer.lengthMs);
  return (
    <div style={{ margin: '0 16px', blockSize: 6, background: '#dfe2e7', display: 'flex', justifyContent: 'flex-end' }} aria-hidden="true">
      <div style={{ inlineSize: `${left * 100}%`, background: th.c, transition: 'inline-size 1s linear' }} />
    </div>
  );
}
