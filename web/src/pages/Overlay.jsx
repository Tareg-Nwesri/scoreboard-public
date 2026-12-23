// OBS browser source, 1920 x 1080, transparent. ?layout=full|bar fixes the layout; without it the
// operator's switch (full / bar / hidden) decides. ?lang=en overrides the event language.
// Motion (styles/motion.css): the graphic animates in on load, on a new match, when the operator's
// switch shows it, and when OBS puts the source on air (after ?enterDelay= ms, default 450 = the
// stingers' transition point). It animates out before the operator's switch hides or changes it.
// ?anim=off turns all motion off.
// Full screen, end of match (event setting fullView = auto): "Referee check" while the result is
// being decided, then once the result is confirmed AND this source is on air: final points (5 s),
// the winner reveal (5 s), then the leaderboard until the next match. fullView = off clears the full screen; match | leaderboard
// lets the operator force one view (Live Control switch, key L).
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { usePublic } from '../hooks/usePublic.js';
import { useI18n } from '../i18n.js';
import FaceOffBoard, { BOARD_WIDTH } from '../components/FaceOffBoard.jsx';
import Scorebug from '../components/Scorebug.jsx';
import WinnerCard from '../components/WinnerCard.jsx';
import WinnerReveal from '../components/WinnerReveal.jsx';
import { LeaderboardPanel } from './Board.jsx';
import { useLeaderboard } from '../hooks/useLeaderboard.js';
import { buzz } from '../lib/buzzer.js';
import { themeOf } from '../lib/theme.js';
import '../styles/motion.css';
import { useFollowOnAir } from '../hooks/useFollowOnAir.js';

const OUT_MS = 450;
const FINAL_MS = 5000; // final points of both teams
const WINNER_MS = 5000; // winner reveal

// Is this source on Program? OBS tells Browser sources; outside OBS it is always "on air".
function useObsActive() {
  const [active, setActive] = useState(true);
  useEffect(() => {
    const on = (e) => setActive(!!e.detail?.active);
    window.addEventListener('obsSourceActiveChanged', on);
    return () => window.removeEventListener('obsSourceActiveChanged', on);
  }, []);
  return active;
}

// Final points -> winner -> leaderboard, started once per finished match when the source is on air.
function useFinishSequence(finishedKey, active) {
  const [seq, setSeq] = useState({ key: null, step: null });
  const started = useRef(null);
  const timers = useRef([]);
  useEffect(() => {
    if (!finishedKey) {
      started.current = null;
      timers.current.forEach(clearTimeout);
      timers.current = [];
      setSeq({ key: null, step: null });
      return;
    }
    if (!active || started.current === finishedKey) return;
    started.current = finishedKey;
    timers.current.forEach(clearTimeout);
    setSeq({ key: finishedKey, step: 'final' });
    const step = (name) => () => setSeq((x) => (x.key === finishedKey ? { ...x, step: name } : x));
    timers.current = [setTimeout(step('winner'), FINAL_MS), setTimeout(step('board'), FINAL_MS + WINNER_MS)];
  }, [finishedKey, active]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  return seq.key === finishedKey ? seq.step : null;
}

// Keeps the old layout on screen while its exit plays, then shows the new one (which enters).
function usePresence(target, animate) {
  const [shown, setShown] = useState(target);
  const [phase, setPhase] = useState('in');
  useEffect(() => {
    if (target === shown) {
      setPhase('in');
      return undefined;
    }
    if (!animate || shown === 'hidden') {
      setShown(target);
      setPhase('in');
      return undefined;
    }
    setPhase('out');
    const id = setTimeout(() => {
      setShown(target);
      setPhase('in');
    }, OUT_MS);
    return () => clearTimeout(id);
  }, [target, shown, animate]);
  return [shown, phase];
}

// OBS tells a Browser source when it goes on or off air. Off air: hide at once. On air: stay hidden
// for delayMs (the stinger still covers the screen), then play the entrance.
function useObsEntrance(delayMs) {
  const [onAir, setOnAir] = useState(true);
  const [entry, setEntry] = useState(0);
  useEffect(() => {
    let timer;
    const on = (e) => {
      const shown = e.detail?.visible ?? e.detail?.active;
      clearTimeout(timer);
      setOnAir(false);
      if (shown) {
        timer = setTimeout(() => {
          setEntry((n) => n + 1);
          setOnAir(true);
        }, delayMs);
      }
    };
    window.addEventListener('obsSourceVisibleChanged', on);
    window.addEventListener('obsSourceActiveChanged', on);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('obsSourceVisibleChanged', on);
      window.removeEventListener('obsSourceActiveChanged', on);
    };
  }, [delayMs]);
  return [onAir, entry];
}

