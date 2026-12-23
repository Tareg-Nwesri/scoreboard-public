// Match moves: show, hide, timer, end, finish, KO decisions, cancel. Each runs inside withMatchLock().
import { AppError } from '../http/errors.js';
import { bool } from '../db/dialect.js';
import { LIVE_STATUSES, findTransition } from './matchStates.js';
import { remainingAt } from './timerMath.js';
import { cardsOf, matchTotals, pointsWinner } from './totals.js';
import { assertNotFeeding } from './bracket.js';

const now = () => Date.now();

function checkEvent(actor, match) {
  if (actor.role !== 'admin' && actor.role !== 'system' && actor.eventId !== match.event_id) {
    throw new AppError('FORBIDDEN');
  }
}

function move(match, action, actor) {
  checkEvent(actor, match);
  return findTransition(match.status, action, actor.role);
}

export async function show(trx, match, actor) {
  move(match, 'match:show', actor);
  const live = await trx('matches')
    .where({ event_id: match.event_id })
    .whereIn('status', LIVE_STATUSES)
    .whereNot({ id: match.id })
    .first();
  if (live) throw new AppError('ANOTHER_MATCH_LIVE', { match: live.order_no });
  const t = now();
  // A match that was on screen but never started goes back to the list.
  await trx('matches')
    .where({ event_id: match.event_id, status: 'on_screen' })
    .whereNot({ id: match.id })
    .update({ status: 'scheduled', updated_at: t });

  const event = await trx('events').where({ id: match.event_id }).first();
  const referees = await trx('staff').where({ event_id: match.event_id, role: 'referee', is_active: true }).orderBy('id');
  let headId = match.head_referee_id;
  if (!headId) headId = referees.find((r) => bool(r.is_head))?.id ?? referees[0]?.id ?? null;

  const criteria = event.points_mode === 'criteria'
    ? await trx('criteria').where({ event_id: match.event_id }).orderBy(['sort_order', 'id'])
    : [{ id: null }];
  const cards = match.scorer_mode === 'separate'
    ? referees.map((r) => ({ card: `staff:${r.id}`, staff_id: r.id }))
    : [{ card: 'shared', staff_id: null }];
  const existing = await trx('score_cells').where({ match_id: match.id });
  const key = (team, card, crit) => `${team}|${card}|${crit ?? 0}`;
  const have = new Set(existing.map((c) => key(c.team_id, c.card, c.criterion_id)));
  const rows = [];
  for (const team of [match.team_a_id, match.team_b_id]) {
    for (const c of cards) {
      for (const crit of criteria) {
        if (have.has(key(team, c.card, crit.id))) continue;
        rows.push({
          match_id: match.id, team_id: team, criterion_id: crit.id, card: c.card, staff_id: c.staff_id,
          points: 0, touched: false, created_at: t, updated_at: t,
        });
      }
    }
  }
  if (rows.length) await trx('score_cells').insert(rows);

  await trx('matches').where({ id: match.id }).update({ status: 'on_screen', head_referee_id: headId, updated_at: t });
  await trx('events').where({ id: match.event_id }).update({ on_screen_match_id: match.id, updated_at: t });
  return { kind: 'show', payload: { cells: rows.length }, screenChanged: true };
}

export async function hide(trx, match, actor) {
  move(match, 'match:hide', actor);
  const t = now();
  await trx('matches').where({ id: match.id }).update({ status: 'scheduled', updated_at: t });
  await trx('events').where({ id: match.event_id, on_screen_match_id: match.id }).update({ on_screen_match_id: null, updated_at: t });
  return { kind: 'hide', payload: {}, screenChanged: true };
}

// A finished match stays on screen until the next one is shown; this takes it off now.
export async function clear(trx, match, actor) {
  move(match, 'match:clear', actor);
  const t = now();
  await trx('matches').where({ id: match.id }).update({ updated_at: t });
  await trx('events').where({ id: match.event_id, on_screen_match_id: match.id }).update({ on_screen_match_id: null, updated_at: t });
  return { kind: 'hide', payload: { cleared: true }, screenChanged: true };
}

export async function timerStart(trx, match, actor) {
  move(match, 'timer:start', actor);
  if (match.status === 'paused' && Number(match.timer_remaining_ms) <= 0) throw new AppError('INVALID_TRANSITION');
  const t = now();
  await trx('matches').where({ id: match.id }).update({
    status: 'running', timer_started_at: t, started_at: match.started_at ?? t, updated_at: t,
  });
  return { kind: 'timer_start', payload: { remainingMs: Number(match.timer_remaining_ms) } };
}

export async function timerPause(trx, match, actor) {
  move(match, 'timer:pause', actor);
  const t = now();
  const left = remainingAt(match, t);
  await trx('matches').where({ id: match.id }).update({
    status: 'paused', timer_remaining_ms: left, timer_started_at: null, updated_at: t,
  });
  return { kind: 'timer_pause', payload: { remainingMs: left } };
}

