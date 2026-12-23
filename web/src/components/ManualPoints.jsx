// Manual leaderboard points (no fight): per team, add or take away points, or set today's total.
// Entries add to fight points and show on every leaderboard screen at once. Used on Admin → Leaderboard
// and on the operator console.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { get, post, del } from '../lib/api.js';
import { useI18n } from '../i18n.js';
import { formatNumber, formatTime } from '../lib/format.js';
import { ErrorLine } from './Field.jsx';

export default function ManualPoints({ event, socket, onToast }) {
  const { t, lang } = useI18n();
  const [board, setBoard] = useState(null);
  const [entries, setEntries] = useState([]);
  const [amounts, setAmounts] = useState({});
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  const base = `/events/${event.id}/leaderboard`;

  const load = useCallback(async () => {
    try {
      const [b, list] = await Promise.all([get(base), get(`${base}/adjustments`)]);
      setBoard(b);
      setEntries(list);
    } catch (ex) {
      setErr(ex);
    }
  }, [base]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (!socket) return undefined;
    socket.on('leaderboard:changed', load);
    return () => socket.off('leaderboard:changed', load);
  }, [socket, load]);

  // Stable order (by name) so rows don't jump while the operator types.
  const rows = useMemo(() => [...(board?.rows ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'ar')), [board]);
  const names = useMemo(() => Object.fromEntries((board?.rows ?? []).map((r) => [r.teamId, r.name])), [board]);
  if (!board) return <ErrorLine error={err} t={t} />;
  const n = (v) => formatNumber(v, event.digits);

  const send = async (teamId, body, key) => {
    setErr(null);
    setBusy(key);
    try {
      const r = await post(`${base}/adjustments`, { teamId, note: note.trim() || null, ...body });
      setBoard(r);
      setAmounts((cur) => ({ ...cur, [teamId]: '' }));
      if (r.adjustment) {
        setEntries((cur) => [r.adjustment, ...cur.filter((e) => e.id !== r.adjustment.id)]);
        onToast?.(t('manual.saved', { team: names[teamId] ?? '' }));
      }
    } catch (ex) {
      setErr(ex);
    } finally {
      setBusy(null);
    }
  };
  const amountOf = (teamId) => {
    const v = Number(String(amounts[teamId] ?? '').replace(',', '.'));
    return amounts[teamId] !== '' && amounts[teamId] != null && Number.isFinite(v) ? v : null;
  };
  const undo = async (a) => {
    setErr(null);
    try {
      await del(`${base}/adjustments/${a.id}`);
      setEntries((cur) => cur.filter((e) => e.id !== a.id));
      load();
    } catch (ex) {
      setErr(ex);
    }
  };
  const signed = (v) => (v > 0 ? `+${n(v)}` : n(v));

  return (
    <section id="manual-points" className="stack" aria-labelledby="manual-title">
      <div>
        <h2 id="manual-title" style={{ margin: 0 }}>{t('manual.title')}</h2>
        <div className="small muted">{t('manual.body')}</div>
      </div>
      <label className="lbl">{t('manual.note')}
        <input className="in" value={note} maxLength={80} onChange={(e) => setNote(e.target.value)} placeholder={t('manual.notePlaceholder')} />
      </label>
      <div className="scroll-x">
        <table className="tbl" style={{ inlineSize: '100%' }}>
          <thead>
            <tr>
              <th>{t('board.team')}</th>
              <th style={{ textAlign: 'center' }}>{t('manual.fights')}</th>
              <th style={{ textAlign: 'center' }}>{t('manual.manual')}</th>
              <th style={{ textAlign: 'center' }}>{t('manual.total')}</th>
              <th>{t('manual.change')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const v = amountOf(r.teamId);
              const key = (k) => `${r.teamId}:${k}`;
              return (
                <tr key={r.teamId}>
                  <td>
                    <span style={{ display: 'inline-block', inlineSize: 10, blockSize: 10, background: r.color, marginInlineEnd: 8 }} />
                    <bdi style={{ fontWeight: 600 }}>{r.name}</bdi>
                  </td>
                  <td className="num" style={{ textAlign: 'center' }}>{n(Math.round((r.points - r.manual) * 10) / 10)}</td>
                  <td className="num" dir="ltr" style={{ textAlign: 'center', color: r.manual ? 'var(--ink)' : 'var(--muted)' }}>{r.manual ? signed(r.manual) : n(0)}</td>
                  <td className="num" style={{ textAlign: 'center', fontWeight: 700, fontSize: 19 }}>{n(r.points)}</td>
                  <td>
                    <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                      <button type="button" className="btn-ghost btn-sm" disabled={!!busy} dir="ltr" onClick={() => send(r.teamId, { points: -1 }, key('m1'))} aria-label={t('manual.minusOne', { team: r.name })}>−1</button>
                      <button type="button" className="btn-ghost btn-sm" disabled={!!busy} dir="ltr" onClick={() => send(r.teamId, { points: 1 }, key('p1'))} aria-label={t('manual.plusOne', { team: r.name })}>+1</button>
                      <input
                        className="in"
                        inputMode="decimal"
                        style={{ inlineSize: 84, minBlockSize: 34 }}
                        value={amounts[r.teamId] ?? ''}
                        onChange={(e) => setAmounts((cur) => ({ ...cur, [r.teamId]: e.target.value }))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && v != null && !busy) send(r.teamId, { points: v }, key('add'));
                        }}
                        aria-label={t('manual.amountFor', { team: r.name })}
                        placeholder="0"
                      />
                      <button type="button" className="btn btn-sm" disabled={v == null || v === 0 || !!busy} onClick={() => send(r.teamId, { points: v }, key('add'))}>{t('manual.add')}</button>
                      <button type="button" className="btn-ghost btn-sm" disabled={v == null || !!busy} onClick={() => send(r.teamId, { setTotal: v }, key('set'))} title={t('manual.setTotalHint')}>{t('manual.setTotal')}</button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ErrorLine error={err} t={t} />

      <h3 style={{ margin: '8px 0 0' }}>{t('manual.entries')}</h3>
      {entries.length === 0 ? (
        <div className="small muted">{t('manual.noEntries')}</div>
      ) : (
        <div>
          {entries.slice(0, 12).map((a) => (
            <div key={a.id} className="row" style={{ gap: 10, padding: '6px 0', borderBlockStart: '1px solid var(--line)', flexWrap: 'nowrap' }}>
              <span className="num" dir="ltr" style={{ inlineSize: 60, textAlign: 'end', fontWeight: 700, color: a.points < 0 ? 'var(--red)' : 'var(--ink)' }}>{signed(a.points)}</span>
              <span className="grow" style={{ minInlineSize: 0 }}>
                <bdi style={{ fontWeight: 600 }}>{names[a.teamId] ?? '—'}</bdi>
                {a.note && <span className="muted"> · <bdi>{a.note}</bdi></span>}
                <div className="small muted">{formatTime(a.createdAt, lang)}{a.createdBy ? ` · ${a.createdBy}` : ''}</div>
              </span>
              <button type="button" className="btn-ghost btn-sm" onClick={() => undo(a)}>{t('manual.undo')}</button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
