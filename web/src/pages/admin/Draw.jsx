// Draw (/admin/draw): pick the teams, spin the wheel, every two teams drawn make a fight
// (first = red, second = blue), then save the pairs as scheduled fights. OBS shows the same
// spin live at /overlay/:slug/draw.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { get, post, put } from '../../lib/api.js';
import { useI18n } from '../../i18n.js';
import { useToast } from '../../hooks/useToast.js';
import { useDrawSpin } from '../../hooks/useDrawSpin.js';
import SpinWheel from '../../components/SpinWheel.jsx';
import DrawPairs from '../../components/DrawPairs.jsx';
import { themeOf } from '../../lib/theme.js';

export default function Draw(props) {
  const ctx = useOutletContext() ?? {};
  const { event, socket, reloadEvent, compact } = { ...ctx, ...props };
  const { t } = useI18n();
  const [view, setView] = useState(null);
  const [picked, setPicked] = useState(null); // Set of team ids for a new wheel
  const [round, setRound] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, showToast] = useToast();
  const eventId = event?.id;

  const load = useCallback(() => eventId && get(`/events/${eventId}/draw`).then(setView).catch((e) => showToast(t(`errors.${e.code}`))), [eventId, showToast, t]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (!socket || !eventId) return undefined;
    const on = (v) => v.eventId === eventId && setView(v);
    socket.joinRoom(`event:${eventId}:staff`, {}, () => {});
    socket.on('draw:state', on);
    return () => socket.off('draw:state', on);
  }, [socket, eventId]);

  const spinState = useDrawSpin(view);
  const teams = event?.teams ?? [];
  const byId = useMemo(() => Object.fromEntries(teams.map((x) => [x.id, x])), [teams]);
  // Default choice: the teams of the current draw, or every team when there is none.
  const chosen = picked ?? new Set(view?.pool?.length || view?.drawn?.length ? [...view.pool, ...view.drawn] : teams.map((x) => x.id));

  // No draw yet: the wheel already shows the ticked teams, and the first spin puts them on it.
  const fresh = view && view.pool.length === 0 && view.drawn.length === 0;
  const chosenIds = teams.filter((x) => chosen.has(x.id)).map((x) => x.id);
  const wheelIds = fresh && spinState.phase === 'idle' ? chosenIds : spinState.pool;
  const wheelTeams = wheelIds.map((id) => byId[id]).filter(Boolean);

  const call = async (fn) => {
    setBusy(true);
    try {
      const v = await fn();
      if (v?.draw) {
        setView(v.draw);
        showToast(t('draw.saved', { n: v.created }));
        reloadEvent?.();
      } else if (v) setView(v);
    } catch (e) {
      showToast(t(`errors.${e.code ?? 'INTERNAL'}`));
    } finally {
      setBusy(false);
    }
  };
  const fill = () => call(async () => {
    const v = await put(`/events/${eventId}/draw`, { teamIds: chosenIds });
    setPicked(null);
    return v;
  });
  const spin = () => call(async () => {
    if (fresh) {
      await put(`/events/${eventId}/draw`, { teamIds: chosenIds });
      setPicked(null);
    }
    return post(`/events/${eventId}/draw/spin`);
  });
  const undo = () => call(() => post(`/events/${eventId}/draw/undo`));
  const save = () => call(() => post(`/events/${eventId}/draw/matches`, { roundLabel: round.trim() || null }));
  const toggle = (id) => {
    const next = new Set(chosen);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  };

  if (!event || !view) return <p className="muted">{t('app.loading')}</p>;
  const th = themeOf(event);
  const turning = spinState.phase !== 'idle';
  const fullPairs = Math.floor(view.drawn.length / 2);
  const reveal = spinState.revealId ? byId[spinState.revealId] : null;
  const revealRed = spinState.revealId && view.drawn.indexOf(spinState.revealId) % 2 === 0;
  const obsUrl = `${location.origin}/overlay/${event.slug}/draw`;

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'flex-start' }}>
      <section className="card" style={{ flex: '1 1 460px', minInlineSize: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
        <h1 className="h" style={{ margin: 0, fontSize: 28, alignSelf: 'stretch' }}>{t('draw.title')}</h1>
        <div style={{ inlineSize: '100%', maxInlineSize: 520 }}>
          <SpinWheel teams={wheelTeams} rotation={spinState.rotation} spinning={spinState.spinning} highlightId={spinState.revealId} event={event} size="100%" />
        </div>
        <div role="status" aria-live="polite" className="h" style={{ minBlockSize: 40, fontSize: 26, color: reveal ? (revealRed ? th.a : th.b) : 'var(--muted)', textAlign: 'center' }}>
          {reveal ? t(revealRed ? 'draw.gotRed' : 'draw.gotBlue', { team: '\u2068' + reveal.name + '\u2069' }) : turning ? t('draw.turning') : fresh ? t('draw.ready', { n: chosenIds.length }) : view.pool.length ? t('draw.onWheel', { n: view.pool.length }) : t('draw.allDrawn')}
        </div>
        <button type="button" className="h" onClick={spin} disabled={busy || turning || (fresh ? chosenIds.length < 2 : view.pool.length === 0)}
          style={{ inlineSize: '100%', maxInlineSize: 420, minBlockSize: 68, fontSize: 26, border: 0, background: th.a, color: '#fff' }}>
          {t('draw.spin')}
        </button>
        <button type="button" className="btn-ghost" onClick={undo} disabled={busy || turning || view.drawn.length === 0}>{t('draw.undo')}</button>
      </section>

      <aside style={{ flex: '1 1 320px', minInlineSize: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <section className="card stack">
          <h2 style={{ margin: 0, fontSize: 18 }}>{t('draw.step1')}</h2>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn-ghost btn-sm" onClick={() => setPicked(new Set(teams.map((x) => x.id)))}>{t('draw.all')}</button>
            <button type="button" className="btn-ghost btn-sm" onClick={() => setPicked(new Set())}>{t('draw.none')}</button>
            <span className="small muted">{t('draw.chosen', { n: chosen.size })}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(140px,1fr))', gap: 4, maxBlockSize: compact ? 180 : 260, overflow: 'auto' }}>
            {teams.map((x) => (
              <label key={x.id} className="check" style={{ minBlockSize: 36 }}>
                <input type="checkbox" checked={chosen.has(x.id)} onChange={() => toggle(x.id)} /><bdi>{x.name}</bdi>
              </label>
            ))}
          </div>
          <button type="button" className="btn" onClick={fill} disabled={busy || turning || chosen.size < 2}>{t('draw.fill')}</button>
          {(view.pool.length > 0 || view.drawn.length > 0) && <div className="small muted">{t('draw.fillNote')}</div>}
        </section>

        <section className="card stack">
          <h2 style={{ margin: 0, fontSize: 18 }}>{t('draw.step2')}</h2>
          <DrawPairs drawn={spinState.drawn} teams={byId} event={event} revealId={spinState.revealId} />
        </section>

        <section className="card stack">
          <h2 style={{ margin: 0, fontSize: 18 }}>{t('draw.step3')}</h2>
          <label className="lbl">{t('fight.round')}<input className="in" value={round} maxLength={40} onChange={(e) => setRound(e.target.value)} /></label>
          <button type="button" className="btn" onClick={save} disabled={busy || turning || fullPairs === 0}>{t('draw.save', { n: fullPairs })}</button>
          <div className="small muted">{t('draw.saveNote')}</div>
        </section>

        {!compact && (
          <section className="card small stack" style={{ gap: 6 }}>
            <h2 style={{ margin: 0, fontSize: 16 }}>{t('draw.obs')}</h2>
            <div dir="ltr" style={{ background: '#f2f3f5', padding: '8px 10px', wordBreak: 'break-all' }}>{obsUrl}</div>
            <button type="button" className="btn-ghost btn-sm" onClick={() => navigator.clipboard?.writeText(obsUrl)}>{t('app.copy')}</button>
            <div className="muted">{t('draw.obsHelp')}</div>
          </section>
        )}
      </aside>
      {toast && <div className="toast" role="alert">{toast}</div>}
    </div>
  );
}