export async function timerReset(trx, match, actor) {
  move(match, 'timer:reset', actor);
  await trx('matches').where({ id: match.id }).update({
    timer_remaining_ms: match.timer_length_ms, timer_started_at: null, updated_at: now(),
  });
  return { kind: 'timer_reset', payload: { remainingMs: Number(match.timer_length_ms) } };
}

// Not in the LLD's list: +/- 10 seconds buttons from the Live control mockup.
export async function timerAdjust(trx, match, actor, input) {
  move(match, 'timer:adjust', actor);
  const t = now();
  const left = Math.max(0, Math.min(remainingAt(match, t) + input.deltaMs, 60 * 60 * 1000));
  await trx('matches').where({ id: match.id }).update({
    timer_remaining_ms: left,
    timer_started_at: match.timer_started_at == null ? null : t,
    updated_at: t,
  });
  return { kind: 'timer_adjust', payload: { deltaMs: input.deltaMs, remainingMs: left } };
}

export class NotDue extends Error {}

export async function timeUp(trx, match, actor) {
  if (match.status !== 'running') throw new NotDue();
  if (remainingAt(match) > 50) throw new NotDue();
  move(match, 'match:timeUp', actor);
  await trx('matches').where({ id: match.id }).update({
    status: 'judging', timer_remaining_ms: 0, timer_started_at: null, updated_at: now(),
  });
  return { kind: 'time_up', payload: {} };
}

export async function end(trx, match, actor) {
  move(match, 'match:end', actor);
  const t = now();
  await trx('matches').where({ id: match.id }).update({
    status: 'judging', timer_remaining_ms: remainingAt(match, t), timer_started_at: null, updated_at: t,
  });
  return { kind: 'end', payload: { remainingMs: remainingAt(match, t) } };
}

async function totalsOf(trx, match) {
  const cells = await trx('score_cells').where({ match_id: match.id });
  return { cells, totals: matchTotals(match, cells, cardsOf(cells)) };
}

export async function finish(trx, match, actor, input = {}) {
  move(match, 'match:finish', actor);
  const { cells, totals } = await totalsOf(trx, match);
  let forced = false;
  if (match.scorer_mode === 'separate') {
    const untouched = cells.filter((c) => !bool(c.touched) && c.staff_id != null);
    const staffIds = [...new Set(untouched.map((c) => c.staff_id))];
    const active = staffIds.length
      ? await trx('staff').whereIn('id', staffIds).where({ is_active: true }).select('id', 'name')
      : [];
    if (active.length) {
      if (!(input.force && (actor.role === 'admin' || actor.role === 'runner'))) {
        throw new AppError('CARDS_INCOMPLETE', { referees: active.map((s) => s.name).join('، ') });
      }
      forced = true;
    }
  }
  const w = pointsWinner(match, totals);
  if (w.tie) throw new AppError('TIE_NEEDS_DECISION');
  const t = now();
  await trx('matches').where({ id: match.id }).update({
    status: 'finished', winner_team_id: w.winnerTeamId, win_method: 'points', finished_at: t, updated_at: t,
  });
  return { kind: 'finish', payload: { winnerTeamId: w.winnerTeamId, totals, forced } };
}

export async function pickWinner(trx, match, actor, input) {
  move(match, 'match:pickWinner', actor);
  const { totals } = await totalsOf(trx, match);
  if (!pointsWinner(match, totals).tie) throw new AppError('INVALID_TRANSITION');
  if (input.teamId != null && input.teamId !== match.team_a_id && input.teamId !== match.team_b_id) {
    throw new AppError('VALIDATION', { fields: 'teamId' });
  }
  const t = now();
  await trx('matches').where({ id: match.id }).update({
    status: 'finished',
    winner_team_id: input.teamId ?? null,
    win_method: input.teamId == null ? null : 'tie_decision',
    finished_at: t,
    updated_at: t,
  });
  return { kind: 'pick_winner', payload: { winnerTeamId: input.teamId ?? null, totals } };
}

export async function koConfirm(trx, match, actor) {
  move(match, 'ko:confirm', actor);
  const t = now();
  await trx('matches').where({ id: match.id }).update({
    status: 'finished', winner_team_id: match.ko_pending_team_id, win_method: 'ko', finished_at: t, updated_at: t,
  });
  return { kind: 'ko_confirm', payload: { winnerTeamId: match.ko_pending_team_id } };
}

export async function koReject(trx, match, actor) {
  move(match, 'ko:reject', actor);
  await trx('matches').where({ id: match.id }).update({
    status: 'paused', ko_pending_team_id: null, status_before_ko: null, updated_at: now(),
  });
  return { kind: 'ko_reject', payload: { teamId: match.ko_pending_team_id } };
}

