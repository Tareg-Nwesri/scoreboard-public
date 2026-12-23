import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { get } from '../../lib/api.js';
import { sendAction } from '../../lib/actions.js';
import { useI18n } from '../../i18n.js';
import { useToast } from '../../hooks/useToast.js';
import { formatNumber, formatTime } from '../../lib/format.js';
import { Page } from '../../components/Field.jsx';
import { describe } from './LiveControl.jsx';

export default function History() {
  const { event, socket } = useOutletContext();
  const { matchId } = useParams();
  const nav = useNavigate();
  const { t, lang } = useI18n();
  const [matches, setMatches] = useState([]);
  const [rows, setRows] = useState([]);
  const [toast, showToast] = useToast();
  const id = matchId ? Number(matchId) : null;

  useEffect(() => {
    if (event) get(`/events/${event.id}/matches`).then(setMatches).catch(() => {});
  }, [event]);
  const load = useCallback(() => id && get(`/matches/${id}/history`).then(setRows).catch(() => setRows([])), [id]);
  useEffect(() => {
    load();
  }, [load]);
  const teamsById = useMemo(() => Object.fromEntries((event?.teams ?? []).map((x) => [x.id, x])), [event]);
  if (!event) return <p className="muted">{t('app.loading')}</p>;

  const undo = async (e) => {
    const ack = await sendAction(socket, 'score:undo', { matchId: id, eventId: e.id });
    if (!ack?.ok) showToast(ack?.error?.message ?? t(`errors.${ack?.error?.code}`));
    load();
  };

  return (
    <Page title={t('history.title')}>
      <div className="card">
        <select className="in" value={id ?? ''} onChange={(e) => nav(`/admin/history/${e.target.value}`)} style={{ maxInlineSize: 480 }}>
          <option value="">{t('history.pick')}</option>
          {matches.filter((m) => m.status !== 'scheduled').map((m) => (
            <option key={m.id} value={m.id}>{formatNumber(m.orderNo, event.digits)} · {teamsById[m.teamAId]?.name} {t('app.vs')} {teamsById[m.teamBId]?.name}</option>
          ))}
        </select>
      </div>
      {id && (
        <section className="card scroll-x">
          <table className="tbl">
            <thead><tr><th>{t('history.when')}</th><th>{t('history.who')}</th><th>{t('history.what')}</th><th>v</th><th /></tr></thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id} style={{ opacity: e.reversed ? 0.5 : 1 }}>
                  <td dir="ltr" className="muted" style={{ textAlign: 'end' }}>{formatTime(e.createdAt, lang)}</td>
                  <td><bdi>{e.actorName === 'admin' ? t('history.admin') : e.actorName === 'system' ? t('history.system') : e.actorName}</bdi></td>
                  <td>{describe(e, t, teamsById)}{e.reversed && <span className="pill" style={{ marginInlineStart: 8 }}>{t('history.undone')}</span>}</td>
                  <td className="muted small">{e.matchVersion}</td>
                  <td>{['set', 'add', 'correct'].includes(e.kind) && !e.reversed && <button type="button" className="btn-ghost btn-sm" onClick={() => undo(e)}>{t('history.undo')}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {toast && <div className="toast" role="alert">{toast}</div>}
    </Page>
  );
}
