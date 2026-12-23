// The draw on a big screen: /overlay/:slug/draw for OBS (transparent, 1920 x 1080) and
// /draw/:slug for a normal browser. It turns with the same spin as the admin's wheel.
import { useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { createSocket } from '../lib/socket.js';
import { useI18n } from '../i18n.js';
import { useDrawSpin } from '../hooks/useDrawSpin.js';
import SpinWheel from '../components/SpinWheel.jsx';
import DrawPairs from '../components/DrawPairs.jsx';
import { themeOf } from '../lib/theme.js';
import { useFollowOnAir } from '../hooks/useFollowOnAir.js';

function useScale() {
  const [s, setS] = useState(1);
  useEffect(() => {
    const on = () => setS(Math.min(window.innerWidth / 1920, window.innerHeight / 1080));
    on();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return s;
}

export default function DrawScreen({ obs = false }) {
  const { slug } = useParams();
  useFollowOnAir(slug);
  const [params] = useSearchParams();
  const { t, setLang } = useI18n();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const scale = useScale();

  useEffect(() => {
    let alive = true;
    let socket = null;
    const load = () => fetch(`/api/live/${encodeURIComponent(slug)}/draw`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject(new Error('NOT_FOUND'))));
    load()
      .then((d) => {
        if (!alive) return;
        setData(d);
        socket = createSocket({});
        socket.joinRoom(`event:${d.event.id}:public`, {}, () => load().then((x) => alive && setData((cur) => ({ ...x, draw: cur?.draw?.seq > x.draw.seq ? cur.draw : x.draw }))).catch(() => {}));
        socket.on('draw:state', (v) => alive && setData((cur) => (cur ? { ...cur, draw: { ...v, teams: v.teams ?? cur.draw.teams } } : cur)));
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
      socket?.close();
    };
  }, [slug]);

  const wantLang = params.get('lang') ?? data?.event.language;
  useEffect(() => {
    if (wantLang) setLang(wantLang, { remember: false });
  }, [wantLang, setLang]);
  useEffect(() => {
    if (obs) document.documentElement.style.background = 'transparent';
  }, [obs]);

  const view = data?.draw ?? null;
  const spin = useDrawSpin(view);
  const teams = view?.teams ?? {};
  // No draw started yet: show every team on the wheel, so the screen is never blank.
  const fresh = !!view && view.pool.length === 0 && view.drawn.length === 0 && spin.phase === 'idle';
  const wheelTeams = useMemo(() => (fresh ? Object.keys(teams).map(Number) : spin.pool).map((id) => teams[id]).filter(Boolean), [fresh, spin.pool, teams]);
  if (error) return obs ? null : <div style={{ padding: 24 }}>{t('app.notFound')}</div>;
  if (!data) return null;
  const ev = data.event;
  const th = themeOf(ev);
  const reveal = spin.revealId ? teams[spin.revealId] : null;
  const revealRed = spin.revealId && view.drawn.indexOf(spin.revealId) % 2 === 0;

  return (
    <div style={{ position: 'fixed', inset: 0, background: obs ? 'transparent' : th.c, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      <div style={{ inlineSize: 1920, blockSize: 1080, flex: 'none', transform: `scale(${scale})`, display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '40px 80px', gap: 24 }}>
        <div style={{ background: th.c, color: '#fff', padding: '10px 44px 12px', clipPath: 'polygon(14px 0,calc(100% - 14px) 0,100% 100%,0 100%)', border: obs ? undefined : '2px solid rgba(255,255,255,.2)' }}>
          <h1 className="h" style={{ margin: 0, fontSize: 34 }}><bdi>{ev.name}</bdi> · {t('draw.title')}</h1>
        </div>
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 80, inlineSize: '100%', justifyContent: 'center' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18 }}>
            <SpinWheel teams={wheelTeams} rotation={spin.rotation} spinning={spin.spinning} highlightId={spin.revealId} event={ev} size={700} />
            <div className="h" style={{ minBlockSize: 64, fontSize: 48, color: '#fff', background: reveal ? (revealRed ? th.a : th.b) : 'transparent', padding: reveal ? '4px 36px 8px' : 0, clipPath: 'polygon(14px 0,calc(100% - 14px) 0,100% 100%,0 100%)' }}>
              {reveal && <bdi className="draw-pop" style={{ display: 'inline-block' }}>{reveal.name}</bdi>}
            </div>
          </div>
          <div style={{ inlineSize: 760, maxBlockSize: 860, overflow: 'hidden' }}>
            <DrawPairs drawn={spin.drawn} teams={teams} event={ev} big revealId={spin.revealId} />
          </div>
        </div>
      </div>
    </div>
  );
}
