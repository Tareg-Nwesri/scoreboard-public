// Referee pad (/r/:secret). Phone first: big targets, every tap saved at once, works through drops.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useI18n } from '../i18n.js';
import { useSocket } from '../hooks/useSocket.js';
import { useMatch } from '../hooks/useMatch.js';
import { useToast } from '../hooks/useToast.js';
import { sendAction } from '../lib/actions.js';
import { get } from '../lib/api.js';
import { openStaffLink } from '../lib/staffLink.js';
import { formatNumber } from '../lib/format.js';
import { themeOf } from '../lib/theme.js';
import Clock from '../components/Clock.jsx';
import ConnectionBadge, { OfflineBanner } from '../components/ConnectionBadge.jsx';
import HoldButton from '../components/HoldButton.jsx';
import LiveControl from './admin/LiveControl.jsx';

export default function Referee() {
  const { secret } = useParams();
  const { t, setLang } = useI18n();
  const [me, setMe] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    openStaffLink(secret, '/r')
      .then((res) => {
        if (!res) return setError('LINK_INACTIVE');
        if (res.staff.role !== 'referee') return location.replace('/op');
        setLang(res.staff.locale ?? 'ar', { remember: false });
        setMe(res);
      })
      .catch((e) => setError(e.code ?? 'INTERNAL'));
  }, [secret, setLang]);

  if (error) return <Message text={t(`errors.${error}`)} />;
  if (!me) return <Message text={t('referee.linkWorking')} />;
  return <Pad me={me} />;
}

function Message({ text }) {
  return <div style={{ padding: 24, fontSize: 18, fontWeight: 600 }}>{text}</div>;
}

