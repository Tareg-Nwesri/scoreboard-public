// Score actions: set, add, undo, correct, and the KO call. Each runs inside withMatchLock().
import { AppError } from '../http/errors.js';
import { SCORING_OPEN, findTransition } from './matchStates.js';
import { remainingAt } from './timerMath.js';
import { cardsOf, matchTotals, pointsWinner } from './totals.js';

const REFEREE_UNDO_WINDOW_MS = 10_000;
const now = () => Date.now();

function checkEvent(actor, match) {
  if (actor.role !== 'admin' && actor.role !== 'system' && actor.eventId !== match.event_id) {
    throw new AppError('FORBIDDEN');
  }
}

// Works out which card a referee writes on. The client never chooses its own card.
export async function cardFor(trx, match, actor, requestedCard) {
  if (actor.role === 'admin') {
    if (match.scorer_mode !== 'separate') return 'shared';
    if (!requestedCard) throw new AppError('VALIDATION', { fields: 'card' });
    return requestedCard;
  }
  if (actor.role !== 'referee') throw new AppError('FORBIDDEN');
  checkEvent(actor, match);
  const me = await trx('staff').where({ id: actor.id, event_id: match.event_id }).first();
  if (!me || !me.is_active) throw new AppError('LINK_INACTIVE');
  if (match.scorer_mode === 'single') {
    if (match.head_referee_id !== actor.id) throw new AppError('NOT_YOUR_CARD');
    return 'shared';
  }
  if (match.scorer_mode === 'shared') return 'shared';
  const card = `staff:${actor.id}`;
  const has = await trx('score_cells').where({ match_id: match.id, card }).first();
  if (!has) throw new AppError('NOT_YOUR_CARD');
  return card;
}

async function rangeFor(trx, match, criterionId) {
  const event = await trx('events').where({ id: match.event_id }).first();
  if (event.points_mode === 'counter') {
    if (criterionId != null) throw new AppError('VALIDATION', { fields: 'criterionId' });
    return { min: 0, max: 100000 };
  }
  if (criterionId == null) throw new AppError('VALIDATION', { fields: 'criterionId' });
  const c = await trx('criteria').where({ id: criterionId, event_id: match.event_id }).first();
  if (!c) throw new AppError('VALIDATION', { fields: 'criterionId' });
  return { min: c.min_points, max: c.max_points };
}

function checkTeam(match, teamId) {
  if (teamId !== match.team_a_id && teamId !== match.team_b_id) throw new AppError('VALIDATION', { fields: 'teamId' });
}

async function findCell(trx, match, teamId, card, criterionId) {
  const q = trx('score_cells').where({ match_id: match.id, team_id: teamId, card });
  if (criterionId == null) q.whereNull('criterion_id');
  else q.where({ criterion_id: criterionId });
  let cell = await q.first();
  if (!cell && card === 'shared') {
    const t = now();
    await trx('score_cells').insert({
      match_id: match.id, team_id: teamId, criterion_id: criterionId, card, staff_id: null,
      points: 0, touched: false, created_at: t, updated_at: t,
    });
    cell = await findCell(trx, match, teamId, card, criterionId);
  }
  if (!cell) throw new AppError('NOT_YOUR_CARD');
  return cell;
}

async function writeCell(trx, cell, points) {
  await trx('score_cells').where({ id: cell.id }).update({ points, touched: true, updated_at: now() });
  return { id: cell.id, teamId: cell.team_id, criterionId: cell.criterion_id, card: cell.card, old: cell.points, new: points };
}

function checkOpen(match, { allowFinished = false } = {}) {
  if (SCORING_OPEN.includes(match.status)) return;
  if (allowFinished && match.status === 'finished') return;
  throw new AppError('SCORING_CLOSED');
}

export async function applySet(trx, match, actor, input) {
  checkOpen(match);
  checkTeam(match, input.teamId);
  const card = await cardFor(trx, match, actor, input.card);
  const range = await rangeFor(trx, match, input.criterionId ?? null);
  if (input.points < range.min || input.points > range.max) throw new AppError('POINTS_OUT_OF_RANGE', range);
  const cell = await findCell(trx, match, input.teamId, card, input.criterionId ?? null);
  const change = await writeCell(trx, cell, input.points);
  return { kind: 'set', payload: { cells: [change] } };
}

