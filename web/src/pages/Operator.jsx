// Operator console (/op/:secret): the Live control page without setup menus.
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { get } from '../lib/api.js';
import { openStaffLink } from '../lib/staffLink.js';
import { useI18n } from '../i18n.js';
import { useSocket } from '../hooks/useSocket.js';
import ConnectionBadge, { OfflineBanner } from '../components/ConnectionBadge.jsx';
import LiveControl from './admin/LiveControl.jsx';
import ManualPoints from '../components/ManualPoints.jsx';
import { useToast } from '../hooks/useToast.js';



export default function Operator() {
  const { secret } = useParams();
  const { t, lang, setLang } = useI18n();
  const [me, setMe] = useState(null);
  const [error, setError] = useState(null);
  const [event, setEvent] = useState(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [toast, showToast] = useToast();

  useEffect(() => {
    openStaffLink(secret, '/op')
      .then((res) => {
        if (!res) return setError('LINK_INACTIVE');
        if (res.staff.role !== 'operator') return location.replace('/r');
        setLang(res.staff.locale ?? 'ar', { remember: false });
        setMe(res);
      })
      .catch((e) => setError(e.code ?? 'INTERNAL'));
  }, [secret, setLang]);

  const { socket, status } = useSocket({ staffId: me?.staff.id }, !!me);
  const reloadEvent = useCallback(async () => {
    if (!me) return;
    try {
      setEvent(await get(`/events/${me.event.id}`));
    } catch (e) {
      setError(e.code);
    }
  }, [me]);
  useEffect(() => {
    reloadEvent();
  }, [reloadEvent]);

  useEffect(() => {
    if (!socket) return undefined;
    const onEvent = (p) => setEvent((cur) => (cur ? { ...cur, ...p.event, teams: p.teams } : cur));
    const onScreen = ({ matchId }) => setEvent((cur) => (cur ? { ...cur, onScreenMatchId: matchId } : cur));
    const onRevoked = () => {
      sessionStorage.removeItem('sb.staff');
      location.reload();
    };
    socket.on('event:state', onEvent);
    socket.on('screen:changed', onScreen);
    socket.on('auth:revoked', onRevoked);
    return () => {
      socket.off('event:state', onEvent);
      socket.off('screen:changed', onScreen);
      socket.off('auth:revoked', onRevoked);
    };
  }, [socket]);

  if (error) return <div style={{ padding: 24, fontSize: 18, fontWeight: 600 }}>{t(`errors.${error}`)}</div>;
  if (!me || !event) return <div style={{ padding: 24 }} className="muted">{t('referee.linkWorking')}</div>;
  return (
    <div style={{ minBlockSize: '100vh', background: 'var(--bg)' }}>
      <div style={{ background: 'var(--ink)', color: '#fff', padding: '0 20px', display: 'flex', alignItems: 'center', gap: 20, minBlockSize: 56 }}>
        <span className="h grow" style={{ fontSize: 19 }}><bdi>{event.name}</bdi></span>
        <ConnectionBadge status={status} name={me.staff.name} />
        <button type="button" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar', { remember: false })} style={{ background: 'transparent', color: 'var(--muted-2)', border: '1px solid #3a3f47', minBlockSize: 34, fontSize: 14 }}>{t('app.switchLang')}</button>
      </div>
      <OfflineBanner status={status} />
      <div style={{ maxInlineSize: 1240, marginInline: 'auto', padding: 20 }}>
        <LiveControl event={event} socket={socket} role="operator" reloadEvent={reloadEvent} />
        <div style={{ marginBlockStart: 20 }}>
          <button type="button" className={manualOpen ? 'btn-ghost' : 'btn'} aria-expanded={manualOpen} onClick={() => setManualOpen((v) => !v)}>
            {manualOpen ? t('manual.close') : t('manual.open')}
          </button>
          {manualOpen && <div className="card" style={{ marginBlockStart: 12 }}><ManualPoints event={event} socket={socket} onToast={showToast} /></div>}
        </div>
      </div>
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