function Pad({ me }) {
  const { t, lang } = useI18n();
  const rtl = lang === 'ar';
  const { socket, status } = useSocket({ staffId: me.staff.id });
  const [matchId, setMatchId] = useState(me.currentMatchId);
  const [event, setEvent] = useState(me.event);
  const [state, apply] = useMatch(socket, matchId);
  const [team, setTeam] = useState(0);
  const [pending, setPending] = useState({}); // cellKey -> value shown before the ack
  const [koSheet, setKoSheet] = useState(false);
  const [koSent, setKoSent] = useState(false);
  const [toast, showToast] = useToast();
  const canRun = !!me.staff.canRun;
  const [view, setView] = useState('score'); // 'score' | 'run' (only for a referee who runs fights)
  // 'both': both teams side by side in every box (default); 'one': the old one-team-at-a-time view.
  const [layout, setLayoutState] = useState(() => localStorage.getItem('sb.padLayout') || 'both');
  const setLayout = (v) => {
    localStorage.setItem('sb.padLayout', v);
    setLayoutState(v);
  };
  const both = layout === 'both';

  useEffect(() => {
    if (!socket) return undefined;
    socket.joinRoom(`event:${me.event.id}:staff`, {}, (ack) => ack?.ok && setEvent(ack.event.event));
    const onScreen = ({ matchId: id }) => id && setMatchId(id);
    const onEvent = (p) => setEvent(p.event);
    const onRevoked = () => {
      sessionStorage.removeItem('sb.staff');
      location.reload();
    };
    socket.on('screen:changed', onScreen);
    socket.on('event:state', onEvent);
    socket.on('auth:revoked', onRevoked);
    return () => {
      socket.off('screen:changed', onScreen);
      socket.off('event:state', onEvent);
      socket.off('auth:revoked', onRevoked);
    };
  }, [socket, me.event.id]);

  useEffect(() => {
    setKoSent(false);
    setPending({});
  }, [matchId]);
  useEffect(() => {
    if (state && state.status !== 'ko_pending') setKoSent(false);
  }, [state]);

  const th = themeOf(event);
  const d = event?.digits;
  const myCard = state?.scorerMode === 'separate' ? `staff:${me.staff.id}` : 'shared';
  const canScore = !!state && (state.scorerMode === 'shared' || (state.scorerMode === 'single' ? state.headRefereeId === me.staff.id : state.cards.some((c) => c.card === myCard)));
  const open = !!state && ['running', 'paused', 'judging'].includes(state.status);
  const teams = state ? [state.teamA, state.teamB] : [];
  const tm = teams[team];
  const color = team === 0 ? th.a : th.b;

  const findCell = (teamId, criterionId) => state.cells.find((c) => c.teamId === teamId && (c.criterionId ?? 0) === (criterionId ?? 0) && c.card === myCard);
  const cellValue = (teamId, criterionId) => {
    const key = `${teamId}|${criterionId ?? 0}`;
    if (key in pending) return pending[key];
    return findCell(teamId, criterionId)?.points ?? 0;
  };
  // A cell nobody has saved yet shows no choice, so the referee sees what is still missing.
  const cellTouched = (teamId, criterionId) => `${teamId}|${criterionId ?? 0}` in pending || !!findCell(teamId, criterionId)?.touched;
  const cardTotal = (teamId) => {
    const crits = state.pointsMode === 'counter' ? [{ id: null }] : state.criteria;
    return crits.reduce((s, c) => s + cellValue(teamId, c.id), 0);
  };

  const fail = (ack) => showToast(ack?.error?.message ?? t(`errors.${ack?.error?.code ?? 'INTERNAL'}`));

  const act = async (event, payload, key, optimistic) => {
    if (key) setPending((p) => ({ ...p, [key]: optimistic }));
    const ack = await sendAction(socket, event, { matchId, ...payload });
    if (key) setPending(({ [key]: _, ...rest }) => rest);
    if (ack?.ok) apply(ack.match);
    else fail(ack);
    return ack;
  };

  const setPointsFor = (x, criterionId, points) => act('score:set', { teamId: x.id, criterionId, points }, `${x.id}|${criterionId ?? 0}`, points);
  const addPointsFor = (x, criterionId, delta) => {
    const cur = cellValue(x.id, criterionId);
    return act('score:add', { teamId: x.id, criterionId, delta }, `${x.id}|${criterionId ?? 0}`, cur + delta);
  };
  const setPoints = (criterionId, points) => setPointsFor(tm, criterionId, points);
  const addPoints = (criterionId, delta) => addPointsFor(tm, criterionId, delta);
  const undo = () => act('score:undo', {});
  const sendKo = async (x = tm) => {
    setKoSheet(false);
    const ack = await act('ko:call', { teamId: x.id });
    if (ack?.ok) setKoSent(true);
  };

  const rows = useMemo(() => {
    if (!state) return [];
    return state.pointsMode === 'counter' ? [{ id: null, name: t('modes.counter'), min: 0, max: 999 }] : state.criteria;
  }, [state, t]);

  const busy = Object.keys(pending).length > 0;
  // Boxes of this team the referee has not chosen yet (separate cards only; a shared counter has none).
  const missing = state && canScore && state.scorerMode !== 'shared'
    ? (both ? teams : [tm]).reduce((n, x) => n + rows.filter((r) => !cellTouched(x.id, r.id)).length, 0)
    : 0;

  return (
    <div style={{ minBlockSize: '100dvh', display: 'flex', flexDirection: 'column', background: 'var(--bg)', maxInlineSize: 600, marginInline: 'auto', position: 'relative' }}>
      <header style={{ background: 'var(--ink)', color: '#fff', padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 10 }}>
        <div className="grow">
          <h1 className="h" style={{ margin: 0, fontSize: 19 }}>
            {state ? t(state.scorerMode === 'separate' ? 'referee.title' : 'referee.shared', { n: formatNumber(state.orderNo, d) }) : <bdi>{event?.name}</bdi>}
          </h1>
          <ConnectionBadge status={status} name={me.staff.name} />
        </div>
        {state && (
          <div style={{ textAlign: 'end' }}>
            <Clock timer={state.timer} offset={state._offset} digits={d} style={{ fontSize: 28, lineHeight: 1.1, display: 'block' }} />
            <div style={{ fontSize: 11, fontWeight: 600, color: open ? 'var(--ok-2)' : 'var(--muted-2)' }}>{open ? t('referee.open') : t(`status.${state.status}`)}</div>
          </div>
        )}
      </header>
      <OfflineBanner status={status} />

      {canRun && (
        <div role="tablist" style={{ display: 'flex', background: '#fff', borderBlockEnd: '1px solid var(--line-2)' }}>
          {['score', 'run'].map((v) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}
              className="h" style={{ flex: 1, minBlockSize: 48, border: 0, borderBlockEnd: `3px solid ${view === v ? 'var(--ink)' : 'transparent'}`, background: 'transparent', color: view === v ? 'var(--ink)' : 'var(--muted)', fontSize: 17 }}>
              {t(`referee.tab.${v}`)}
              {v === 'run' && view !== 'run' && state && ['on_screen', 'ko_pending', 'judging'].includes(state.status) && (
                <span aria-label={t('pad.needsYou')} style={{ display: 'inline-block', inlineSize: 10, blockSize: 10, borderRadius: '50%', background: 'var(--red)', marginInlineStart: 8, verticalAlign: 'middle' }} />
              )}
            </button>
          ))}
        </div>
      )}

      {!(both && view === 'score' && state) && <StatusBanner state={state} canRun={canRun} canScore={canScore} view={view} />}

      {view === 'run' && canRun && <RunPanel me={me} socket={socket} />}

      {view === 'score' && state && (
        <>
          <LayoutSwitch layout={layout} setLayout={setLayout} t={t} />
          {both && <TotalsStrip teams={teams} th={th} d={d} total={(x, i) => (canScore ? cardTotal(x.id) : state.totals[i].total)} status={open ? t('referee.open') : t(`status.${state.status}`)} winnerId={state.status === 'finished' ? state.winnerTeamId : null} t={t} />}
          {!both && <div style={{ display: 'flex', blockSize: 84 }} role="group">
            {teams.map((x, i) => {
              const on = i === team;
              const c = i === 0 ? th.a : th.b;
              return (
                <button key={x.id} type="button" onClick={() => setTeam(i)} aria-pressed={on}
                  style={{ flex: 1, border: 0, background: on ? c : '#dfe2e7', color: on ? '#fff' : 'var(--muted)', padding: '0 20px', textAlign: i === 0 ? 'start' : 'end', marginInlineEnd: i === 0 ? -11 : 0, marginInlineStart: i === 1 ? -11 : 0, clipPath: (i === 0) === rtl ? 'polygon(22px 0,100% 0,100% 100%,0 100%)' : 'polygon(0 0,100% 0,calc(100% - 22px) 100%,0 100%)', minInlineSize: 0 }}>
                  <div className="h" style={{ fontSize: 17, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}><bdi>{x.name}</bdi></div>
                  <div className="num" style={{ fontSize: 32, lineHeight: 1.1 }}>{canScore ? formatNumber(cardTotal(x.id), d) : formatNumber(state.totals[i].total, d)}</div>
                </button>
              );
            })}
          </div>}

          {!canScore && <p style={{ padding: '10px 16px 0' }} className="small muted">{t('referee.notScoring')}</p>}
          {canScore && !both && (
            <div style={{ padding: '10px 16px 0', fontSize: 14, color: 'var(--muted)' }}>
              {t('referee.you', { team: '⁨' + tm.name + '⁩' })}
            </div>
          )}

          {canScore && both && (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 12, padding: '10px 10px' }}>
              {rows.map((r) => (
                <div key={r.id ?? 'counter'} className="card" style={{ padding: 10 }}>
                  <div className="h" style={{ fontSize: 18, marginBlockEnd: 8, textAlign: 'center' }}><bdi>{r.name}</bdi></div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    {teams.map((x, i) => (
                      <TeamBox key={x.id} r={r} x={x} color={i === 0 ? th.a : th.b} d={d} open={open} t={t}
                        v={cellValue(x.id, r.id)} touched={cellTouched(x.id, r.id)} isPending={`${x.id}|${r.id ?? 0}` in pending}
                        useOptions={state.scorerMode !== 'shared' && r.max - r.min <= 10}
                        onSet={(n) => setPointsFor(x, r.id, n)}
                        onAdd={(delta) => (state.scorerMode === 'shared' ? addPointsFor(x, r.id, delta) : setPointsFor(x, r.id, cellValue(x.id, r.id) + delta))} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {canScore && !both && (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 14, padding: '12px 16px' }}>
              {rows.map((r) => {
                const v = cellValue(tm.id, r.id);
                const touched = cellTouched(tm.id, r.id);
                const isPending = `${tm.id}|${r.id ?? 0}` in pending;
                const useOptions = state.scorerMode !== 'shared' && r.max - r.min <= 10;
                return (
                  <div key={r.id ?? 'counter'} className="card" style={{ padding: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBlockEnd: 8 }}>
                      <span className="h" style={{ fontSize: 18 }}><bdi>{r.name}</bdi></span>
                      <span style={{ fontSize: 13, fontWeight: 600, color: isPending ? 'var(--warn)' : touched ? 'var(--ok)' : 'var(--muted)' }}>{isPending ? t('referee.saving') : touched ? `✓ ${t('referee.saved')}` : t('referee.notSet')}</span>
                    </div>
                    {useOptions ? (
                      <div style={{ display: 'flex', gap: 4 }} dir="ltr">
                        {Array.from({ length: r.max - r.min + 1 }, (_, i) => r.min + i).map((n) => {
                          const on = touched && v === n;
                          return (
                            <button key={n} type="button" className="num" disabled={!open} aria-pressed={on} aria-label={`${r.name} ${n}`} onClick={() => setPoints(r.id, n)}
                              style={{ flex: 1, minInlineSize: 0, padding: 0, blockSize: 56, border: `1px solid ${on ? color : 'var(--line-2)'}`, background: on ? color : '#fff', color: on ? '#fff' : 'var(--ink)', fontSize: 22 }}>
                              {formatNumber(n, d)}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div style={{ display: 'flex', gap: 8, alignItems: 'stretch' }} dir="ltr">
                        <button type="button" className="num" disabled={!open || v <= r.min} aria-label="−1" onClick={() => (state.scorerMode === 'shared' ? addPoints(r.id, -1) : setPoints(r.id, v - 1))} style={{ inlineSize: 72, blockSize: 64, fontSize: 32, background: '#fff' }}>−</button>
                        <div className="num grow" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 40, background: '#fff', border: '1px solid var(--line-2)' }}>{formatNumber(v, d)}</div>
                        <button type="button" className="num" disabled={!open || v >= r.max} aria-label="+1" onClick={() => (state.scorerMode === 'shared' ? addPoints(r.id, 1) : setPoints(r.id, v + 1))} style={{ inlineSize: 96, blockSize: 64, fontSize: 32, border: 0, background: color, color: '#fff' }}>+</button>
                      </div>
                    )}
                    {r.quickAdds?.length > 0 && (
                      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(r.quickAdds.length, 3)},1fr)`, gap: 8, marginBlockStart: 10 }}>
                        {r.quickAdds.map((q, i) => {
                          const next = v + q.points;
                          const can = open && next >= r.min && next <= r.max;
                          const add = () => (state.scorerMode === 'shared' ? addPoints(r.id, q.points) : setPoints(r.id, next));
                          return (
                            <button key={i} type="button" disabled={!can} onClick={add} aria-label={`${q.label} ${q.points > 0 ? '+' : ''}${q.points}`}
                              style={{ minBlockSize: 60, padding: '6px 8px', border: `2px solid ${color}`, background: '#fff', color: 'var(--ink)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, lineHeight: 1.15 }}>
                              <span className="num" dir="ltr" style={{ fontSize: 24, color }}>{q.points > 0 ? '+' : '−'}{formatNumber(Math.abs(q.points), d)}</span>
                              {q.label && <span style={{ fontSize: 13, fontWeight: 600 }}><bdi>{q.label}</bdi></span>}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {canScore && (
            <div style={{ background: '#fff', borderBlockStart: '1px solid #dfe2e7', padding: '12px 16px 20px', display: 'flex', flexDirection: 'column', gap: 10, position: 'sticky', insetBlockEnd: 0 }}>
              <div role="status" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
                <span>{koSent || state.status === 'ko_pending' ? t('referee.koSent') : state.status === 'finished' ? t('referee.finished') : busy ? t('referee.saving') : both ? (missing > 0 ? t('referee.missingBoth', { n: formatNumber(missing, d) }) : t('referee.allSaved')) : missing > 0 ? t('referee.cardMissing', { total: formatNumber(cardTotal(tm.id), d), n: formatNumber(missing, d) }) : t('referee.cardTotal', { n: formatNumber(cardTotal(tm.id), d) })}</span>
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <button type="button" onClick={undo} disabled={!open} style={{ flex: 1, minBlockSize: 52, border: '1px solid var(--ink)' }}>{t('referee.undo')}</button>
                <HoldButton className="h" disabled={!['running', 'paused'].includes(state.status)} onFire={() => setKoSheet(true)} holdLabel={t('referee.koHold')}
                  style={{ flex: 1.3, minBlockSize: 52, border: 0, background: 'var(--ink)', color: '#fff', fontSize: 17 }}>
                  {t('referee.ko')}
                </HoldButton>
              </div>
            </div>
          )}

          {koSheet && (
            <div style={{ position: 'fixed', inset: 0, background: 'rgba(17,19,24,.55)', display: 'flex', alignItems: 'flex-end', zIndex: 40 }} onClick={() => setKoSheet(false)}>
              <div role="dialog" aria-modal="true" aria-label={t('referee.ko')} onClick={(e) => e.stopPropagation()} style={{ inlineSize: '100%', maxInlineSize: 600, marginInline: 'auto', background: '#fff', padding: '20px 16px 28px', display: 'flex', flexDirection: 'column', gap: 12 }}>
                {both ? (
                  <>
                    <div className="h" style={{ fontSize: 22 }}>{t('referee.koWho')}</div>
                    <div style={{ fontSize: 15, color: 'var(--muted)' }}>{t('referee.koSub')}</div>
                    {teams.map((x, i) => (
                      <button key={x.id} type="button" className="h" onClick={() => sendKo(x)} style={{ minBlockSize: 54, border: 0, background: i === 0 ? th.a : th.b, color: '#fff', fontSize: 18 }}>
                        {t('referee.koFor', { team: '\u2068' + x.name + '\u2069' })}
                      </button>
                    ))}
                  </>
                ) : (
                  <>
                    <div className="h" style={{ fontSize: 22 }}>{t('referee.koQ', { team: '⁨' + tm.name + '⁩' })}</div>
                    <div style={{ fontSize: 15, color: 'var(--muted)' }}>{t('referee.koSub')}</div>
                    <button type="button" className="h" onClick={() => sendKo()} style={{ minBlockSize: 54, border: 0, background: color, color: '#fff', fontSize: 18 }}>{t('referee.koSend')}</button>
                  </>
                )}
                <button type="button" onClick={() => setKoSheet(false)} style={{ minBlockSize: 48, border: '1px solid var(--ink)' }}>{t('app.cancel')}</button>
              </div>
            </div>
          )}
        </>
      )}
      {toast && <div className="toast" role="alert">{toast}</div>}
    </div>
  );
}

// Pad layout switch: both teams together (default) or one team at a time. Remembered on this phone.
function LayoutSwitch({ layout, setLayout, t }) {
  return (
    <div role="group" aria-label={t('referee.layout')} style={{ display: 'flex', gap: 6, padding: '8px 10px 0', justifyContent: 'flex-end', alignItems: 'center' }}>
      <span className="small muted" style={{ marginInlineEnd: 'auto' }}>{t('referee.layout')}</span>
      {['both', 'one'].map((v) => (
        <button key={v} type="button" aria-pressed={layout === v} onClick={() => setLayout(v)} className="btn-sm"
          style={{ border: '1px solid var(--ink)', background: layout === v ? 'var(--ink)' : '#fff', color: layout === v ? '#fff' : 'var(--ink)', padding: '4px 10px', fontSize: 13 }}>
          {t(`referee.layout_${v}`)}
        </button>
      ))}
    </div>
  );
}

// Both teams' totals in one slim row (replaces the big team switcher in the both-teams layout).
function TotalsStrip({ teams, th, d, total, status, winnerId, t }) {
  return (
    <div style={{ padding: '8px 10px 0' }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        {teams.map((x, i) => (
          <div key={x.id} style={{ background: i === 0 ? th.a : th.b, color: '#fff', padding: '6px 10px', display: 'flex', alignItems: 'center', gap: 8, minInlineSize: 0 }}>
            <bdi className="h grow" style={{ fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{winnerId === x.id ? '★ ' : ''}{x.name}</bdi>
            <span className="num" style={{ fontSize: 26, lineHeight: 1 }}>{formatNumber(total(x, i), d)}</span>
          </div>
        ))}
      </div>
      <div className="small muted" style={{ textAlign: 'center', marginBlockStart: 4 }}>{status}</div>
    </div>
  );
}

// One team's half of a criterion box: − value + (or the point options), then the quick-add buttons.
function TeamBox({ r, x, color, d, open, t, v, touched, isPending, useOptions, onSet, onAdd }) {
  return (
    <div style={{ minInlineSize: 0, borderBlockStart: `4px solid ${color}`, paddingBlockStart: 6, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 4, alignItems: 'baseline' }}>
        <bdi className="h" style={{ fontSize: 14, color, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{x.shortName || x.name}</bdi>
        <span style={{ fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap', color: isPending ? 'var(--warn)' : touched ? 'var(--ok)' : 'var(--muted)' }}>{isPending ? t('referee.saving') : touched ? '✓' : t('referee.notSet')}</span>
      </div>
      {useOptions ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 4 }} dir="ltr">
          {Array.from({ length: r.max - r.min + 1 }, (_, i) => r.min + i).map((n) => {
            const on = touched && v === n;
            return (
              <button key={n} type="button" className="num" disabled={!open} aria-pressed={on} aria-label={`${x.name} ${r.name} ${n}`} onClick={() => onSet(n)}
                style={{ padding: 0, blockSize: 46, border: `1px solid ${on ? color : 'var(--line-2)'}`, background: on ? color : '#fff', color: on ? '#fff' : 'var(--ink)', fontSize: 20 }}>
                {formatNumber(n, d)}
              </button>
            );
          })}
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 4, alignItems: 'stretch' }} dir="ltr">
          <button type="button" className="num" disabled={!open || v <= r.min} aria-label={`${x.name} −1`} onClick={() => onAdd(-1)} style={{ inlineSize: 40, blockSize: 56, fontSize: 26, background: '#fff', flex: 'none' }}>−</button>
          <div className="num grow" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 30, background: '#fff', border: '1px solid var(--line-2)', minInlineSize: 0 }}>{formatNumber(v, d)}</div>
          <button type="button" className="num" disabled={!open || v >= r.max} aria-label={`${x.name} +1`} onClick={() => onAdd(1)} style={{ inlineSize: 52, blockSize: 56, fontSize: 28, border: 0, background: color, color: '#fff', flex: 'none' }}>+</button>
        </div>
      )}
      {r.quickAdds?.map((q, i) => {
        const next = v + q.points;
        const can = open && next >= r.min && next <= r.max;
        return (
          <button key={i} type="button" disabled={!can} onClick={() => onAdd(q.points)} aria-label={`${x.name} ${q.label} ${q.points > 0 ? '+' : ''}${q.points}`}
            style={{ minBlockSize: 50, padding: '4px 6px', border: `2px solid ${color}`, background: '#fff', color: 'var(--ink)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, lineHeight: 1.1 }}>
            <span className="num" dir="ltr" style={{ fontSize: 22, color }}>{q.points > 0 ? '+' : '−'}{formatNumber(Math.abs(q.points), d)}</span>
            {q.label && <span style={{ fontSize: 12, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minInlineSize: 0 }}><bdi>{q.label}</bdi></span>}
          </button>
        );
      })}
    </div>
  );
}

// The fight-running side of the pad: pick teams, put the fight on screen, clock, KO, finish.
function RunPanel({ me, socket }) {
  const { t } = useI18n();
  const [event, setEvent] = useState(null);
  const [error, setError] = useState(null);
  const reloadEvent = useCallback(async () => {
    try {
      setEvent(await get(`/events/${me.event.id}`));
      setError(null);
    } catch (e) {
      setError(e.code ?? 'INTERNAL');
    }
  }, [me.event.id]);
  useEffect(() => {
    reloadEvent();
  }, [reloadEvent]);
  useEffect(() => {
    if (!socket) return undefined;
    const onEvent = (p) => setEvent((cur) => (cur ? { ...cur, ...p.event, teams: p.teams ?? cur.teams } : cur));
    const onScreen = ({ matchId }) => setEvent((cur) => (cur ? { ...cur, onScreenMatchId: matchId } : cur));
    socket.on('event:state', onEvent);
    socket.on('screen:changed', onScreen);
    return () => {
      socket.off('event:state', onEvent);
      socket.off('screen:changed', onScreen);
    };
  }, [socket]);
  if (error) return <p style={{ padding: 16 }} className="err">{t(`errors.${error}`)}</p>;
  if (!event) return <p style={{ padding: 16 }} className="muted">{t('app.loading')}</p>;
  return (
    <div style={{ padding: 12 }}>
      <LiveControl event={event} socket={socket} role="runner" reloadEvent={reloadEvent} />
    </div>
  );
}

// One line at the top that says what is happening now and what to do, in plain words.
function StatusBanner({ state, canRun, canScore, view }) {
  const { t } = useI18n();
  const st = state?.status ?? 'none';
  const tone = {
    none: ['#e9ebef', 'var(--ink)'],
    scheduled: ['#e9ebef', 'var(--ink)'],
    on_screen: ['#fff4d6', '#6b4b00'],
    running: ['var(--ok-2)', '#fff'],
    paused: ['#fff4d6', '#6b4b00'],
    ko_pending: ['var(--ink)', '#fff'],
    judging: ['var(--blue)', '#fff'],
    finished: ['var(--ink-2)', '#fff'],
    cancelled: ['#e9ebef', 'var(--ink)'],
  }[st] ?? ['#e9ebef', 'var(--ink)'];
  const key = { none: 'noMatch', scheduled: 'noMatch', cancelled: 'noMatch' }[st] ?? st;
  let title = t(`pad.${key}`);
  if (st === 'finished') {
    const w = state.winnerTeamId === state.teamA.id ? state.teamA : state.winnerTeamId === state.teamB.id ? state.teamB : null;
    title = w ? t('pad.finishedWinner', { team: '\u2068' + w.name + '\u2069' }) : t('pad.finishedDraw');
  }
  // What to do next depends on who is holding the phone and which tab is open.
  const runHint = view === 'run' ? 'Here' : 'Run';
  let todo;
  if (key === 'noMatch') todo = canRun ? t(`pad.noMatch${runHint}`) : t('pad.noMatchWait');
  else if (st === 'on_screen') todo = canRun ? t(`pad.ready${runHint}`) : t('pad.readyWait');
  else if (st === 'running' || st === 'paused') todo = canScore ? t(`pad.${st}Do`) : t('pad.watch');
  else if (st === 'ko_pending') todo = canRun ? t(`pad.ko${runHint}`) : t('pad.koWait');
  else if (st === 'judging') todo = canRun ? t(`pad.judging${runHint}`) : canScore ? t('pad.judgingDo') : t('pad.watch');
  else if (st === 'finished') todo = canRun ? t(`pad.next${runHint}`) : t('pad.noMatchWait');
  return (
    <div role="status" aria-live="polite" style={{ background: tone[0], color: tone[1], padding: '12px 16px' }}>
      <div className="h" style={{ fontSize: 22, lineHeight: 1.2 }}>{title}</div>
      {todo && <div style={{ fontSize: 15, fontWeight: 600, marginBlockStart: 2, opacity: 0.92 }}>{todo}</div>}
    </div>
  );
}
