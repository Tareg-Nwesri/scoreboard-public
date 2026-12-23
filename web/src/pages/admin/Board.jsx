// Admin: today's leaderboard, manual points, reset the day (saved first), browse and rename saved days.
import { useCallback, useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { get, post, put } from '../../lib/api.js';
import { useI18n } from '../../i18n.js';
import { useToast } from '../../hooks/useToast.js';
import { dayTitle, dayDate } from '../../hooks/useLeaderboard.js';
import { Page, ErrorLine, Split } from '../../components/Field.jsx';
import LeaderboardTable from '../../components/LeaderboardTable.jsx';
import { useNarrow } from '../../hooks/useNarrow.js';
import ManualPoints from '../../components/ManualPoints.jsx';

export default function AdminBoard() {
  const { event, socket } = useOutletContext();
  const { t, lang } = useI18n();
  const narrow = useNarrow();
  const [dayId, setDayId] = useState(null);
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [toast, showToast] = useToast();

  const load = useCallback(() => {
    if (!event) return Promise.resolve();
    return get(`/events/${event.id}/leaderboard${dayId ? `?day=${dayId}` : ''}`).then(setData).catch(setErr);
  }, [event, dayId]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (!socket) return undefined;
    socket.on('leaderboard:changed', load);
    return () => socket.off('leaderboard:changed', load);
  }, [socket, load]);
  if (!event || !data) return <p className="muted">{t('app.loading')}</p>;

  const today = data.days.find((d) => d.closedAt == null);
  const isToday = data.day.closedAt == null;
  const reset = async (label) => {
    setErr(null);
    try {
      const r = await post(`/events/${event.id}/leaderboard/reset`, { dayId: today.id, label: label || null });
      setConfirming(false);
      setDayId(null);
      setData(r);
      showToast(t('board.resetDone'));
    } catch (ex) {
      setConfirming(false);
      setErr(ex);
      load();
    }
  };
  const rename = async (d) => {
    const label = prompt(t('board.resetLabel'), d.label ?? '');
    if (label === null) return;
    try {
      await put(`/events/${event.id}/leaderboard/days/${d.id}`, { label: label.trim() || null });
      load();
    } catch (ex) {
      setErr(ex);
    }
  };
  const base = location.origin;

  const main = (
    <>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
        <h1 className="h" style={{ margin: 0, fontSize: 30 }}>{dayTitle(data.day, t, lang)}</h1>
        <span className="small muted">{t('board.title')} · {isToday ? t('board.since', { time: dayDate(data.day.startedAt, lang) }) : `${dayDate(data.day.startedAt, lang)} – ${dayDate(data.day.closedAt, lang)}`}</span>
      </div>
      {data.rows.length === 0 ? <div className="card muted">{t('board.empty')}</div> : <LeaderboardTable rows={data.rows} digits={event.digits} size={narrow ? 'compact' : 'page'} />}
      {isToday && !data.rows.some((r) => r.played > 0 || r.manual) && <div className="small muted">{t('board.noMatches')}</div>}
      <ErrorLine error={err} t={t} />
      {isToday && data.rows.length > 0 && <div className="card"><ManualPoints event={event} socket={socket} onToast={showToast} /></div>}
    </>
  );

  const side = (
    <div className="stack">
      {isToday && data.rows.length > 0 && (
        <>
          <h2>{t('manual.title')}</h2>
          <div className="small muted">{t('manual.body')}</div>
          <button type="button" className="btn" onClick={() => document.getElementById('manual-points')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>{t('manual.open')}</button>
        </>
      )}
      <h2 style={{ marginBlockStart: 12 }}>{t('board.reset')}</h2>
      <div className="small muted">{t('board.resetBody')}</div>
      <button type="button" className="btn-red" onClick={() => setConfirming(true)}>{t('board.reset')}</button>

      <h2 style={{ marginBlockStart: 12 }}>{t('board.days')}</h2>
      <div>
        {data.days.map((d) => {
          const on = d.id === data.day.id;
          return (
            <div key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderBlockStart: '1px solid var(--line)' }}>
              <button type="button" className="link-btn" style={{ flex: 1, textAlign: 'start', color: on ? 'var(--ink)' : 'var(--blue-ink)' }} aria-pressed={on} onClick={() => setDayId(d.closedAt == null ? null : d.id)}>
                {on && '● '}{d.closedAt == null ? t('board.today') : dayTitle(d, t, lang)}
                <div className="small muted" style={{ fontWeight: 400 }}>{dayDate(d.startedAt, lang)}</div>
              </button>
              {d.closedAt != null && <button type="button" className="btn-ghost btn-sm" onClick={() => rename(d)}>{t('board.rename')}</button>}
            </div>
          );
        })}
      </div>

      <h2 style={{ marginBlockStart: 12 }}>{t('board.links')}</h2>
      {[[t('board.obs'), `${base}/overlay/${event.slug}/board`], [t('board.publicLink'), `${base}/board/${event.slug}`]].map(([label, url]) => (
        <div key={url} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="small grow">{label}</span>
          <button type="button" className="btn-ghost btn-sm" onClick={() => navigator.clipboard?.writeText(url).then(() => showToast(t('app.copied')))}>{t('app.copy')}</button>
        </div>
      ))}
    </div>
  );

  return (
    <Page>
      <Split main={main} side={side} />
      {confirming && <ResetModal onCancel={() => setConfirming(false)} onConfirm={reset} t={t} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </Page>
  );
}

function ResetModal({ onCancel, onConfirm, t }) {
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    await onConfirm(label.trim());
    setBusy(false);
  };
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(17,19,24,.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 40, padding: 16 }} onClick={onCancel}>
      <form role="dialog" aria-modal="true" className="card stack" style={{ inlineSize: '100%', maxInlineSize: 440, borderBlockStart: '4px solid var(--red)' }} onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2 className="h" style={{ margin: 0, fontSize: 22 }}>{t('board.resetTitle')}</h2>
        <div className="small muted">{t('board.resetBody')}</div>
        <label className="lbl">{t('board.resetLabel')}
          <input className="in" value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} autoFocus />
        </label>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn-ghost" onClick={onCancel}>{t('app.cancel')}</button>
          <button className="btn-red" disabled={busy}>{t('board.resetConfirm')}</button>
        </div>
      </form>
    </div>
  );
}