export async function applyAdd(trx, match, actor, input) {
  checkOpen(match);
  checkTeam(match, input.teamId);
  if (match.scorer_mode === 'separate' && actor.role !== 'admin') throw new AppError('NOT_YOUR_CARD');
  const card = await cardFor(trx, match, actor, input.card);
  const range = await rangeFor(trx, match, input.criterionId ?? null);
  const cell = await findCell(trx, match, input.teamId, card, input.criterionId ?? null);
  const next = cell.points + input.delta;
  if (next < range.min || next > range.max) throw new AppError('POINTS_OUT_OF_RANGE', range);
  const change = await writeCell(trx, cell, next);
  return { kind: 'add', payload: { cells: [change], delta: input.delta } };
}

export async function applyUndo(trx, match, actor, input) {
  checkOpen(match, { allowFinished: actor.role === 'admin' });
  checkEvent(actor, match);
  const reversed = trx('score_events').whereNotNull('reverses_event_id').where({ match_id: match.id }).select('reverses_event_id');
  // Never undo across an aborted run of the fight (its scores were wiped).
  const lastAbort = await trx('score_events').where({ match_id: match.id })
    .where((w) => w.where({ kind: 'cancel' }).orWhere((x) => x.where({ kind: 'finish' }).where('payload', 'like', '%"quick":true%')))
    .max({ id: 'id' }).first();
  const q = trx('score_events')
    .where({ match_id: match.id })
    .where('id', '>', Number(lastAbort?.id ?? 0))
    .whereIn('kind', ['set', 'add', 'correct'])
    .whereNotIn('id', reversed)
    .orderBy('id', 'desc');
  if (actor.role === 'admin' && input.eventId) q.where({ id: input.eventId });
  else q.where({ actor_role: actor.role, actor_id: actor.id });
  const target = await q.first();
  if (!target) throw new AppError('NOTHING_TO_UNDO');
  if (actor.role === 'referee' && now() - Number(target.created_at) > REFEREE_UNDO_WINDOW_MS) {
    throw new AppError('NOTHING_TO_UNDO');
  }
  const payload = typeof target.payload === 'string' ? JSON.parse(target.payload) : target.payload;
  const changes = [];
  for (const c of payload.cells) {
    const cell = await trx('score_cells').where({ id: c.id }).first();
    changes.push(await writeCell(trx, cell, c.old));
  }
  await recalcWinnerIfFinished(trx, match);
  return { kind: 'undo', payload: { cells: changes }, reversesEventId: target.id };
}

export async function applyCorrect(trx, match, actor, input) {
  if (actor.role !== 'admin' && actor.role !== 'runner') throw new AppError('FORBIDDEN');
  checkOpen(match, { allowFinished: true });
  checkTeam(match, input.teamId);
  const range = await rangeFor(trx, match, input.criterionId ?? null);
  if (input.points < range.min || input.points > range.max) throw new AppError('POINTS_OUT_OF_RANGE', range);
  const q = trx('score_cells').where({ match_id: match.id, team_id: input.teamId, card: input.card });
  if (input.criterionId == null) q.whereNull('criterion_id');
  else q.where({ criterion_id: input.criterionId });
  const cell = await q.first();
  if (!cell) throw new AppError('NOT_FOUND');
  const change = await writeCell(trx, cell, input.points);
  await recalcWinnerIfFinished(trx, match);
  return { kind: 'correct', payload: { cells: [change], reason: input.reason } };
}

// A correction after the finish recalculates the winner (only for wins on points).
async function recalcWinnerIfFinished(trx, match) {
  if (match.status !== 'finished' || match.win_method !== 'points') return;
  const cells = await trx('score_cells').where({ match_id: match.id });
  const w = pointsWinner(match, matchTotals(match, cells, cardsOf(cells)));
  await trx('matches').where({ id: match.id }).update({
    winner_team_id: w.tie ? null : w.winnerTeamId,
    win_method: w.tie ? 'tie_decision' : 'points',
    updated_at: now(),
  });
}

export async function applyKoCall(trx, match, actor, input) {
  if (match.status === 'ko_pending') throw new AppError('KO_ALREADY_PENDING');
  findTransition(match.status, 'ko:call', actor.role);
  checkTeam(match, input.teamId);
  if (actor.role === 'referee') await cardFor(trx, match, actor); // must be a scoring referee
  const t = now();
  await trx('matches').where({ id: match.id }).update({
    status: 'ko_pending',
    status_before_ko: match.status,
    ko_pending_team_id: input.teamId,
    timer_remaining_ms: remainingAt(match, t),
    timer_started_at: null,
    updated_at: t,
  });
  return { kind: 'ko_call', payload: { teamId: input.teamId, by: actor.name ?? null } };
}
