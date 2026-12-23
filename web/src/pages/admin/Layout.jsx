// Admin frame: top bar with the event name and sections, the chosen event, one admin socket.
import { useCallback, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { get, post } from '../../lib/api.js';
import { useI18n } from '../../i18n.js';
import { useSocket } from '../../hooks/useSocket.js';
import ConnectionBadge from '../../components/ConnectionBadge.jsx';
import { useNarrow } from '../../hooks/useNarrow.js';

// dock: the OBS Custom Browser Dock version (/admin/dock, admin login required like all of /admin): live control only, a one-line top bar.
export default function Layout({ dock = false }) {
  const { t, lang, setLang } = useI18n();
  const nav = useNavigate();
  const [ready, setReady] = useState(false);
  const [events, setEvents] = useState([]);
  const [eventId, setEventIdState] = useState(() => Number(localStorage.getItem('sb.eventId')) || null);
  const [event, setEvent] = useState(null);
  const { socket, status } = useSocket({ as: 'admin' }, ready);
  // Phones: the sections live in a drawer behind a menu button.
  const narrow = useNarrow();
  const [menuOpen, setMenuOpen] = useState(false);
  const pathname = useLocation().pathname.replace(/(.)\/+$/, '$1');
  useEffect(() => setMenuOpen(false), [pathname, narrow]);
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKey = (e) => e.key === 'Escape' && setMenuOpen(false);
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [menuOpen]);

  useEffect(() => {
    get('/auth/me')
      .then((me) => {
        if (me.role !== 'admin') throw new Error();
        setReady(true);
        return get('/events');
      })
      .then((list) => {
        setEvents(list);
        const active = list.filter((e) => !e.archivedAt);
        if (!active.length) nav('/admin/events', { replace: true });
        else if (!list.some((e) => e.id === eventId)) setEventIdState(active[0].id);
      })
      .catch(() => nav(dock ? '/admin/login?next=/admin/dock' : '/admin/login', { replace: true }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const reloadEvent = useCallback(async () => {
    if (!eventId) return;
    try {
      setEvent(await get(`/events/${eventId}`));
    } catch {
      setEvent(null);
    }
  }, [eventId]);
  useEffect(() => {
    reloadEvent();
  }, [reloadEvent]);

  useEffect(() => {
    if (!socket || !eventId) return undefined;
    const room = `event:${eventId}:staff`;
    socket.joinRoom(room);
    const onEvent = (p) => p.event.id === eventId && setEvent((cur) => (cur ? { ...cur, ...p.event, teams: cur.teams.map((tm) => ({ ...tm, ...p.teams.find((x) => x.id === tm.id) })) } : cur));
    const onScreen = ({ matchId }) => setEvent((cur) => (cur ? { ...cur, onScreenMatchId: matchId } : cur));
    socket.on('event:state', onEvent);
    socket.on('screen:changed', onScreen);
    return () => {
      socket.leaveRoom(room);
      socket.off('event:state', onEvent);
      socket.off('screen:changed', onScreen);
    };
  }, [socket, eventId]);

  const setEventId = (id) => {
    localStorage.setItem('sb.eventId', String(id));
    setEventIdState(id);
    nav('/admin');
  };
  const reloadEvents = async () => setEvents(await get('/events'));
  const logout = async () => {
    await post('/auth/logout');
    nav('/admin/login');
  };

  if (!ready) return null;
  const links = [
    ['/admin', 'nav.live', true], ['/admin/matches', 'nav.matches'], ['/admin/teams', 'nav.teams'], ['/admin/criteria', 'nav.criteria'],
    ['/admin/referees', 'nav.referees'], ['/admin/board', 'nav.board'], ['/admin/draw', 'nav.draw'], ['/admin/finals', 'nav.finals'], ['/admin/history', 'nav.history'], ['/admin/settings', 'nav.settings'], ['/admin/events', 'nav.events'],
  ];
  const current = links.find(([to, , end]) => (end ? pathname === to : pathname.startsWith(to)));
  const navList = (
    <nav id="adm-nav" aria-label={t('app.title')} className="adm-nav">
      {links.map(([to, key, end]) => (
        <NavLink key={to} to={to} end={end} className="adm-link">{t(key)}</NavLink>
      ))}
    </nav>
  );
  const tools = (
    <div className="adm-tools">
      <ConnectionBadge status={status} />
      <button type="button" className="adm-tool" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} lang={lang === 'ar' ? 'en' : 'ar'} style={{ border: '1px solid #3a3f47' }}>{t('app.switchLang')}</button>
      <button type="button" className="adm-tool" onClick={logout}>{t('nav.logout')}</button>
    </div>
  );
  if (dock) {
    return (
      <div style={{ minBlockSize: '100vh', background: 'var(--bg)' }}>
        <header className="adm-top dock-top">
          <span className="h adm-brand"><bdi>{event?.name ?? t('app.title')}</bdi></span>
          <span className={`adm-dot adm-dot-${status}`} title={t(`conn.${status}`)} />
          <a className="dock-full" href="/admin" target="_blank" rel="noreferrer">{t('live.dockOpenFull')} ↗</a>
        </header>
        <div className="adm-body dock-body">
          <Outlet context={{ event, eventId, events, setEventId, reloadEvent, reloadEvents, socket, status, role: 'admin', dock: true }} />
        </div>
      </div>
    );
  }
  return (
    <div style={{ minBlockSize: '100vh', background: 'var(--bg)' }}>
      <header className="adm-top">
        <span className="h adm-brand"><bdi>{event?.name ?? t('app.title')}</bdi></span>
        {narrow ? (
          <>
            {current && <span className="adm-current">{t(current[1])}</span>}
            <span className={`adm-dot adm-dot-${status}`} aria-hidden="true" />
            <button type="button" className="adm-menu-btn" aria-expanded={menuOpen} aria-controls="adm-drawer" aria-label={t('nav.menu')} onClick={() => setMenuOpen(true)}>
              <span aria-hidden="true" className="adm-burger"><i /><i /><i /></span>
            </button>
          </>
        ) : (
          <>
            {navList}
            {tools}
          </>
        )}
      </header>
      {narrow && menuOpen && (
        <div className="adm-scrim" onClick={() => setMenuOpen(false)}>
          <div id="adm-drawer" role="dialog" aria-modal="true" aria-label={t('nav.menu')} className="adm-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="adm-drawer-head">
              <span className="h adm-brand"><bdi>{event?.name ?? t('app.title')}</bdi></span>
              <button type="button" className="adm-close" aria-label={t('nav.closeMenu')} onClick={() => setMenuOpen(false)} autoFocus>✕</button>
            </div>
            {navList}
            {tools}
          </div>
        </div>
      )}
      <div className="adm-body">
        <Outlet context={{ event, eventId, events, setEventId, reloadEvent, reloadEvents, socket, status, role: 'admin' }} />
      </div>
    </div>
  );
}
