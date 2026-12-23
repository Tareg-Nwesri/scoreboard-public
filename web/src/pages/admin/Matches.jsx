import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { get, post } from '../../lib/api.js';
import { sendAction } from '../../lib/actions.js';
import { useI18n } from '../../i18n.js';
import { useToast } from '../../hooks/useToast.js';
import { formatNumber } from '../../lib/format.js';
import { Field, Page, ErrorLine, Split, Tabs } from '../../components/Field.jsx';

export default function Matches() {
  const { event, socket, reloadEvent } = useOutletContext();
  const { t } = useI18n();
  const nav = useNavigate();
  const [list, setList] = useState([]);
  const [form, setForm] = useState({ teamAId: '', teamBId: '', roundLabel: '', minutes: '', scorerMode: '' });
  const [err, setErr] = useState(null);
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [toast, showToast] = useToast();

  const load = useCallback(() => event && get(`/events/${event.id}/matches`).then(setList), [event]);
  useEffect(() => {
    load();
  }, [load]);
  if (!event) return <p className="muted">{t('app.loading')}</p>;
  const teams = Object.fromEntries(event.teams.map((x) => [x.id, x]));

  const create = async (e) => {
    e.preventDefault();
    setErr(null);
    try {
      await post(`/events/${event.id}/matches`, {
        teamAId: Number(form.teamAId), teamBId: Number(form.teamBId), roundLabel: form.roundLabel || null,
        ...(form.minutes ? { timerLengthMs: Math.round(Number(form.minutes) * 60000) } : {}),
        ...(form.scorerMode ? { scorerMode: form.scorerMode } : {}),
      });
      setForm({ ...form, teamAId: '', teamBId: '' });
      load();
    } catch (ex) {
      setErr(ex);
    }
  };
  const action = async (name, m) => {
    const ack = await sendAction(socket, name, { matchId: m.id });
    if (!ack?.ok) return showToast(ack?.error?.message ?? t(`errors.${ack?.error?.code}`));
    await load();
    if (name === 'match:show' || name === 'match:reopen') {
      await reloadEvent();
      nav('/admin');
    }
  };

  const LIVE = ['on_screen', 'running', 'paused', 'ko_pending', 'judging'];
  const groups = {
    all: (m) => m.status !== 'cancelled' || filter === 'all',
    live: (m) => LIVE.includes(m.status),
    upcoming: (m) => m.status === 'scheduled',
    done: (m) => m.status === 'finished',
  };
  const tabs = [['all', 'fAll'], ['live', 'fLive'], ['upcoming', 'fUpcoming'], ['done', 'fDone']].map(([id, k]) => ({ id, label: t(`matches.${k}`), count: formatNumber(list.filter(groups[id]).length, event.digits) }));
  const name = (id) => teams[id]?.name ?? '';
  const shown = list.filter(groups[filter]).filter((m) => !q || name(m.teamAId).includes(q) || name(m.teamBId).includes(q));
  const teamCell = (id, color) => (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><span className="dot" style={{ background: color }} /><bdi>{name(id)}</bdi></span>
  );

  const main = (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1 className="h" style={{ margin: 0, fontSize: 30 }}>{t('matches.title')}</h1>
        <input className="in search" type="search" placeholder={t('matches.search')} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <Tabs items={tabs} value={filter} onChange={setFilter} />
      <section className="card scroll-x" style={{ padding: 0 }}>
        {shown.length === 0 && <div className="muted" style={{ padding: 16 }}>{t('matches.empty')}</div>}
        {shown.length > 0 && (
          <table className="tbl tbl-stack">
            <thead><tr><th>{t('matches.order')}</th><th>{t('matches.round')}</th><th>{t('matches.teams')}</th><th>{t('matches.status')}</th><th>{t('matches.result')}</th><th /></tr></thead>
            <tbody>
              {shown.map((m) => (
                <tr key={m.id} style={{ opacity: m.status === 'cancelled' ? 0.45 : 1 }}>
                  <td className="code">{t('public.matchCode', { n: formatNumber(m.orderNo, event.digits) })}</td>
                  <td><bdi>{m.roundLabel}</bdi></td>
                  <td className="cell-wide" style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{teamCell(m.teamAId, 'var(--red)')} <span className="muted" style={{ marginInline: 6, fontWeight: 400 }}>{t('app.vs')}</span> {teamCell(m.teamBId, 'var(--blue)')}</td>
                  <td><span className={`pill ${LIVE.includes(m.status) ? 'pill-live' : ''}`}>{t(`status.${m.status}`)}</span></td>
                  <td className={`small${m.status === 'finished' ? '' : ' cell-empty'}`} style={{ fontWeight: 600 }}>{m.status === 'finished' ? (m.winnerTeamId ? <><bdi>{name(m.winnerTeamId)}</bdi> · {t(`win.${m.winMethod}`)}</> : t('win.draw')) : '—'}</td>
                  <td className="cell-actions" style={{ textAlign: 'end', whiteSpace: 'nowrap' }}>
                    {LIVE.includes(m.status) && <Link to="/admin" className="btn btn-sm" style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none', minBlockSize: 36 }}>{t('matches.openLive')}</Link>}
                    {m.status === 'scheduled' && <button type="button" className="btn btn-sm" onClick={() => action('match:show', m)}>{t('matches.show')}</button>}{' '}
                    {['scheduled', 'on_screen'].includes(m.status) && <button type="button" className="btn-ghost btn-sm" onClick={() => confirm(t('matches.cancel') + '?') && action('match:cancel', m)}>{t('matches.cancel')}</button>}{' '}
                    {m.status === 'finished' && <button type="button" className="btn-ghost btn-sm" onClick={() => confirm(t('live.reopenQ')) && action('match:reopen', m)}>{t('live.reopen')}</button>}{' '}
                    {['finished'].includes(m.status) && <Link to={`/admin/history/${m.id}`} className="btn-ghost btn-sm" style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none', color: 'var(--ink)', minBlockSize: 36, fontWeight: 600 }}>{t('matches.history')}</Link>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );

  const side = event.teams.length < 2 ? <div className="muted">{t('matches.needTeams')}</div> : (
    <form className="stack" onSubmit={create}>
      <h2>{t('matches.new')}</h2>
      <Field label={t('matches.teamA')}>
        <select className="in" value={form.teamAId} onChange={(e) => setForm({ ...form, teamAId: e.target.value })} required>
          <option value="" />
          {event.teams.map((x) => <option key={x.id} value={x.id} disabled={String(x.id) === form.teamBId}>{x.name}</option>)}
        </select>
      </Field>
      <Field label={t('matches.teamB')}>
        <select className="in" value={form.teamBId} onChange={(e) => setForm({ ...form, teamBId: e.target.value })} required>
          <option value="" />
          {event.teams.map((x) => <option key={x.id} value={x.id} disabled={String(x.id) === form.teamAId}>{x.name}</option>)}
        </select>
      </Field>
      <div className="row" style={{ alignItems: 'flex-end', flexWrap: 'nowrap' }}>
        <Field label={t('matches.round')} style={{ flex: 1, minInlineSize: 0 }}><input className="in" value={form.roundLabel} onChange={(e) => setForm({ ...form, roundLabel: e.target.value })} maxLength={40} /></Field>
        <Field label={t('matches.length')} style={{ flex: 1, minInlineSize: 0 }}><input className="in" type="number" step="0.5" min="0.5" placeholder={String(event.timerDefaultMs / 60000)} value={form.minutes} onChange={(e) => setForm({ ...form, minutes: e.target.value })} /></Field>
      </div>
      <Field label={t('matches.mode')}>
        <select className="in" value={form.scorerMode} onChange={(e) => setForm({ ...form, scorerMode: e.target.value })}>
          <option value="">{t(`modes.${event.scorerMode}`)}</option>
          {['single', 'shared', 'separate'].filter((m) => m !== event.scorerMode).map((m) => <option key={m} value={m}>{t(`modes.${m}`)}</option>)}
        </select>
      </Field>
      <div className="small muted">{t('matches.sameTeam')}</div>
      <button className="btn" style={{ inlineSize: '100%' }}>{t('matches.add')}</button>
      <ErrorLine error={err} t={t} />
    </form>
  );

  return (
    <Page>
      <Split main={main} side={side} />
      {toast && <div className="toast" role="alert">{toast}</div>}
    </Page>
  );
}
