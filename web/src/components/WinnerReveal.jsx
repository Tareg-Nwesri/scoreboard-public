// Full-screen winner reveal for the overlay's end-of-match sequence (5 s on air).
// Same shape language as the face-off board; the motion lives in styles/motion.css (ov-win-*):
// colour slab opens from the centre, logo pops, "WINNER" and the name rise, score box drops,
// a light sweep crosses the slab and shards fly out from behind the logo.
import Logo from './Logo.jsx';
import { useI18n } from '../i18n.js';
import { themeOf } from '../lib/theme.js';
import { formatNumber } from '../lib/format.js';
import { BOARD_WIDTH } from './FaceOffBoard.jsx';

const SLANT = 40;
const SHARDS = Array.from({ length: 14 }, (_, i) => ({ a: i * (360 / 14) + (i % 2 ? 9 : -6), d: 190 + (i % 3) * 70, w: 34 + (i % 4) * 12 }));

export default function WinnerReveal({ match, event }) {
  const { t } = useI18n();
  const th = themeOf(event);
  const d = event?.digits;
  const winner = match.winnerTeamId === match.teamA.id ? match.teamA : match.winnerTeamId === match.teamB.id ? match.teamB : null;
  const loser = winner === match.teamA ? match.teamB : match.teamA;
  const color = winner === match.teamA ? th.a : winner === match.teamB ? th.b : th.c;
  const hasTotals = winner && winner.total != null && loser.total != null;

  return (
    <div className="ov-win" style={{ position: 'relative', inlineSize: BOARD_WIDTH, blockSize: 260, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div className="ov-win-slab" style={{ position: 'absolute', inset: 0, background: color, clipPath: `polygon(0 0,100% 0,calc(100% - ${SLANT}px) 100%,${SLANT}px 100%)`, overflow: 'hidden' }}>
        <div className="ov-win-sweep" />
      </div>
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 40, color: '#fff', paddingInline: SLANT + 40, maxInlineSize: '100%' }}>
        {winner ? (
          <div className="ov-win-logo" style={{ position: 'relative', flex: 'none' }}>
            <div aria-hidden style={{ position: 'absolute', insetInlineStart: '50%', insetBlockStart: '50%' }}>
              {SHARDS.map((s, i) => (
                <span key={i} className="ov-win-shard" style={{ '--a': `${s.a}deg`, '--d': `${s.d}px`, '--i': i, inlineSize: s.w, background: i % 3 ? '#fff' : th.c }} />
              ))}
            </div>
            <Logo url={winner.logoUrl} text={winner.shortName} size={150} color={color} style={{ position: 'relative', boxShadow: '0 8px 30px rgba(0,0,0,.35)' }} />
          </div>
        ) : (
          <div className="ov-win-logo" style={{ display: 'flex', gap: 16, flex: 'none' }}>
            <Logo url={match.teamA.logoUrl} text={match.teamA.shortName} size={110} color={th.a} />
            <Logo url={match.teamB.logoUrl} text={match.teamB.shortName} size={110} color={th.b} />
          </div>
        )}
        <div style={{ minInlineSize: 0 }}>
          <div className="h ov-win-kicker" style={{ fontSize: 26, letterSpacing: 6, textTransform: 'uppercase', opacity: 0.95 }}>
            {winner ? t('win.winner') : t('win.draw')}
            {winner && match.winMethod && <span style={{ letterSpacing: 1, opacity: 0.8 }}> · {t(`win.${match.winMethod}`)}</span>}
          </div>
          <div className="h ov-win-name" style={{ fontSize: 76, lineHeight: 1.1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxInlineSize: 640 }}>
            {winner ? <bdi>{winner.name}</bdi> : <><bdi>{match.teamA.name}</bdi> · <bdi>{match.teamB.name}</bdi></>}
          </div>
        </div>
        {hasTotals && (
          <div className="num ov-win-score" dir="ltr" style={{ flex: 'none', background: th.c, padding: '14px 28px', fontSize: 64, lineHeight: 1, whiteSpace: 'nowrap', borderBlockEnd: `6px solid #fff` }}>
            {formatNumber(winner.total, d)}–{formatNumber(loser.total, d)}
          </div>
        )}
      </div>
    </div>
  );
}