// Undo a finished fight's result: back to "time up" (judging) with its scores kept, and on screen
// so it can be corrected and decided again. Logged as an 'undo' with what the result was.
export async function reopen(trx, match, actor) {
  move(match, 'match:reopen', actor);
  await assertNotFeeding(trx, match);
  const live = await trx('matches')
    .where({ event_id: match.event_id })
    .whereIn('status', LIVE_STATUSES)
    .whereNot({ id: match.id })
    .first();
  if (live) throw new AppError('ANOTHER_MATCH_LIVE', { match: live.order_no });
  const t = now();
  await trx('matches')
    .where({ event_id: match.event_id, status: 'on_screen' })
    .update({ status: 'scheduled', updated_at: t });
  await trx('matches').where({ id: match.id }).update({
    status: 'judging', winner_team_id: null, win_method: null, finished_at: null,
    ko_pending_team_id: null, status_before_ko: null, timer_started_at: null, updated_at: t,
  });
  await trx('events').where({ id: match.event_id }).update({ on_screen_match_id: match.id, updated_at: t });
  return {
    kind: 'undo',
    payload: { reopen: true, winnerTeamId: match.winner_team_id, winMethod: match.win_method },
    screenChanged: true,
  };
}

// Result typed in directly (no live fight): both teams' points and the winner. The points go on
// the shared card (first criterion); any other boxes are cleared. Logged as 'finish' with quick: true.
export async function quickResult(trx, match, actor, input) {
  move(match, 'match:quickResult', actor);
  if (match.status === 'finished') await assertNotFeeding(trx, match);
  const { pointsA, pointsB, winnerTeamId } = input;
  if (winnerTeamId != null && winnerTeamId !== match.team_a_id && winnerTeamId !== match.team_b_id) {
    throw new AppError('VALIDATION', { fields: 'winnerTeamId' });
  }
  if (winnerTeamId == null && (match.bracket_id || pointsA !== pointsB)) throw new AppError('VALIDATION', { fields: 'winnerTeamId' });
  const t = now();
  const event = await trx('events').where({ id: match.event_id }).first();
  const crit = event.points_mode === 'criteria'
    ? (await trx('criteria').where({ event_id: match.event_id }).orderBy(['sort_order', 'id']).first())?.id ?? null
    : null;
  await trx('score_cells').where({ match_id: match.id }).update({ points: 0, touched: false, updated_at: t });
  for (const [team, pts] of [[match.team_a_id, pointsA], [match.team_b_id, pointsB]]) {
    const q = trx('score_cells').where({ match_id: match.id, team_id: team, card: 'shared' });
    const cell = await (crit == null ? q.whereNull('criterion_id') : q.where({ criterion_id: crit })).first();
    if (cell) await trx('score_cells').where({ id: cell.id }).update({ points: pts, touched: true, updated_at: t });
    else {
      await trx('score_cells').insert({
        match_id: match.id, team_id: team, criterion_id: crit, card: 'shared', staff_id: null,
        points: pts, touched: true, created_at: t, updated_at: t,
      });
    }
  }
  const byPoints = pointsA === pointsB ? null : pointsA > pointsB ? match.team_a_id : match.team_b_id;
  await trx('matches').where({ id: match.id }).update({
    status: 'finished', scorer_mode: 'shared', winner_team_id: winnerTeamId ?? null,
    win_method: winnerTeamId == null ? null : winnerTeamId === byPoints ? 'points' : 'tie_decision',
    ko_pending_team_id: null, status_before_ko: null, timer_started_at: null,
    started_at: match.started_at ?? t, finished_at: t, updated_at: t,
  });
  return { kind: 'finish', payload: { quick: true, points: [pointsA, pointsB], winnerTeamId: winnerTeamId ?? null } };
}

// Abort a fight: nothing of it counts. Scores go back to zero (unchosen), the clock to full,
// it leaves the screen and waits in the queue at its place. Logged as 'cancel' with abort: true
// (score_events.kind can't take new kinds); score undo never reaches back past it.
export async function abort(trx, match, actor) {
  move(match, 'match:abort', actor);
  const t = now();
  await trx('score_cells').where({ match_id: match.id }).update({ points: 0, touched: false, updated_at: t });
  await trx('matches').where({ id: match.id }).update({
    status: 'scheduled', winner_team_id: null, win_method: null, finished_at: null, started_at: null,
    ko_pending_team_id: null, status_before_ko: null, timer_started_at: null,
    timer_remaining_ms: match.timer_length_ms, updated_at: t,
  });
  await trx('events').where({ id: match.event_id, on_screen_match_id: match.id }).update({ on_screen_match_id: null, updated_at: t });
  return { kind: 'cancel', payload: { abort: true, from: match.status }, screenChanged: true };
}

export async function cancel(trx, match, actor) {
  move(match, 'match:cancel', actor);
  await assertNotFeeding(trx, match);
  const scored = await trx('score_cells').where({ match_id: match.id, touched: true }).first();
  if (scored) throw new AppError('INVALID_TRANSITION');
  const t = now();
  await trx('matches').where({ id: match.id }).update({ status: 'cancelled', updated_at: t });
  await trx('events').where({ id: match.event_id, on_screen_match_id: match.id }).update({ on_screen_match_id: null, updated_at: t });
  return { kind: 'cancel', payload: {}, screenChanged: true };
}
