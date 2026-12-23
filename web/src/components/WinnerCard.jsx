// Winner card: same shape language as the face-off board (angled outer ends, black score box).
import Logo from './Logo.jsx';
import { useI18n } from '../i18n.js';
import { themeOf } from '../lib/theme.js';
import { formatNumber } from '../lib/format.js';

export default function WinnerCard({ match, event, compact = false }) {
  const { t } = useI18n();
  const th = themeOf(event);
  const d = event?.digits;
  const winner = match.winnerTeamId === match.teamA.id ? match.teamA : match.winnerTeamId === match.teamB.id ? match.teamB : null;
  const color = winner === match.teamA ? th.a : winner === match.teamB ? th.b : th.c;
  const loser = winner === match.teamA ? match.teamB : match.teamA;
  const hasTotals = winner && winner.total != null && loser.total != null;
  const slant = compact ? 22 : 40;
  return (
    <div style={{ background: color, color: '#fff', blockSize: compact ? 'auto' : 260, padding: compact ? `12px ${slant + 14}px` : `0 ${slant + 40}px`, clipPath: `polygon(0 0,100% 0,calc(100% - ${slant}px) 100%,${slant}px 100%)`, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: compact ? 16 : 32, animation: 'sb-pop .4s ease-out' }}>
      <style>{'@keyframes sb-pop{from{opacity:0;transform:scale(.96)}to{opacity:1;transform:none}}'}</style>
      {winner && <Logo url={winner.logoUrl} text={winner.shortName} size={compact ? 48 : 110} color={color} />}
      <div style={{ minInlineSize: 0 }}>
        <div className="h" style={{ fontSize: compact ? 14 : 22, opacity: 0.9, letterSpacing: 0.2 }}>
          {winner ? <>{t('win.winner')} · {t(`win.${match.winMethod ?? 'points'}`)}</> : ''}
        </div>
        <div className="h" style={{ fontSize: compact ? 28 : 64, lineHeight: 1.15 }}>
          {winner ? <bdi>{winner.name}</bdi> : t('win.draw')}
        </div>
      </div>
      {hasTotals && (
        <div className="num" dir="ltr" style={{ background: th.c, padding: compact ? '4px 12px' : '10px 24px', fontSize: compact ? 26 : 56, lineHeight: 1, whiteSpace: 'nowrap' }}>
          {formatNumber(winner.total, d)}–{formatNumber(loser.total, d)}
        </div>
      )}
    </div>
  );
}
