// Finals bracket: public page (/bracket/:slug) and OBS source (/overlay/:slug/bracket, transparent,
// scaled to fit). Updates live when a finals fight finishes or the seeding changes.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useI18n } from '../i18n.js';
import { createSocket } from '../lib/socket.js';
import { themeOf } from '../lib/theme.js';
import Logo from '../components/Logo.jsx';
import BracketTree, { bracketSize } from '../components/BracketTree.jsx';
import { useFollowOnAir } from '../hooks/useFollowOnAir.js';

export function useBracketLive(slug) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(async () => {
    const res = await fetch(`/api/live/${encodeURIComponent(slug)}/bracket`, { cache: 'no-store' });
    if (!res.ok) throw new Error(res.status === 404 ? 'NOT_FOUND' : 'INTERNAL');
    const d = await res.json();
    setData(d);
    return d;
  }, [slug]);
  const statuses = useRef(new Map());
  useEffect(() => {
    let alive = true;
    let socket = null;
    const refresh = () => alive && load().catch(() => {});
    load()
      .then((d) => {
        if (!alive) return;
        socket = createSocket({});
        socket.joinRoom(`event:${d.event.id}:public`, {}, refresh);
        for (const ev of ['bracket:changed', 'leaderboard:changed', 'screen:changed']) socket.on(ev, refresh);
        // A finals fight going live or ending changes how its card looks.
        socket.on('match:state', (s) => {
          if (statuses.current.get(s.matchId) !== s.status) {
            statuses.current.set(s.matchId, s.status);
            refresh();
          }
        });
      })
      .catch((e) => alive && setError(e.message));
    const poll = setInterval(refresh, 30_000);
    return () => {
      alive = false;
      clearInterval(poll);
      socket?.close();
    };
  }, [load]);
  return { data, error };
}

export default function BracketScreen({ obs = false }) {
  const { slug } = useParams();
  useFollowOnAir(slug);
  const [params] = useSearchParams();
  const { data, error } = useBracketLive(slug);
  const { t, setLang } = useI18n();
  const wantLang = params.get('lang') ?? data?.event.language;
  useEffect(() => {
    if (wantLang) setLang(wantLang, { remember: false });
  }, [wantLang, setLang]);
  useEffect(() => {
    if (data) document.title = `${t('finals.title')} · ${data.event.name}`;
  }, [data, t]);

  if (obs) return <ObsBracket data={data} />;
  if (error) return <div style={{ padding: 24 }}>{t('app.notFound')}</div>;
  if (!data) return <div style={{ padding: 24 }} className="muted">{t('app.loading')}</div>;
  const ev = data.event;
  const th = themeOf(ev);
  return (
    <div style={{ minBlockSize: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header style={{ background: th.c, color: '#fff', padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 12 }}>
        {ev.logoUrl && <Logo url={ev.logoUrl} size={40} />}
        <div className="grow">
          <h1 className="h" style={{ margin: 0, fontSize: 21, lineHeight: 1.2 }}><bdi>{ev.name}</bdi></h1>
          <div style={{ fontSize: 13, color: 'var(--muted-2)' }}>{data.bracket?.name || t('finals.title')}</div>
        </div>
      </header>
      <main style={{ padding: 16, overflowX: 'auto' }}>
        {data.bracket ? <BracketTree bracket={data.bracket} event={ev} /> : <div className="card muted">{t('finals.none')}</div>}
      </main>
      <footer style={{ marginBlockStart: 'auto', padding: '20px 16px', textAlign: 'center', fontSize: 13, color: 'var(--muted)' }}>
        <Link to={`/live/${ev.slug}`} style={{ fontWeight: 600 }}>{t('nav.live')}</Link>
        <div style={{ marginBlockStart: 6 }}>{t('public.auto')}</div>
      </footer>
    </div>
  );
}

// OBS: transparent page, the bracket scaled to fit the browser source with a small margin.
function ObsBracket({ data }) {
  const { t } = useI18n();
  const [win, setWin] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    document.body.style.overflow = 'hidden';
    document.body.style.cursor = 'none';
    const onResize = () => setWin({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  if (!data?.bracket) return null;
  const th = themeOf(data.event);
  const size = bracketSize(data.bracket);
  const titleH = 60;
  const scale = Math.min((win.w * 0.94) / size.width, (win.h * 0.94) / (size.height + titleH));
  return (
    <div style={{ position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ transform: `scale(${scale})`, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <div style={{ background: th.c, color: '#fff', padding: '8px 30px 10px', marginBlockEnd: 14, clipPath: 'polygon(12px 0,calc(100% - 12px) 0,100% 100%,0 100%)' }}>
          <h1 className="h" style={{ margin: 0, fontSize: 26, lineHeight: 1.3 }}><bdi>{data.bracket.name || `${t('finals.title')} · ${data.event.name}`}</bdi></h1>
        </div>
        <BracketTree bracket={data.bracket} event={data.event} dark />
      </div>
    </div>
  );
}
