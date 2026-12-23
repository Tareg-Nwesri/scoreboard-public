// Live control: the on-screen match, timer, KO decision, referee cards, finish, next matches.
// The admin uses it at /admin; the operator gets the same page at /op (no setup menus).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { get, post, put } from '../../lib/api.js';
import { sendAction } from '../../lib/actions.js';
import { useMatch } from '../../hooks/useMatch.js';
import { useToast } from '../../hooks/useToast.js';
import { useI18n } from '../../i18n.js';
import { formatClock, formatNumber, formatTime } from '../../lib/format.js';
import { themeOf } from '../../lib/theme.js';
import { toBoard } from '../../lib/board.js';
import Clock from '../../components/Clock.jsx';
import Logo from '../../components/Logo.jsx';

export default function LiveControl(props) {
  const ctx = useOutletContext() ?? {};
  const { event, socket, role, reloadEvent, dock } = { ...ctx, ...props };
  const { t } = useI18n();
  if (!event) return <p className="muted">{t('app.loading')}</p>;
  return <Live event={event} socket={socket} role={role} reloadEvent={reloadEvent} dock={!!dock} />;
}

function Live({ event, socket, role, reloadEvent, dock }) {
  const { t, lang } = useI18n();
  const [matches, setMatches] = useState([]);
  const [viewers, setViewers] = useState(null);
  const [online, setOnline] = useState([]);
  const [log, setLog] = useState([]);
  const [modal, setModal] = useState(null);
  const [needForce, setNeedForce] = useState(null);
  const [toast, showToast] = useToast();
  const isAdmin = role === 'admin';
  // A referee allowed to run fights decides KO, ties and corrections like the admin; OBS stays with the admin/operator.
  const isRunner = role === 'runner';
  const canDecide = isAdmin || isRunner;
  const d = event.digits;
  const th = themeOf(event);
  const onScreenId = event.onScreenMatchId;
  const [state, apply] = useMatch(socket, onScreenId);

  const loadMatches = useCallback(() => get(`/events/${event.id}/matches`).then(setMatches).catch(() => {}), [event.id]);
  useEffect(() => {
    loadMatches();
  }, [loadMatches, onScreenId, state?.status]);

  useEffect(() => {
    if (!socket) return undefined;
    const onViewers = (v) => setViewers(v);
    const onPresence = (ids) => setOnline(ids);
    socket.on('viewers:count', onViewers);
    socket.on('staff:presence', onPresence);
    socket.joinRoom(`event:${event.id}:staff`, {}, (ack) => {
      if (ack?.ok) {
        setViewers(ack.viewers);
        setOnline(ack.online ?? []);
      }
    });
    return () => {
      socket.off('viewers:count', onViewers);
      socket.off('staff:presence', onPresence);
    };
  }, [socket, event.id]);

  // Activity: reload the match history (throttled) whenever the version changes.
  const histTimer = useRef(null);
  useEffect(() => {
    if (!state) return setLog([]);
    clearTimeout(histTimer.current);
    histTimer.current = setTimeout(() => get(`/matches/${state.id}/history`).then((h) => setLog(h.slice(0, 8))).catch(() => {}), 400);
    return () => clearTimeout(histTimer.current);
  }, [state?.id, state?.version]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = useCallback(async (name, payload = {}, matchId = onScreenId) => {
    const ack = await sendAction(socket, name, { matchId, ...payload });
    if (ack?.ok) {
      apply(ack.match);
      setNeedForce(null);
    } else {
      if (ack?.error?.code === 'CARDS_INCOMPLETE') setNeedForce(ack.error.details?.referees ?? '');
      showToast(ack?.error?.message ?? t(`errors.${ack?.error?.code ?? 'INTERNAL'}`));
    }
    return ack;
  }, [socket, onScreenId, apply, showToast, t]);

  // One way to take the scoreboard off OBS: Off on the "shows" switch (every overlay source clears;
  // match, timer and scores carry on). Any other choice brings it back. A layout left 'hidden' by
  // an older version counts as off too.
  const offScreen = (event.fullView ?? 'auto') === 'off' || event.overlayLayout === 'hidden';

  const show = async (m) => {
    const ack = await act('match:show', {}, m.id);
    if (ack?.ok) reloadEvent?.();
  };

  // Space bar starts and pauses (not while typing).
  useEffect(() => {
    const onKey = (e) => {
      if (e.code !== 'Space' || e.repeat || ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(document.activeElement?.tagName)) return;
      if (!state) return;
      e.preventDefault();
      if (state.status === 'running') act('timer:pause');
      else if (['on_screen', 'paused'].includes(state.status)) act('timer:start');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state, act]);

  const setFullView = useCallback(async (fullView) => {
    try {
      await put(`/events/${event.id}/full-view`, { fullView });
      // Bring back a layout an older version left on 'hidden'.
      if (fullView !== 'off' && event.overlayLayout === 'hidden') await put(`/events/${event.id}/overlay`, { overlayLayout: 'full' });
      reloadEvent?.();
    } catch (e) {
      showToast(t(`errors.${e.code}`));
    }
  }, [event.id, event.overlayLayout, reloadEvent, showToast, t]);

  // L shows / hides the leaderboard on the full-screen overlay (not while typing).
  useEffect(() => {
    const onKey = (e) => {
      if (e.code !== 'KeyL' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      e.preventDefault();
      setFullView((event.fullView ?? 'auto') === 'leaderboard' ? 'auto' : 'leaderboard');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [event.fullView, setFullView]);

  const setLayout = async (overlayLayout) => {
    try {
      await put(`/events/${event.id}/overlay`, { overlayLayout });
      reloadEvent?.();
    } catch (e) {
      showToast(t(`errors.${e.code}`));
    }
  };

  const teamsById = useMemo(() => Object.fromEntries((event.teams ?? []).map((x) => [x.id, x])), [event.teams]);
  const upcoming = matches.filter((m) => m.status === 'scheduled' || (m.status === 'on_screen' && m.id !== onScreenId));
  const board = toBoard(state);
  const base = location.origin;
  const isLive = state && ['running', 'paused', 'ko_pending', 'judging'].includes(state.status);

  // The on-air switches (what OBS shows) work with or without a match (e.g. leaderboard between
  // matches). Admin and operator have them on top; a referee running fights from the pad has them
  // below the fight steps.
  const onAirCard = (
    <section className="card stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0, fontSize: 16 }}>{t('live.onAir')}</h2>
        <div role="group" style={{ display: 'flex', flexWrap: 'wrap', border: '1px solid var(--ink)' }}>
          {['full', 'bar'].map((l) => (
            <button key={l} type="button" aria-pressed={event.overlayLayout === l} onClick={() => setLayout(l)} style={{ border: 0, background: event.overlayLayout === l ? 'var(--ink)' : '#fff', color: event.overlayLayout === l ? '#fff' : 'var(--ink)' }}>{t(`live.layout.${l}`)}</button>
          ))}
        </div>
      </div>
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <span className="small" style={{ fontWeight: 600 }}>{t('live.fullView.title')}</span>
        <div role="group" aria-label={t('live.fullView.title')} style={{ display: 'flex', flexWrap: 'wrap', border: '1px solid var(--ink)' }}>
          {['auto', 'match', 'leaderboard', 'off'].map((v) => {
            const on = v === 'off' ? offScreen : !offScreen && (event.fullView ?? 'auto') === v;
            const bg = on ? (v === 'off' ? 'var(--red)' : 'var(--ink)') : '#fff';
            return <button key={v} type="button" aria-pressed={on} onClick={() => setFullView(v)} style={{ border: 0, background: bg, color: on ? '#fff' : 'var(--ink)' }}>{t(`live.fullView.${v}`)}</button>;
          })}
        </div>
      </div>
      {offScreen
        ? <div className="small" style={{ fontWeight: 600, color: 'var(--red-ink)' }}>{t('live.fullView.offNote')}</div>
        : <details className="small muted"><summary style={{ cursor: 'pointer' }}>{t('live.fullView.how')}</summary>{t('live.fullView.hint')}</details>}
      {!state && <div className="small" style={{ fontWeight: 600 }}>{t('live.noMatchBoard')}</div>}
      <MiniBoard board={board} th={th} d={d} lang={lang} dim={offScreen} />
      <div className="small muted">{offScreen ? t('live.hiddenNote') : t('live.onObs', { layout: t(`live.layout.${event.overlayLayout ?? 'full'}`) })}</div>
    </section>
  );

  return (
    <div className={dock ? 'live-dock' : undefined} style={{ display: 'flex', flexWrap: 'wrap', gap: dock ? 10 : 20 }}>
      <main style={{ flex: '999 1 620px', minInlineSize: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 12 }}>
          <h1 className="h" style={{ margin: 0, fontSize: 28 }}>
            {state ? <>{t('referee.title', { n: formatNumber(state.orderNo, d) }).split('·')[0]}{state.round && <> · <bdi>{state.round}</bdi></>}</> : t('nav.live')}
          </h1>
          {state && !isRunner && <span className="small muted">{t(`modes.${state.scorerMode}`)}{state.scorerMode === 'separate' && ` · ${t(`modes.${state.combineMethod}`)}`} · <b>{t(`status.${state.status}`)}</b></span>}
        </div>

        {/* The runner has no on-air card, so name the two teams here. */}
        {isRunner && state && (
          <div className="h" style={{ fontSize: 20, marginBlockStart: -8 }}>
            <bdi style={{ color: 'var(--red-ink)' }}>{state.teamA.name}</bdi> {t('app.vs')} <bdi style={{ color: 'var(--blue-ink)' }}>{state.teamB.name}</bdi>
          </div>
        )}

        {!state && !isRunner && <div className="card muted">{t('live.noMatch')}</div>}

        {/* Runner, step 1: with no fight going on, choosing the next two teams comes first. */}
        {isRunner && !isLive && state?.status !== 'on_screen' && (
          <NewFight event={event} step onCreated={async (m) => { await loadMatches(); await show(m); }} />
        )}

        {!isRunner && onAirCard}

        {state?.status === 'ko_pending' && (
          <section role="alert" style={{ background: 'var(--ink)', color: '#fff', padding: 16, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
            <Logo url={teamsById[state.koPendingTeamId]?.logoUrl} text={teamsById[state.koPendingTeamId]?.shortName} size={56} />
            <div className="grow" style={{ minInlineSize: 220 }}>
              <div className="h" style={{ fontSize: 21 }}>{t('live.koTitle', { team: '⁨' + (teamsById[state.koPendingTeamId]?.name ?? '') + '⁩' })}</div>
              <div className="small" style={{ color: 'var(--muted-2)' }}>{canDecide ? t('live.koSub') : t('live.koAdminOnly')}</div>
            </div>
            {canDecide && <button type="button" className="btn-red" onClick={() => act('ko:confirm')}>{t('live.koYes', { team: '⁨' + (teamsById[state.koPendingTeamId]?.name ?? '') + '⁩' })}</button>}
            {canDecide && <button type="button" onClick={() => act('ko:reject')} style={{ border: '1px solid #fff', background: 'transparent', color: '#fff' }}>{t('live.koNo')}</button>}
          </section>
        )}

        {state?.status === 'finished' && (
          <section role="status" className="card" style={{ border: `2px solid ${state.winnerTeamId === state.teamA.id ? th.a : th.b}`, fontWeight: 600 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span>{state.winnerTeamId ? t('live.winner', { team: '⁨' + teamsById[state.winnerTeamId]?.name + '⁩', method: t(`win.${state.winMethod}`) }) : t('live.drawDone')}</span>
              {canDecide && <button type="button" className="btn-ghost btn-sm" onClick={() => confirm(t('live.reopenQ')) && act('match:reopen')}>{t('live.reopen')}</button>}
            </div>
          </section>
        )}

        {state && isRunner && ['on_screen', 'running', 'paused'].includes(state.status) && <RunnerClock state={state} act={act} d={d} />}

        {state && !isRunner && (
          <section className="card live-timer" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
            <Clock className="live-clock" timer={state.timer} offset={state._offset} digits={d} style={{ fontSize: 56, lineHeight: 1, marginInlineEnd: 8 }} warnColor="var(--red)" />
            {state.status === 'running' ? (
              <button type="button" onClick={() => act('timer:pause')} style={{ border: 0, background: 'var(--muted)', color: '#fff', minInlineSize: 120 }}>{t('live.pause')}</button>
            ) : (
              <button type="button" disabled={!['on_screen', 'paused'].includes(state.status)} onClick={() => act('timer:start')} className="btn-ok" style={{ minInlineSize: 120 }}>{state.status === 'paused' ? t('live.resume') : t('live.start')}</button>
            )}
            <button type="button" className="btn-ghost" disabled={!['on_screen', 'paused', 'running'].includes(state.status)} onClick={() => act('timer:adjust', { deltaMs: -10000 })}>{t('live.minus10')}</button>
            <button type="button" className="btn-ghost" disabled={!['on_screen', 'paused', 'running'].includes(state.status)} onClick={() => act('timer:adjust', { deltaMs: 10000 })}>{t('live.plus10')}</button>
            <button type="button" className="btn-ghost" disabled={!['on_screen', 'paused'].includes(state.status)} onClick={() => act('timer:reset')}>{t('live.resetTo', { time: formatClock(state.timer?.lengthMs ?? 0, d) })}</button>
            <button type="button" className="btn-ghost" disabled={!['running', 'paused'].includes(state.status)} onClick={() => act('match:end')}>{t('live.end')}</button>
            <span className="small muted live-hint" style={{ marginInlineStart: 'auto' }}>{t('live.spaceHint')}</span>
          </section>
        )}

        {/* For the runner the result comes first, the referees' cards below it as the check. */}
        {isRunner && state?.status === 'judging' && <h2 className="h" style={{ margin: '0 0 -8px', fontSize: 20 }}>{t('fight.step3')}</h2>}
        {isRunner && state?.status === 'judging' && <FinishBox state={state} isAdmin={canDecide} act={act} needForce={needForce} d={d} />}

        {state && <CardsTable state={state} online={online} isAdmin={canDecide} d={d} th={th} onCorrect={(c) => setModal(c)} />}

        {!isRunner && state?.status === 'judging' && <FinishBox state={state} isAdmin={canDecide} act={act} needForce={needForce} d={d} />}

        {isRunner && onAirCard}
      </main>

      <aside style={{ flex: '1 1 300px', minInlineSize: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
        {!isAdmin && !isRunner && !dock && <NewFight event={event} disabled={!!isLive} onCreated={async (m) => { await loadMatches(); await show(m); }} />}
        <section className="card">
          <h2 style={{ margin: '0 0 8px', fontSize: 16 }}>{t('live.next')}</h2>
          {upcoming.length === 0 && <div className="small muted">{t('app.none')}</div>}
          {upcoming.slice(0, 8).map((m) => (
            <div key={m.id} style={{ display: 'flex', gap: 10, padding: '10px 0', borderBlockStart: '1px solid var(--line)', alignItems: 'center' }}>
              <span className="h" style={{ color: 'var(--muted)', inlineSize: 34 }}>{t('public.matchCode', { n: formatNumber(m.orderNo, d) })}</span>
              <span className="grow" style={{ fontSize: 15 }}><bdi>{teamsById[m.teamAId]?.name}</bdi> {t('app.vs')} <bdi>{teamsById[m.teamBId]?.name}</bdi></span>
              <button type="button" className="btn-sm btn-ghost" disabled={!!isLive} onClick={() => show(m)}>{t('matches.show')}</button>
            </div>
          ))}
          {state?.status === 'on_screen' && <button type="button" className="btn-ghost" style={{ inlineSize: '100%', marginBlockStart: 8 }} onClick={() => act('match:hide').then(() => reloadEvent?.())}>{t('live.hide')}</button>}
        </section>

        {!dock && <section className="card">
          <h2 style={{ margin: '0 0 8px', fontSize: 16 }}>{t('live.activity')}</h2>
          {log.map((e) => (
            <div key={e.id} style={{ display: 'flex', gap: 10, padding: '8px 0', borderBlockStart: '1px solid var(--line)', fontSize: 14, opacity: e.reversed ? 0.5 : 1 }}>
              <span className="muted" dir="ltr">{formatTime(e.createdAt, lang)}</span>
              <span><bdi>{e.actorName === 'admin' ? t('history.admin') : e.actorName === 'system' ? t('history.system') : e.actorName}</bdi> {describe(e, t, teamsById)}</span>
            </div>
          ))}
          {isAdmin && state && <Link to={`/admin/history/${state.id}`} style={{ display: 'inline-block', marginBlockStart: 8, fontWeight: 600, textDecoration: 'none' }}>{t('live.fullHistory')}</Link>}
        </section>}

        {!dock && !isRunner && viewers && (
          <section className="card small">{t('live.viewers', { n: viewers.viewers, peak: viewers.peak ?? event.peakViewers ?? 0, o: viewers.overlays })}</section>
        )}

        {!dock && !isRunner && <section className="card small stack" style={{ gap: 6 }}>
          <h2 style={{ margin: 0, fontSize: 16 }}>{t('live.links')}</h2>
          <CopyLink label={t('live.overlayAuto')} url={`${base}/overlay/${event.slug}`} />
          <CopyLink label={t('live.overlayFull')} url={`${base}/overlay/${event.slug}?layout=full`} />
          <CopyLink label={t('live.overlayBar')} url={`${base}/overlay/${event.slug}?layout=bar`} />
          <CopyLink label={t('live.publicPage')} url={`${base}/live/${event.slug}`} />
          <CopyLink label={t('live.embed')} url={`<iframe src="${base}/embed/${event.slug}" width="420" height="360" style="border:0"></iframe>`} />
          {isAdmin && <>
            <CopyLink label={t('live.dockLink')} url={`${base}/admin/dock`} strong />
            <div className="muted" style={{ fontSize: 13 }}>{t('live.dockHelp')}</div>
          </>}
        </section>}
      </aside>

      {modal && <CorrectModal state={state} cell={modal} onClose={() => setModal(null)} act={act} />}
      {toast && <div className="toast" role="alert">{toast}</div>}
    </div>
  );
}

export function describe(e, t, teamsById) {
  const cell = e.payload?.cells?.[0];
  const team = cell ? teamsById[cell.teamId]?.name : null;
  const pts = cell ? (e.kind === 'add' ? (e.payload.delta > 0 ? `+${e.payload.delta}` : e.payload.delta) : cell.new) : '';
  if (e.kind === 'undo' && e.payload?.reopen) return t('kinds.reopen');
  if (e.kind === 'cancel' && e.payload?.abort) return t('kinds.abort');
  let text = t(`kinds.${e.kind}`, { pts });
  if (team && ['set', 'add', 'correct'].includes(e.kind)) text += ` · ${team}`;
  if (e.kind === 'ko_call' && e.payload?.teamId) text += ` · ${teamsById[e.payload.teamId]?.name ?? ''}`;
  if (e.kind === 'correct' && e.payload?.reason) text += ` (${e.payload.reason})`;
  return text;
}

function MiniBoard({ board, th, d, lang, dim }) {
  if (!board) return null;
  const rtl = lang === 'ar';
  const total = (tm) => formatNumber(tm.total ?? tm.cardsWon, d);
  return (
    <div className="mini-board" style={{ display: 'flex', blockSize: 76, opacity: dim ? 0.3 : 1 }}>
      <div className="h mini-team" style={{ flex: 1, background: th.a, color: '#fff', clipPath: rtl ? 'polygon(0 0,100% 0,100% 100%,14px 100%)' : 'polygon(0 0,100% 0,calc(100% - 14px) 100%,0 100%)', display: 'flex', alignItems: 'center', justifyContent: 'flex-end', paddingInlineEnd: 14, fontSize: 24, minInlineSize: 0, overflow: 'hidden', whiteSpace: 'nowrap' }}><bdi>{board.teamA.name}</bdi></div>
      <div className="num mini-score" style={{ inlineSize: 200, background: th.c, color: '#fff', display: 'grid', gridTemplateColumns: '1fr 1fr', alignItems: 'center', textAlign: 'center', fontSize: 42 }}><span>{total(board.teamA)}</span><span>{total(board.teamB)}</span></div>
      <div className="h mini-team" style={{ flex: 1, background: th.b, color: '#fff', clipPath: rtl ? 'polygon(0 0,100% 0,100% 100%,14px 100%)' : 'polygon(0 0,100% 0,calc(100% - 14px) 100%,0 100%)', display: 'flex', alignItems: 'center', paddingInlineStart: 14, fontSize: 24, minInlineSize: 0, overflow: 'hidden', whiteSpace: 'nowrap' }}><bdi>{board.teamB.name}</bdi></div>
    </div>
  );
}

function CardsTable({ state, online, isAdmin, d, th, onCorrect }) {
  const { t } = useI18n();
  const crit = state.pointsMode === 'counter' ? [{ id: null, name: t('modes.counter') }] : state.criteria;
  const line = (card, teamId) => {
    const vals = crit.map((c) => state.cells.find((x) => x.card === card && x.teamId === teamId && (x.criterionId ?? 0) === (c.id ?? 0))?.points ?? 0);
    const sum = vals.reduce((a, b) => a + b, 0);
    return vals.length > 1 ? <><span className="crit-break">{`${vals.map((v) => formatNumber(v, d)).join(' / ')} = `}</span>{formatNumber(sum, d)}</> : formatNumber(sum, d);
  };
  const critNames = crit.map((c) => c.name).join(' / ');
  return (
    <section className="card">
      <h2 style={{ margin: '0 0 8px', fontSize: 16 }}>{t('live.cards')}</h2>
      <div className="scroll-x">
        <table className="tbl">
          <thead>
            <tr>
              <th>{t('live.referee')}</th>
              <th style={{ color: 'var(--red-ink)' }}><bdi>{state.teamA.name}</bdi>{crit.length > 1 && <span className="crit-break"> · {critNames}</span>}</th>
              <th style={{ color: 'var(--blue-ink)' }}><bdi>{state.teamB.name}</bdi>{crit.length > 1 && <span className="crit-break"> · {critNames}</span>}</th>
              <th />
              {isAdmin && <th />}
            </tr>
          </thead>
          <tbody>
            {state.cards.map((c) => {
              const mine = state.cells.filter((x) => x.card === c.card);
              const touched = mine.some((x) => x.touched);
              const missing = mine.filter((x) => !x.touched).length;
              const isOnline = c.staffId == null || online.includes(c.staffId);
              return (
                <tr key={c.card}>
                  <td style={{ fontWeight: 600 }}><bdi>{c.card === 'shared' ? t('live.shared') : c.name}</bdi>{c.staffId === state.headRefereeId && state.scorerMode === 'single' ? ' ★' : ''}</td>
                  <td dir="ltr" style={{ textAlign: 'end' }}>{line(c.card, state.teamA.id)}</td>
                  <td dir="ltr" style={{ textAlign: 'end' }}>{line(c.card, state.teamB.id)}</td>
                  <td className="cell-nowrap" style={{ color: !isOnline ? 'var(--red-ink)' : touched ? 'var(--ok)' : 'var(--muted)', fontSize: 14 }}>{!isOnline ? t('live.offline') : !touched ? t('live.notTouched') : state.scorerMode === 'separate' && missing ? t('live.missing', { n: missing }) : state.scorerMode === 'separate' ? t('live.complete') : t('live.scoring')}</td>
                  {isAdmin && <td><button type="button" className="btn-ghost btn-sm" disabled={['scheduled', 'on_screen', 'ko_pending', 'cancelled'].includes(state.status)} onClick={() => onCorrect({ card: c.card })}>{t('live.correct')}</button></td>}
                </tr>
              );
            })}
            <tr className="h" style={{ fontSize: 20 }}>
              <td>{t('live.total')}</td>
              <td style={{ color: 'var(--red-ink)' }}>{formatNumber(state.totals[0].total, d)}</td>
              <td style={{ color: 'var(--blue-ink)' }}>{formatNumber(state.totals[1].total, d)}</td>
              <td colSpan={isAdmin ? 2 : 1} style={{ fontFamily: 'var(--font-body)', fontSize: 13, fontWeight: 500, color: 'var(--muted)' }}>{state.scorerMode === 'separate' ? t(`modes.${state.combineMethod}`) : ''}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

function FinishBox({ state, isAdmin, act, needForce, d }) {
  const { t } = useI18n();
  const [a, b] = state.totals;
  const none = state.scorerMode === 'separate' && state.combineMethod === 'none';
  const sa = none ? a.perCard.filter((p, i) => p > b.perCard[i]).length : a.total;
  const sb = none ? b.perCard.filter((p, i) => p > a.perCard[i]).length : b.total;
  const tied = sa === sb;
  const leader = sa > sb ? state.teamA : state.teamB;
  return (
    <section className="card row">
      <div className="grow" style={{ minInlineSize: 240 }}>
        <div style={{ fontWeight: 600 }}>{t('live.finishTitle')}</div>
        <div className="small muted">
          {tied ? t('live.tied', { a: formatNumber(sa, d), b: formatNumber(sb, d) }) : t('live.leading', { team: '⁨' + leader.name + '⁩', a: formatNumber(Math.max(sa, sb), d), b: formatNumber(Math.min(sa, sb), d) })}
        </div>
        {needForce != null && <div className="err">{t('errors.CARDS_INCOMPLETE')} <bdi>{needForce}</bdi></div>}
      </div>
      {!tied && <button type="button" className="btn" onClick={() => act('match:finish')}>{t('live.finish')}</button>}
      {!tied && needForce != null && isAdmin && <button type="button" className="btn-ghost" onClick={() => act('match:finish', { force: true })}>{t('live.force')}</button>}
      {tied && isAdmin && (
        <>
          <button type="button" className="btn-red" onClick={() => act('match:pickWinner', { teamId: state.teamA.id })}>{t('live.pick', { team: '⁨' + state.teamA.name + '⁩' })}</button>
          <button type="button" className="btn-blue" onClick={() => act('match:pickWinner', { teamId: state.teamB.id })}>{t('live.pick', { team: '⁨' + state.teamB.name + '⁩' })}</button>
          <button type="button" className="btn-ghost" onClick={() => act('match:pickWinner', { teamId: null })}>{t('live.draw')}</button>
        </>
      )}
      {tied && !isAdmin && <span className="small muted">{t('live.tieAdmin')}</span>}
      <button type="button" className="btn-ghost" style={{ borderColor: 'var(--red)', color: 'var(--red-ink, #b3172a)' }}
        onClick={() => window.confirm(t('live.abortQ')) && act('match:abort')}>{t('live.abort')}</button>
    </section>
  );
}

function CorrectModal({ state, cell, onClose, act }) {
  const { t } = useI18n();
  const crit = state.pointsMode === 'counter' ? [{ id: null, name: t('modes.counter') }] : state.criteria;
  const [form, setForm] = useState({ teamId: state.teamA.id, criterionId: crit[0]?.id ?? null, points: 0, reason: '' });
  const current = state.cells.find((x) => x.card === cell.card && x.teamId === form.teamId && (x.criterionId ?? 0) === (form.criterionId ?? 0))?.points ?? 0;
  useEffect(() => setForm((f) => ({ ...f, points: current })), [form.teamId, form.criterionId]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = async (e) => {
    e.preventDefault();
    const ack = await act('score:correct', { ...form, card: cell.card, points: Number(form.points) });
    if (ack?.ok) onClose();
  };
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(17,19,24,.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 40, padding: 16 }} onClick={onClose}>
      <form role="dialog" aria-modal="true" className="card stack" style={{ inlineSize: '100%', maxInlineSize: 420 }} onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2 className="h" style={{ margin: 0, fontSize: 22 }}>{t('live.correctTitle')}</h2>
        <div className="small muted"><bdi>{cell.card === 'shared' ? t('live.shared') : state.cards.find((c) => c.card === cell.card)?.name}</bdi></div>
        <label className="lbl">{t('live.team')}
          <select className="in" value={form.teamId} onChange={(e) => setForm({ ...form, teamId: Number(e.target.value) })}>
            <option value={state.teamA.id}>{state.teamA.name}</option>
            <option value={state.teamB.id}>{state.teamB.name}</option>
          </select>
        </label>
        {state.pointsMode !== 'counter' && (
          <label className="lbl">{t('live.criterion')}
            <select className="in" value={form.criterionId ?? ''} onChange={(e) => setForm({ ...form, criterionId: Number(e.target.value) })}>
              {crit.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.min}–{c.max})</option>)}
            </select>
          </label>
        )}
        <label className="lbl">{t('live.points')}<input className="in" type="number" inputMode="numeric" min="0" value={form.points} onChange={(e) => setForm({ ...form, points: e.target.value })} required /></label>
        <label className="lbl">{t('live.reason')}<input className="in" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} minLength={2} required /></label>
        <div className="row"><button className="btn">{t('app.save')}</button><button type="button" className="btn-ghost" onClick={onClose}>{t('app.cancel')}</button></div>
      </form>
    </div>
  );
}

// Runner, step 2: one big button for the clock; the rarely used ones sit small underneath.
function RunnerClock({ state, act, d }) {
  const { t } = useI18n();
  const st = state.status;
  const running = st === 'running';
  const canStart = ['on_screen', 'paused'].includes(st);
  const live = ['on_screen', 'paused', 'running'].includes(st);
  const main = running
    ? { label: t('fight.pauseClock'), bg: 'var(--warn)', run: () => act('timer:pause') }
    : { label: st === 'paused' ? t('fight.resumeClock') : t('fight.startClock'), bg: 'var(--ok)', run: () => act('timer:start') };
  return (
    <section className="card stack" style={{ gap: 12 }}>
      <h2 className="h" style={{ margin: 0, fontSize: 20 }}>{t('fight.step2')}</h2>
      <Clock timer={state.timer} offset={state._offset} digits={d} style={{ fontSize: 64, lineHeight: 1, textAlign: 'center', display: 'block' }} warnColor="var(--red)" />
      <button type="button" className="h" disabled={!running && !canStart} onClick={main.run}
        style={{ minBlockSize: 64, fontSize: 22, border: 0, background: main.bg, color: '#fff' }}>{main.label}</button>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
        <button type="button" className="btn-ghost" disabled={!live} onClick={() => act('timer:adjust', { deltaMs: -10000 })}>{t('live.minus10')}</button>
        <button type="button" className="btn-ghost" disabled={!live} onClick={() => act('timer:adjust', { deltaMs: 10000 })}>{t('live.plus10')}</button>
        <button type="button" className="btn-ghost" disabled={!canStart} onClick={() => act('timer:reset')}>{t('live.resetTo', { time: formatClock(state.timer?.lengthMs ?? 0, d) })}</button>
      </div>
      <button type="button" disabled={!['running', 'paused'].includes(st)} onClick={() => act('match:end')}
        style={{ minBlockSize: 52, border: '2px solid var(--red)', background: '#fff', color: 'var(--red-ink)', fontWeight: 700 }}>{t('fight.endFight')}</button>
      <div className="small muted">{t('fight.endHint')}</div>
    </section>
  );
}

// Pick two teams and put the fight straight on screen (referee runner / operator).
function NewFight({ event, disabled, onCreated, step }) {
  const { t } = useI18n();
  const teams = (event.teams ?? []).filter((x) => x.isActive !== false);
  const [form, setForm] = useState({ teamAId: '', teamBId: '', roundLabel: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const ready = form.teamAId && form.teamBId && form.teamAId !== form.teamBId;
  const submit = async (e) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setErr(null);
    try {
      const m = await post(`/events/${event.id}/matches`, { teamAId: Number(form.teamAId), teamBId: Number(form.teamBId), roundLabel: form.roundLabel.trim() || null });
      setForm({ teamAId: '', teamBId: '', roundLabel: form.roundLabel });
      await onCreated(m);
    } catch (x) {
      setErr(t(`errors.${x.code ?? 'INTERNAL'}`));
    } finally {
      setBusy(false);
    }
  };
  const pick = (key, other) => (
    <select className="in" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} required>
      <option value="">{t('fight.pickTeam')}</option>
      {teams.map((x) => <option key={x.id} value={x.id} disabled={String(x.id) === String(form[other])}>{x.name}</option>)}
    </select>
  );
  return (
    <form className="card stack" onSubmit={submit}>
      <h2 className={step ? 'h' : undefined} style={{ margin: 0, fontSize: step ? 20 : 16 }}>{step ? t('fight.step1') : t('fight.title')}</h2>
      <label className="lbl" style={{ color: 'var(--red-ink)' }}>{t('fight.teamA')}{pick('teamAId', 'teamBId')}</label>
      <label className="lbl" style={{ color: 'var(--blue-ink)' }}>{t('fight.teamB')}{pick('teamBId', 'teamAId')}</label>
      <label className="lbl">{t('fight.round')}<input className="in" value={form.roundLabel} maxLength={40} onChange={(e) => setForm({ ...form, roundLabel: e.target.value })} /></label>
      {err && <div className="err">{err}</div>}
      <button className="btn" disabled={!ready || busy || disabled} style={step ? { minBlockSize: 56, fontSize: 18 } : undefined}>{t('fight.create')}</button>
      {disabled && <div className="small muted">{t('fight.busy')}</div>}
    </form>
  );
}

function CopyLink({ label, url, strong }) {
  const { t } = useI18n();
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    } catch {
      window.prompt(label, url);
    }
  };
  return (
    <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
      <span className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: strong ? 700 : undefined }}>{label}</span>
      <button type="button" className="btn-ghost btn-sm" onClick={copy}>{done ? t('app.copied') : t('app.copy')}</button>
    </div>
  );
}
