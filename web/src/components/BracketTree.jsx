// Knockout bracket: one column per round (the first round sits at the reading start, so on the
// right in Arabic), lines joining each pair to the fight it feeds, then the champion.
// Drawn at a fixed size; OBS scales the whole thing to fit the screen.
import { useI18n } from '../i18n.js';
import { formatNumber } from '../lib/format.js';
import { themeOf } from '../lib/theme.js';
import Logo from './Logo.jsx';

export const COL_W = 236;
export const GAP = 40;
export const UNIT = 100; // height given to each first-round fight
const HEAD = 44;
const LINE = '2px solid var(--br-line, #9aa3b2)';

export function bracketSize(b) {
  const cols = b.rounds.length + 1;
  const rows = Math.max(b.size / 2, b.third ? 3 : 1);
  return { width: cols * COL_W + (cols - 1) * GAP, height: HEAD + 12 + rows * UNIT };
}

export default function BracketTree({ bracket: b, event, selectedId, onSelect, dark = false }) {
  const { t } = useI18n();
  const th = themeOf(event);
  const rows = Math.max(b.size / 2, b.third ? 3 : 1);
  const cols = b.rounds.length + 1;
  const { width } = bracketSize(b);
  const grid = { display: 'grid', gridTemplateColumns: `repeat(${cols}, ${COL_W}px)`, columnGap: GAP };
  return (
    <div style={{ inlineSize: width, '--br-line': dark ? 'rgba(255,255,255,.55)' : '#9aa3b2' }}>
      <div style={{ ...grid, marginBlockEnd: 12 }}>
        {b.rounds.map((r) => (
          <div key={r.round} className="h" style={{ background: th.c, color: '#fff', textAlign: 'center', fontSize: 19, lineHeight: `${HEAD}px`, blockSize: HEAD }}>{r.label}</div>
        ))}
        <div className="h" style={{ background: th.a, color: '#fff', textAlign: 'center', fontSize: 19, lineHeight: `${HEAD}px`, blockSize: HEAD }}>{t('finals.champion')}</div>
      </div>
      <div style={{ ...grid, gridTemplateRows: `repeat(${rows}, ${UNIT}px)` }}>
        {b.rounds.map((r) => {
          const span = (b.size / 2) / r.slots.length;
          const last = r.round === b.rounds.length;
          return r.slots.map((s) => (
            <div key={`${r.round}:${s.index}`} style={{ gridColumn: r.round, gridRow: `${s.index * span + 1} / span ${span}`, position: 'relative', display: 'flex', alignItems: 'center' }}>
              {r.round > 1 && <span style={{ position: 'absolute', insetInlineEnd: '100%', inlineSize: GAP / 2, top: '50%', borderBlockStart: LINE }} />}
              <span style={{ position: 'absolute', insetInlineStart: '100%', inlineSize: GAP / 2, top: '50%', borderBlockStart: LINE }} />
              {!last && s.index % 2 === 0 && (
                <span style={{ position: 'absolute', insetInlineStart: `calc(100% + ${GAP / 2}px)`, top: '50%', blockSize: '100%', borderInlineStart: LINE }} />
              )}
              <FightCard slot={s} event={event} th={th} t={t} selected={s.match && s.match.id === selectedId} onSelect={onSelect} />
            </div>
          ));
        })}
        <div style={{ gridColumn: cols, gridRow: `1 / span ${b.size / 2}`, position: 'relative', display: 'flex', alignItems: 'center' }}>
          <span style={{ position: 'absolute', insetInlineEnd: '100%', inlineSize: GAP / 2, top: '50%', borderBlockStart: LINE }} />
          <ChampionCard team={b.champion} th={th} t={t} />
        </div>
        {b.third && (
          <div style={{ gridColumn: cols, gridRow: `${rows} / span 1`, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', gap: 4 }}>
            <div className="h" style={{ fontSize: 16, background: th.c, color: '#fff', textAlign: 'center', lineHeight: '30px' }}>{t('finals.third')}</div>
            <FightCard slot={b.third} event={event} th={th} t={t} selected={b.third.match && b.third.match.id === selectedId} onSelect={onSelect} />
          </div>
        )}
      </div>
    </div>
  );
}

const LIVE = ['on_screen', 'running', 'paused', 'ko_pending', 'judging'];

function FightCard({ slot: s, event, th, t, selected, onSelect }) {
  const m = s.match;
  const done = m?.status === 'finished';
  const live = m && LIVE.includes(m.status);
  const winner = done ? m.winnerTeamId : null;
  const byeOnly = s.bye && !(s.pendingA || s.pendingB);
  let note = '';
  if (live) note = t('finals.liveNow');
  else if (done) note = m.winMethod === 'ko' ? t('finals.byKo') : '';
  else if (m) note = t('finals.fightNo', { n: formatNumber(m.orderNo, event.digits) });
  else if (byeOnly) note = t('finals.bye');
  const clickable = !!(onSelect && m);
  return (
    <div
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      onClick={clickable ? () => onSelect(s) : undefined}
      onKeyDown={clickable ? (e) => (e.key === 'Enter' || e.key === ' ') && onSelect(s) : undefined}
      style={{
        inlineSize: '100%', background: '#fff', color: 'var(--ink)', cursor: clickable ? 'pointer' : 'default',
        boxShadow: selected ? `0 0 0 3px ${th.a}` : live ? `0 0 0 3px ${th.a}` : '0 1px 2px rgba(0,0,0,.18)',
        opacity: byeOnly ? 0.75 : 1,
      }}
    >
      <TeamRow team={s.teamA} pending={s.pendingA} score={m?.totals?.[0]} win={winner != null && s.teamA && winner === s.teamA.id} lose={winner != null && s.teamA && winner !== s.teamA.id} color={th.a} event={event} t={t} />
      <div style={{ blockSize: 1, background: 'var(--line, #e3e6eb)' }} />
      <TeamRow team={s.teamB} pending={s.pendingB} score={m?.totals?.[1]} win={winner != null && s.teamB && winner === s.teamB.id} lose={winner != null && s.teamB && winner !== s.teamB.id} color={th.b} event={event} t={t} bye={byeOnly && !s.teamB} />
      {note && (
        <div style={{ fontSize: 12, fontWeight: 700, padding: '2px 8px', background: live ? th.a : 'var(--bg-2, #f1f3f6)', color: live ? '#fff' : 'var(--muted, #5b6472)' }}>{note}</div>
      )}
    </div>
  );
}

function TeamRow({ team, pending, score, win, lose, color, event, t, bye }) {
  if (!team) {
    return (
      <div style={{ blockSize: 32, display: 'flex', alignItems: 'center', paddingInline: 10, fontSize: 13, color: 'var(--muted, #5b6472)', fontStyle: 'italic' }}>
        {pending ? t('finals.waiting') : bye ? '—' : t('finals.bye')}
      </div>
    );
  }
  return (
    <div style={{ blockSize: 32, display: 'flex', alignItems: 'center', gap: 8, opacity: lose ? 0.45 : 1 }}>
      <span style={{ inlineSize: 5, alignSelf: 'stretch', background: team.color || color }} />
      <Logo url={team.logoUrl} text={team.shortName} size={24} />
      <bdi className="grow" style={{ fontWeight: win ? 800 : 600, fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{team.name}</bdi>
      {score != null && (
        <span className="h" style={{ minInlineSize: 34, textAlign: 'center', alignSelf: 'stretch', lineHeight: '32px', background: win ? 'var(--ink, #111318)' : '#e9ecf1', color: win ? '#fff' : 'var(--ink)', fontSize: 17 }}>{formatNumber(score, event.digits)}</span>
      )}
    </div>
  );
}

function ChampionCard({ team, th, t }) {
  return (
    <div style={{ inlineSize: '100%', background: th.c, color: '#fff', padding: '14px 12px', textAlign: 'center', boxShadow: '0 2px 6px rgba(0,0,0,.25)' }}>
      {team ? (
        <>
          <div style={{ display: 'flex', justifyContent: 'center', marginBlockEnd: 8 }}><Logo url={team.logoUrl} text={team.shortName} size={56} /></div>
          <bdi className="h" style={{ fontSize: 22, display: 'block' }}>{team.name}</bdi>
          <div style={{ fontSize: 13, fontWeight: 700, opacity: 0.8, marginBlockStart: 4 }}>{t('finals.championIs')}</div>
        </>
      ) : (
        <div style={{ fontSize: 15, opacity: 0.75, padding: '10px 0' }}>{t('finals.tbd')}</div>
      )}
    </div>
  );
}