export default function Overlay() {
  const { slug } = useParams();
  useFollowOnAir(slug);
  const [params] = useSearchParams();
  const { live, match } = usePublic(slug, 'overlay');
  const fixedLayout = params.get('layout');
  const { data: board } = useLeaderboard(slug, null, { enabled: fixedLayout !== 'bar' });
  const { t, lang: uiLang, setLang } = useI18n();
  const obsActive = useObsActive();
  const [showWinner, setShowWinner] = useState(false);
  const animate = params.get('anim') !== 'off';
  const [onAir, obsEntry] = useObsEntrance(animate ? Number(params.get('enterDelay') ?? 450) || 0 : 0);
  // While the exit plays after the match leaves the screen, keep drawing the last one.
  const lastMatch = useRef(null);
  if (match) lastMatch.current = match;
  // The graphics are drawn for a 1280-wide screen (the mockup) and scaled to the real width,
  // so 1920 x 1080 in OBS gives exactly the mockup's proportions at 1.5x.
  const [scale, setScale] = useState(() => window.innerWidth / 1280);
  useEffect(() => {
    const onResize = () => setScale(window.innerWidth / 1280);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    document.body.style.overflow = 'hidden';
    document.body.style.cursor = 'none';
  }, []);
  const lang = params.get('lang') ?? live?.event.language;
  useEffect(() => {
    if (lang) setLang(lang, { remember: false });
  }, [lang, setLang]);

  // The winner card shows for 10 seconds after the finish.
  const finishedKey = match?.status === 'finished' ? `${match.matchId}:${match.winnerTeamId}` : null;
  useEffect(() => {
    if (!finishedKey) return undefined;
    setShowWinner(true);
    const id = setTimeout(() => setShowWinner(false), 10_000);
    return () => clearTimeout(id);
  }, [finishedKey]);

  const onZero = useCallback(() => buzz(), []);
  const seqStep = useFinishSequence(finishedKey, obsActive);
  // Off (or an old 'hidden' layout) wins over a fixed ?layout= link, so every source clears.
  const wantLayout = !live || live.event.overlayLayout === 'hidden' || live.event.fullView === 'off' ? 'hidden' : (fixedLayout ?? live.event.overlayLayout ?? 'full');
  const fullMode = live?.event.fullView ?? 'auto';
  // What the full screen shows: 'match' (face-off board, incl. referee check and final points),
  // 'winner', or 'board' (leaderboard).
  let fullView = 'match';
  if (fullMode === 'off') fullView = 'none';
  else if (fullMode === 'leaderboard') fullView = 'board';
  else if (fullMode === 'auto' && match?.status === 'finished') fullView = seqStep === 'winner' ? 'winner' : seqStep === 'board' ? 'board' : 'match';
  else if (fullMode === 'auto' && !match) fullView = 'board';
  if (fullView === 'board' && !board) fullView = match ? 'match' : 'none';
  if (fullView !== 'board' && !match) fullView = 'none'; // removed from screen: clear (the old match stays only while its exit plays)
  let target = wantLayout === 'full' ? `full:${fullView}` : match ? wantLayout : 'hidden';
  // 'Leaderboard' chosen on the switch: show it full screen even with no match or with the bar layout
  // (not on a source fixed to ?layout=bar, which never loads the board).
  if (fullMode === 'leaderboard' && wantLayout !== 'hidden' && fixedLayout !== 'bar' && board) target = 'full:board';
  if (target === 'full:none') target = 'hidden';
  const [shown, phase] = usePresence(target, animate);
  const [layout, view] = shown.split(':');
  const shownMatch = match ?? lastMatch.current;
  if (!live || layout === 'hidden' || (view !== 'board' && !shownMatch)) return null;
  const th = themeOf(live.event);
  const fx = `${animate ? '' : 'ov-anim-off '}ov-${phase}${onAir ? '' : ' ov-wait'}`;
  const fxKey = `${shown}:${view === 'board' ? 'lb' : shownMatch.matchId}:${obsEntry}`;

  if (layout === 'bar') {
    return (
      <div key={fxKey} className={fx} style={{ position: 'fixed', insetInline: 0, insetBlockEnd: 24 * scale, display: 'flex', justifyContent: 'center' }}>
        <div style={{ transform: `scale(${scale})`, transformOrigin: 'bottom center' }}>
          {showWinner ? <div className="ov-winner" style={{ minInlineSize: 640 }}><WinnerCard match={shownMatch} event={live.event} compact /></div> : <Scorebug match={shownMatch} event={live.event} onZero={onZero} />}
        </div>
      </div>
    );
  }
  if (view === 'board') {
    return (
      <div key={fxKey} className={fx} style={{ position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ transform: `scale(${scale})` }}>
          <LeaderboardPanel data={board} top={Number(params.get('top')) || null} t={t} lang={uiLang} stagger={animate} />
        </div>
      </div>
    );
  }
  const checking = shownMatch.status === 'judging' || shownMatch.status === 'ko_pending';
  return (
    <div key={fxKey} className={fx} style={{ position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ transform: `scale(${scale})`, display: 'flex', flexDirection: 'column', alignItems: 'center', inlineSize: BOARD_WIDTH }}>
        <div className="ov-title" style={{ background: th.c, color: '#fff', padding: '8px 30px 10px', clipPath: 'polygon(12px 0,calc(100% - 12px) 0,100% 100%,0 100%)' }}>
          <h1 className="h" style={{ margin: 0, fontSize: 24, lineHeight: 1.4 }}><bdi>{live.event.name}</bdi></h1>
        </div>
        {view === 'winner' ? (
          <WinnerReveal match={shownMatch} event={live.event} />
        ) : fullMode !== 'auto' && showWinner ? (
          <div className="ov-winner" style={{ inlineSize: '100%' }}><WinnerCard match={shownMatch} event={live.event} /></div>
        ) : (
          <FaceOffBoard match={shownMatch} event={live.event} onZero={onZero} />
        )}
        {view === 'match' && checking && (
          <div className="ov-check-wrap" style={{ marginBlockStart: 16 }}>
            <div className="h ov-check" style={{ background: 'var(--red)', color: '#fff', padding: '10px 44px 12px', fontSize: 30, letterSpacing: 2, clipPath: 'polygon(14px 0,calc(100% - 14px) 0,100% 100%,0 100%)' }}>
              {shownMatch.status === 'ko_pending' ? t('public.koReview') : t('public.refereeCheck')}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
