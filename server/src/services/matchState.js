// Builds the full (staff) state of a match. The public state is made from it by toPublicState().
import { bool, json, quickAdds } from '../db/dialect.js';
import { cardsOf, matchTotals } from './totals.js';
import { timerView } from './timerMath.js';

export function teamView(t) {
  if (!t) return null;
  return {
    id: t.id,
    name: t.name,
    shortName: t.short_name,
    color: t.color,
    logoUrl: t.logo_path ? `/uploads/${t.logo_path}` : null,
  };
}

export async function loadMatchState(db, matchId) {
  const m = await db('matches').where({ id: matchId }).first();
  if (!m) return null;
  const [teams, cells, criteria, staff, event] = await Promise.all([
    db('teams').whereIn('id', [m.team_a_id, m.team_b_id]),
    db('score_cells').where({ match_id: matchId }).orderBy('id'),
    db('criteria').where({ event_id: m.event_id }).orderBy(['sort_order', 'id']),
    db('staff').where({ event_id: m.event_id }).select('id', 'name', 'is_head', 'is_active', 'role'),
    db('events').where({ id: m.event_id }).first(),
  ]);
  const byId = Object.fromEntries(teams.map((t) => [t.id, t]));
  const cards = cardsOf(cells);
  const totals = matchTotals(m, cells, cards);
  const staffById = Object.fromEntries(staff.map((s) => [s.id, s]));
  const usedCriteria = new Set(cells.map((c) => c.criterion_id).filter((x) => x != null));
  return {
    id: m.id,
    eventId: m.event_id,
    orderNo: m.order_no,
    round: m.round_label,
    status: m.status,
    version: m.version,
    scorerMode: m.scorer_mode,
    combineMethod: m.combine_method,
    pointsMode: event.points_mode,
    headRefereeId: m.head_referee_id,
    teamA: teamView(byId[m.team_a_id]),
    teamB: teamView(byId[m.team_b_id]),
    criteria: criteria
      .filter((c) => event.points_mode === 'criteria' && (cells.length === 0 || usedCriteria.has(c.id)))
      .map((c) => ({ id: c.id, name: c.name, min: c.min_points, max: c.max_points, quickAdds: quickAdds(c) })),
    cards: cards.map((card) => {
      const staffId = card === 'shared' ? null : Number(card.split(':')[1]);
      const s = staffId ? staffById[staffId] : null;
      return { card, staffId, name: s?.name ?? null, active: s ? bool(s.is_active) : true };
    }),
    cells: cells.map((c) => ({
      id: c.id,
      teamId: c.team_id,
      criterionId: c.criterion_id,
      card: c.card,
      points: c.points,
      touched: bool(c.touched),
    })),
    totals,
    timer: timerView(m),
    koPendingTeamId: m.ko_pending_team_id,
    winnerTeamId: m.winner_team_id,
    winMethod: m.win_method,
    startedAt: m.started_at,
    finishedAt: m.finished_at,
    showLiveScores: bool(event.show_live_scores),
  };
}

// What viewers may see: no per-referee cells, no staff names, totals hidden when the event says so.
export function toPublicState(state) {
  if (!state) return null;
  const hide = !state.showLiveScores && state.status !== 'finished';
  const [ta, tb] = state.totals;
  const byCriterion = state.criteria.map((c) => {
    const pts = (teamId) =>
      state.cells.filter((x) => x.criterionId === c.id && x.teamId === teamId).reduce((s, x) => s + x.points, 0);
    return { id: c.id, name: c.name, a: hide ? null : pts(state.teamA.id), b: hide ? null : pts(state.teamB.id) };
  });
  const combinedNone = state.scorerMode === 'separate' && state.combineMethod === 'none';
  return {
    matchId: state.id,
    version: state.version,
    status: state.status,
    round: state.round,
    orderNo: state.orderNo,
    scorerMode: state.scorerMode,
    combineMethod: state.combineMethod,
    refereeCount: state.cards.length,
    teamA: { ...state.teamA, total: hide ? null : ta.total, cardsWon: combinedNone && !hide ? cardsWon(ta, tb) : undefined },
    teamB: { ...state.teamB, total: hide ? null : tb.total, cardsWon: combinedNone && !hide ? cardsWon(tb, ta) : undefined },
    perCard: combinedNone && !hide ? ta.perCard.map((a, i) => ({ a, b: tb.perCard[i] })) : undefined,
    byCriterion,
    timer: state.timer,
    koPending: state.status === 'ko_pending',
    koPendingTeamId: state.status === 'ko_pending' ? state.koPendingTeamId : null,
    winnerTeamId: state.winnerTeamId,
    winMethod: state.winMethod,
  };
}

function cardsWon(me, other) {
  return me.perCard.filter((p, i) => p > other.perCard[i]).length;
}

export function eventView(e) {
  return {
    id: e.id,
    name: e.name,
    slug: e.slug,
    logoUrl: e.logo_path ? `/uploads/${e.logo_path}` : null,
    logoPath: e.logo_path,
    language: e.language,
    digits: e.digits,
    pointsMode: e.points_mode,
    scorerMode: e.scorer_mode,
    combineMethod: e.combine_method,
    showLiveScores: bool(e.show_live_scores),
    showViewerCount: bool(e.show_viewer_count),
    peakViewers: e.peak_viewers,
    timerDefaultMs: e.timer_default_ms,
    theme: json(e.theme),
    overlayLayout: e.overlay_layout,
    fullView: e.full_view ?? 'auto',
    onScreenMatchId: e.on_screen_match_id,
    archivedAt: e.archived_at,
  };
}
