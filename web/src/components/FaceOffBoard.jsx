// Version C "face-off" (mockup page "rtl"): team A panel, black centre with scores, team B panel.
// Drawn at the mockup's own size (1160 wide); the overlay scales it to the screen.
// Team A is the first column, so in RTL it sits on the right with no extra code.
import Clock from './Clock.jsx';
import Logo from './Logo.jsx';
import ScoreValue from './ScoreValue.jsx';
import { formatNumber } from '../lib/format.js';
import { themeOf } from '../lib/theme.js';
import { useI18n } from '../i18n.js';

export const BOARD_WIDTH = 1160;
const PANEL_H = 260;
const SLANT = 40;
// Outer end of a panel narrows towards the bottom; the inner end stays straight against the centre.
const RIGHT_OUTER = `polygon(0 0,100% 0,calc(100% - ${SLANT}px) 100%,0 100%)`;
const LEFT_OUTER = `polygon(0 0,100% 0,100% 100%,${SLANT}px 100%)`;

export function totalText(tm, d) {
  if (tm.total != null) return formatNumber(tm.total, d);
  return tm.cardsWon != null ? formatNumber(tm.cardsWon, d) : '–';
}

export default function FaceOffBoard({ match, event, onZero }) {
  const { t, lang } = useI18n();
  const th = themeOf(event);
  const d = event?.digits;
  const rtl = lang === 'ar';
  const crit = match.byCriterion ?? [];
  const showCrit = crit.length > 0 && crit[0].a != null;

  // The logo sits on the outer side: inline-start for team A, inline-end for team B.
  const team = (tm, side) => {
    const a = side === 'a';
    const color = a ? th.a : th.b;
    return (
      <div className={`ov-team ov-team-${side}`} style={{ blockSize: PANEL_H, background: color, clipPath: a === rtl ? RIGHT_OUTER : LEFT_OUTER, color: '#fff', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 18, paddingInline: a ? '68px 28px' : '28px 68px', alignItems: a ? 'flex-start' : 'flex-end', minInlineSize: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexDirection: a ? 'row' : 'row-reverse', maxInlineSize: '100%' }}>
          <Logo url={tm.logoUrl} text={tm.shortName} size={76} color={color} />
          <div className="h" style={{ fontSize: 40, lineHeight: 1.18, textAlign: a ? 'start' : 'end', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', minInlineSize: 0 }}>
            <bdi>{tm.name}</bdi>
          </div>
        </div>
        {showCrit && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: a ? 'flex-start' : 'flex-end' }}>
            {crit.map((c) => (
              <span key={c.id} style={{ background: 'rgba(0,0,0,.22)', padding: '3px 10px', fontWeight: 700, fontSize: 15 }}>
                <bdi>{c.name}</bdi> {formatNumber(a ? c.a : c.b, d)}
              </span>
            ))}
          </div>
        )}
      </div>
    );
  };

  const score = (tm, color) => (
    <div className="num" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 120, lineHeight: 1, borderBlockEnd: `6px solid ${color}` }}>
      <ScoreValue value={tm.total ?? tm.cardsWon} text={totalText(tm, d)} color={color} digits={d} delta />
    </div>
  );

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 340px 1fr', alignItems: 'start', inlineSize: BOARD_WIDTH }}>
      {team(match.teamA, 'a')}
      <div className="ov-centre" style={{ display: 'grid', gridTemplateRows: '231px auto' }}>
        <div style={{ background: th.c, color: '#fff', display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
          {score(match.teamA, th.a)}
          {score(match.teamB, th.b)}
        </div>
        <div style={{ background: '#fff', color: 'var(--ink)', display: 'flex', alignItems: 'center', gap: 14, padding: '14px 18px', minBlockSize: 87 }}>
          <Clock timer={match.timer} offset={match._offset} digits={d} style={{ fontSize: 40, lineHeight: 1 }} warnColor="var(--red)" onZero={onZero} pulse />
          <div style={{ flex: 1, display: 'flex', justifyContent: 'center' }}>
            {event?.logoUrl && <Logo url={event.logoUrl} size={44} />}
          </div>
          <span style={{ fontWeight: 700, fontSize: 15, lineHeight: 1.5, textAlign: 'end' }}>
            {match.koPending ? (
              <span style={{ color: 'var(--red)' }}>{t('public.koReview')}</span>
            ) : match.status === 'judging' ? (
              <span style={{ color: 'var(--red)' }}>{t('public.refereeCheck')}</span>
            ) : match.status === 'finished' ? (
              <span>{t('public.finalResult')}</span>
            ) : (
              <>
                {match.round && <><bdi>{match.round}</bdi><br /></>}
                {t('referee.title', { n: formatNumber(match.orderNo, d) }).split('·')[0]}
              </>
            )}
          </span>
        </div>
      </div>
      {team(match.teamB, 'b')}
    </div>
  );
}
