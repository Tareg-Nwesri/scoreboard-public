// Setup routes: events, teams, criteria, staff, matches, history, export.
import { Router } from 'express';
import { getKnex } from '../../db/knex.js';
import { bool, json, quickAdds } from '../../db/dialect.js';
import { AppError } from '../errors.js';
import * as S from '../schemas.js';
import { requireRole, newSecret, hashSecret } from '../auth.js';
import { config } from '../../config.js';
import { eventView, loadMatchState } from '../../services/matchState.js';
import { sendEventState, broadcastMatchById } from '../../realtime/bus.js';
import { presenceFor } from '../../realtime/presence.js';
import { leaderboard, resetDay, adjustments, addAdjustment, deleteAdjustment } from '../../services/leaderboard.js';
import { planImport, applyImport, summarize } from '../../services/teamImport.js';
import { sendLeaderboardChanged } from '../../realtime/bus.js';
import { mirrorStatus, runMirror } from '../../services/mirror.js';
import * as draw from '../../services/draw.js';
import { sendDraw, sendOnAirChanged } from '../../realtime/bus.js';
import { chosenOnAirId, onAirEvent, setOnAir } from '../../services/onAir.js';
import * as bracket from '../../services/bracket.js';
import { sendBracket } from '../../realtime/bus.js';

const router = Router();
const admin = requireRole('admin');
const staffOrAdmin = requireRole('admin', 'operator', 'runner');
const adminOrOperator = requireRole('admin', 'operator');
const now = () => Date.now();
const k = () => getKnex();

function isUnique(err) {
  return /UNIQUE|unique constraint|duplicate key/i.test(String(err?.message));
}

// Operators only see their own event.
function eventParam(req) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) throw new AppError('NOT_FOUND');
  if (req.actor.role !== 'admin' && req.actor.eventId !== id) throw new AppError('FORBIDDEN');
  return id;
}

async function getEvent(id) {
  const e = await k()('events').where({ id }).first();
  if (!e) throw new AppError('NOT_FOUND');
  return e;
}

const teamView = (t) => ({ id: t.id, eventId: t.event_id, name: t.name, shortName: t.short_name, color: t.color, logoPath: t.logo_path, logoUrl: t.logo_path ? `/uploads/${t.logo_path}` : null, sortOrder: t.sort_order });
const criterionView = (c) => ({ id: c.id, name: c.name, minPoints: c.min_points, maxPoints: c.max_points, sortOrder: c.sort_order, quickAdds: quickAdds(c) });
const staffView = (s, online = false) => ({ id: s.id, name: s.name, role: s.role, isHead: bool(s.is_head), canRun: bool(s.can_run), isActive: bool(s.is_active), locale: s.locale, lastSeenAt: s.last_seen_at, online });
const matchRow = (m) => ({ id: m.id, orderNo: m.order_no, roundLabel: m.round_label, teamAId: m.team_a_id, teamBId: m.team_b_id, status: m.status, scorerMode: m.scorer_mode, combineMethod: m.combine_method, timerLengthMs: m.timer_length_ms, headRefereeId: m.head_referee_id, winnerTeamId: m.winner_team_id, winMethod: m.win_method, version: m.version });
const staffLink = (role, secret) => `${config.PUBLIC_URL.replace(/\/$/, '')}/${role === 'operator' ? 'op' : 'r'}/${secret}`;

function eventColumns(b) {
  const map = {
    name: 'name', slug: 'slug', language: 'language', digits: 'digits', pointsMode: 'points_mode',
    scorerMode: 'scorer_mode', combineMethod: 'combine_method', showLiveScores: 'show_live_scores',
    showViewerCount: 'show_viewer_count', timerDefaultMs: 'timer_default_ms', logoPath: 'logo_path',
    overlayLayout: 'overlay_layout', fullView: 'full_view',
  };
  const row = {};
  for (const [from, to] of Object.entries(map)) if (b[from] !== undefined) row[to] = b[from];
  if (b.theme !== undefined) row.theme = b.theme == null ? null : JSON.stringify(b.theme);
  return row;
}

// ---- events
router.get('/events', admin, async (_req, res) => {
  const rows = await k()('events').orderBy('id', 'desc');
  res.json(rows.map(eventView));
});

router.post('/events', admin, async (req, res) => {
  const b = S.EventCreate.parse(req.body);
  const t = now();
  try {
    const [row] = await k()('events').insert({ ...eventColumns(b), created_at: t, updated_at: t }).returning('id');
    res.status(201).json(eventView(await getEvent(row.id ?? row)));
  } catch (e) {
    if (isUnique(e)) throw new AppError('SLUG_TAKEN');
    throw e;
  }
});

// The on-air event (what OBS, the bridge and the "current" links follow).
const onAirView = async () => {
  const knex = k();
  const { event, chosen } = await onAirEvent(knex);
  return { chosenId: await chosenOnAirId(knex), event: event ? { id: event.id, slug: event.slug, name: event.name } : null, chosen };
};
router.get('/settings/on-air', admin, async (_req, res) => res.json(await onAirView()));
router.put('/settings/on-air', admin, async (req, res) => {
  const { eventId } = S.OnAir.parse(req.body);
  await setOnAir(k(), eventId);
  const view = await onAirView();
  sendOnAirChanged(view.event);
  res.json(view);
});

// Backup copy to the home server: status, and a "copy now" button.
router.get('/backup-copy', admin, (_req, res) => res.json(mirrorStatus()));
router.post('/backup-copy/run', admin, async (_req, res) => res.json(await runMirror()));

router.get('/events/:id', staffOrAdmin, async (req, res) => {
  const id = eventParam(req);
  const e = await getEvent(id);
  const [teams, criteria, staff] = await Promise.all([
    k()('teams').where({ event_id: id }).orderBy(['sort_order', 'id']),
    k()('criteria').where({ event_id: id }).orderBy(['sort_order', 'id']),
    k()('staff').where({ event_id: id }).orderBy('id'),
  ]);
  const online = presenceFor(id);
  res.json({
    ...eventView(e),
    teams: teams.map(teamView),
    criteria: criteria.map(criterionView),
    staff: staff.map((s) => staffView(s, online.has(s.id))),
  });
});

router.put('/events/:id', admin, async (req, res) => {
  const id = eventParam(req);
  await getEvent(id);
  const b = S.EventUpdate.parse(req.body);
  try {
    await k()('events').where({ id }).update({ ...eventColumns(b), updated_at: now() });
  } catch (e) {
    if (isUnique(e)) throw new AppError('SLUG_TAKEN');
    throw e;
  }
  await sendEventState(id);
  res.json(eventView(await getEvent(id)));
});

// The operator may switch the overlay layout (full / bar / hidden) during the show.
router.put('/events/:id/overlay', staffOrAdmin, async (req, res) => {
  const id = eventParam(req);
  const { overlayLayout } = S.EventUpdate.pick({ overlayLayout: true }).parse(req.body);
  await k()('events').where({ id }).update({ overlay_layout: overlayLayout, updated_at: now() });
  await sendEventState(id);
  res.status(204).end();
});

// What the full-screen overlay shows: auto (end-of-match sequence) / match / leaderboard.
router.put('/events/:id/full-view', staffOrAdmin, async (req, res) => {
  const id = eventParam(req);
  const { fullView } = S.EventUpdate.pick({ fullView: true }).required().parse(req.body);
  await k()('events').where({ id }).update({ full_view: fullView, updated_at: now() });
  await sendEventState(id);
  res.status(204).end();
});

router.post('/events/:id/archive', admin, async (req, res) => {
  const id = eventParam(req);
  await k()('events').where({ id }).update({ archived_at: now(), updated_at: now() });
  res.status(204).end();
});

// ---- finals bracket (knockout)
const bracketParam = async (req) => {
  const b = await k()('brackets').where({ id: Number(req.params.bracketId), event_id: eventParam(req) }).first();
  if (!b) throw new AppError('NOT_FOUND');
  return b;
};
const bracketStarted = async (trx, id) =>
  !!(await trx('matches').where({ bracket_id: id }).whereNotIn('status', ['scheduled', 'cancelled']).first());

router.get('/events/:id/brackets/latest', staffOrAdmin, async (req, res) => {
  const id = eventParam(req);
  res.json({ bracket: await bracket.bracketView(k(), await bracket.latestBracket(k(), id)) });
});

router.post('/events/:id/brackets', admin, async (req, res) => {
  const id = eventParam(req);
  const b = S.Bracket.parse(req.body);
  const size = bracket.checkSeeds(b.teamIds);
  await checkTeams(id, b.teamIds);
  const created = await bracket.lockedBracket(k(), id, async (trx) => {
    const t = now();
    const [row] = await trx('brackets').insert({
      event_id: id, name: b.name ?? null, size, third_place: b.thirdPlace, seeds: JSON.stringify(b.teamIds), created_at: t, updated_at: t,
    }).returning('id');
    const bid = row.id ?? row;
    await bracket.sync(trx, bid);
    return trx('brackets').where({ id: bid }).first();
  });
  sendBracket(id);
  res.status(201).json({ bracket: await bracket.bracketView(k(), created) });
});

// Change seeding / 3rd-place option: only before any finals fight has started.
router.put('/events/:id/brackets/:bracketId', admin, async (req, res) => {
  const id = eventParam(req);
  const cur = await bracketParam(req);
  const b = S.Bracket.parse(req.body);
  const size = bracket.checkSeeds(b.teamIds);
  await checkTeams(id, b.teamIds);
  await bracket.lockedBracket(k(), id, async (trx) => {
    if (await bracketStarted(trx, cur.id)) throw new AppError('BRACKET_STARTED');
    await trx('brackets').where({ id: cur.id }).update({ name: b.name ?? null, size, third_place: b.thirdPlace, seeds: JSON.stringify(b.teamIds), updated_at: now() });
    await bracket.sync(trx, cur.id);
  });
  sendBracket(id);
  res.json({ bracket: await bracket.bracketView(k(), await k()('brackets').where({ id: cur.id }).first()) });
});

// Remove a bracket that hasn't started: its scheduled fights are withdrawn.
router.delete('/events/:id/brackets/:bracketId', admin, async (req, res) => {
  const id = eventParam(req);
  const cur = await bracketParam(req);
  await bracket.lockedBracket(k(), id, async (trx) => {
    if (await bracketStarted(trx, cur.id)) throw new AppError('BRACKET_STARTED');
    await trx('matches').where({ bracket_id: cur.id, status: 'scheduled' }).update({ status: 'cancelled', updated_at: now() });
    await trx('matches').where({ bracket_id: cur.id }).update({ bracket_id: null });
    await trx('brackets').where({ id: cur.id }).del();
  });
  sendBracket(id);
  res.status(204).end();
});

// ---- daily leaderboard
router.get('/events/:id/leaderboard', staffOrAdmin, async (req, res) => {
  const id = eventParam(req);
  await getEvent(id);
  res.json(await leaderboard(k(), id, req.query.day ? Number(req.query.day) : null));
});

// Closes today's leaderboard (saved as it is) and starts a new day from zero.
router.post('/events/:id/leaderboard/reset', admin, async (req, res) => {
  const id = eventParam(req);
  const b = S.LeaderboardReset.parse(req.body ?? {});
  const out = await resetDay(id, b.dayId ?? null, b.label ?? null);
  await sendLeaderboardChanged(id);
  res.json({ ...out, ...(await leaderboard(k(), id)) });
});

// Manual points (no fight): list today's entries, add one, undo one. They add to fight points.
router.get('/events/:id/leaderboard/adjustments', adminOrOperator, async (req, res) => {
  const id = eventParam(req);
  await getEvent(id);
  res.json(await adjustments(k(), id, req.query.day ? Number(req.query.day) : null));
});

router.post('/events/:id/leaderboard/adjustments', adminOrOperator, async (req, res) => {
  const id = eventParam(req);
  const b = S.ScoreAdjustment.parse(req.body ?? {});
  const created = await addAdjustment(id, b, req.actor.name);
  if (created) await sendLeaderboardChanged(id);
  res.status(created ? 201 : 200).json({ adjustment: created, ...(await leaderboard(k(), id)) });
});

router.delete('/events/:id/leaderboard/adjustments/:adjId', adminOrOperator, async (req, res) => {
  const id = eventParam(req);
  await deleteAdjustment(id, Number(req.params.adjId));
  await sendLeaderboardChanged(id);
  res.status(204).end();
});

// Rename a saved day (e.g. "Day 1 - qualifiers").
router.put('/events/:id/leaderboard/days/:dayId', admin, async (req, res) => {
  const id = eventParam(req);
  const b = S.LeaderboardReset.pick({ label: true }).parse(req.body ?? {});
  const n = await k()('leaderboard_days').where({ id: Number(req.params.dayId), event_id: id }).update({ label: b.label ?? null, updated_at: now() });
  if (!n) throw new AppError('NOT_FOUND');
  await sendLeaderboardChanged(id);
  res.status(204).end();
});

// ---- teams
router.get('/events/:id/teams', admin, async (req, res) => {
  const id = eventParam(req);
  res.json((await k()('teams').where({ event_id: id }).orderBy(['sort_order', 'id'])).map(teamView));
});

router.post('/events/:id/teams', admin, async (req, res) => {
  const id = eventParam(req);
  await getEvent(id);
  const b = S.TeamInput.parse(req.body);
  const t = now();
  try {
    const [row] = await k()('teams').insert({ event_id: id, name: b.name, short_name: b.shortName, color: b.color, logo_path: b.logoPath ?? null, sort_order: b.sortOrder, created_at: t, updated_at: t }).returning('id');
    await sendEventState(id);
    res.status(201).json(teamView(await k()('teams').where({ id: row.id ?? row }).first()));
  } catch (e) {
    if (isUnique(e)) throw new AppError('NAME_TAKEN');
    throw e;
  }
});

// CSV import. dryRun: true returns the plan only (the preview); false applies it.
router.post('/events/:id/teams/import', admin, async (req, res) => {
  const id = eventParam(req);
  await getEvent(id);
  const b = S.TeamImport.parse(req.body);
  const opts = { includeInactive: b.includeInactive };
  const plan = b.dryRun ? await planImport(k(), id, b.rows, opts) : await applyImport(id, b.rows, opts);
  if (!b.dryRun) await sendEventState(id);
  res.json({ dryRun: b.dryRun, summary: summarize(plan), rows: plan });
});

router.put('/events/:id/teams/:teamId', admin, async (req, res) => {
  const id = eventParam(req);
  const b = S.TeamInput.parse(req.body);
  try {
    const n = await k()('teams').where({ id: Number(req.params.teamId), event_id: id }).update({ name: b.name, short_name: b.shortName, color: b.color, logo_path: b.logoPath ?? null, sort_order: b.sortOrder, updated_at: now() });
    if (!n) throw new AppError('NOT_FOUND');
  } catch (e) {
    if (isUnique(e)) throw new AppError('NAME_TAKEN');
    throw e;
  }
  await sendEventState(id);
  // Matches showing this team must redraw with the new name/logo.
  const live = await k()('events').where({ id }).first();
  if (live.on_screen_match_id) await broadcastMatchById(live.on_screen_match_id);
  res.json(teamView(await k()('teams').where({ id: Number(req.params.teamId) }).first()));
});

router.delete('/events/:id/teams/:teamId', admin, async (req, res) => {
  const id = eventParam(req);
  const teamId = Number(req.params.teamId);
  const used = await k()('matches').where((q) => q.where({ team_a_id: teamId }).orWhere({ team_b_id: teamId })).first();
  if (used) throw new AppError('IN_USE');
  await k()('score_adjustments').where({ team_id: teamId, event_id: id }).del();
  await k()('teams').where({ id: teamId, event_id: id }).del();
  await sendEventState(id);
  res.status(204).end();
});

// ---- criteria
router.get('/events/:id/criteria', admin, async (req, res) => {
  const id = eventParam(req);
  res.json((await k()('criteria').where({ event_id: id }).orderBy(['sort_order', 'id'])).map(criterionView));
});

router.post('/events/:id/criteria', admin, async (req, res) => {
  const id = eventParam(req);
  await getEvent(id);
  const b = S.CriterionInput.parse(req.body);
  const t = now();
  try {
    const [row] = await k()('criteria').insert({ event_id: id, name: b.name, min_points: b.minPoints, max_points: b.maxPoints, sort_order: b.sortOrder, quick_adds: JSON.stringify(b.quickAdds ?? []), created_at: t, updated_at: t }).returning('id');
    await sendEventState(id);
    res.status(201).json(criterionView(await k()('criteria').where({ id: row.id ?? row }).first()));
  } catch (e) {
    if (isUnique(e)) throw new AppError('NAME_TAKEN');
    throw e;
  }
});

router.put('/events/:id/criteria/:criterionId', admin, async (req, res) => {
  const id = eventParam(req);
  const b = S.CriterionInput.parse(req.body);
  try {
    const n = await k()('criteria').where({ id: Number(req.params.criterionId), event_id: id }).update({ name: b.name, min_points: b.minPoints, max_points: b.maxPoints, sort_order: b.sortOrder, ...(b.quickAdds ? { quick_adds: JSON.stringify(b.quickAdds) } : {}), updated_at: now() });
    if (!n) throw new AppError('NOT_FOUND');
  } catch (e) {
    if (isUnique(e)) throw new AppError('NAME_TAKEN');
    throw e;
  }
  await sendEventState(id);
  res.json(criterionView(await k()('criteria').where({ id: Number(req.params.criterionId) }).first()));
});

router.delete('/events/:id/criteria/:criterionId', admin, async (req, res) => {
  const id = eventParam(req);
  const cid = Number(req.params.criterionId);
  const used = await k()('score_cells').where({ criterion_id: cid }).first();
  if (used) throw new AppError('IN_USE');
  await k()('criteria').where({ id: cid, event_id: id }).del();
  await sendEventState(id);
  res.status(204).end();
});

// ---- staff (referees and operators)
router.get('/events/:id/staff', admin, async (req, res) => {
  const id = eventParam(req);
  const online = presenceFor(id);
  res.json((await k()('staff').where({ event_id: id }).orderBy('id')).map((s) => staffView(s, online.has(s.id))));
});

router.post('/events/:id/staff', admin, async (req, res) => {
  const id = eventParam(req);
  await getEvent(id);
  const b = S.StaffInput.parse(req.body);
  const secret = newSecret();
  const t = now();
  const [row] = await k()('staff').insert({ event_id: id, name: b.name, role: b.role, is_head: b.isHead, can_run: b.role === 'referee' && b.canRun, locale: b.locale, token_hash: hashSecret(secret), created_at: t, updated_at: t }).returning('id');
  const s = await k()('staff').where({ id: row.id ?? row }).first();
  res.status(201).json({ ...staffView(s), link: staffLink(s.role, secret) });
});

router.put('/events/:id/staff/:staffId', admin, async (req, res) => {
  const id = eventParam(req);
  const b = S.StaffUpdate.parse(req.body);
  const row = { updated_at: now() };
  if (b.name !== undefined) row.name = b.name;
  if (b.isHead !== undefined) row.is_head = b.isHead;
  if (b.canRun !== undefined) row.can_run = b.canRun;
  if (b.isActive !== undefined) row.is_active = b.isActive;
  if (b.locale !== undefined) row.locale = b.locale;
  const n = await k()('staff').where({ id: Number(req.params.staffId), event_id: id }).update(row);
  if (!n) throw new AppError('NOT_FOUND');
  if (b.isActive === false) {
    const { disconnectStaff } = await import('../../realtime/presence.js');
    disconnectStaff(Number(req.params.staffId));
  }
  res.json(staffView(await k()('staff').where({ id: Number(req.params.staffId) }).first()));
});

router.post('/events/:id/staff/:staffId/new-link', admin, async (req, res) => {
  const id = eventParam(req);
  const secret = newSecret();
  const n = await k()('staff').where({ id: Number(req.params.staffId), event_id: id }).update({ token_hash: hashSecret(secret), updated_at: now() });
  if (!n) throw new AppError('NOT_FOUND');
  const s = await k()('staff').where({ id: Number(req.params.staffId) }).first();
  const { disconnectStaff } = await import('../../realtime/presence.js');
  disconnectStaff(s.id);
  res.json({ link: staffLink(s.role, secret) });
});

// ---- matches
router.get('/events/:id/matches', staffOrAdmin, async (req, res) => {
  const id = eventParam(req);
  res.json((await k()('matches').where({ event_id: id }).orderBy(['order_no', 'id'])).map(matchRow));
});

async function checkTeams(eventId, ids, db = k()) {
  const found = await db('teams').where({ event_id: eventId }).whereIn('id', ids).count({ n: '*' }).first();
  if (Number(found.n) !== new Set(ids).size) throw new AppError('VALIDATION', { fields: 'teamId' });
}

router.post('/events/:id/matches', staffOrAdmin, async (req, res) => {
  const id = eventParam(req);
  const e = await getEvent(id);
  const b = S.MatchCreate.parse(req.body);
  await checkTeams(id, [b.teamAId, b.teamBId]);
  const t = now();
  const created = await k().transaction(async (trx) => {
    const last = await trx('matches').where({ event_id: id }).max({ n: 'order_no' }).first();
    const len = b.timerLengthMs ?? e.timer_default_ms;
    const [row] = await trx('matches').insert({
      event_id: id, order_no: b.orderNo ?? (Number(last?.n ?? 0) + 1), round_label: b.roundLabel ?? null,
      team_a_id: b.teamAId, team_b_id: b.teamBId, status: 'scheduled',
      scorer_mode: b.scorerMode ?? e.scorer_mode, combine_method: b.combineMethod ?? e.combine_method,
      head_referee_id: b.headRefereeId ?? null, timer_length_ms: len, timer_remaining_ms: len,
      version: 0, created_at: t, updated_at: t,
    }).returning('id');
    return trx('matches').where({ id: row.id ?? row }).first();
  });
  res.status(201).json(matchRow(created));
});

router.put('/events/:id/matches/:matchId', staffOrAdmin, async (req, res) => {
  const id = eventParam(req);
  const b = S.MatchUpdate.parse(req.body);
  const mid = Number(req.params.matchId);
  const updated = await k().transaction(async (trx) => {
    await trx('matches').where({ id: mid, event_id: id }).increment('version', 1); // lock
    const m = await trx('matches').where({ id: mid, event_id: id }).first();
    if (!m) throw new AppError('MATCH_NOT_FOUND');
    if (m.status !== 'scheduled') throw new AppError('INVALID_TRANSITION');
    const teamA = b.teamAId ?? m.team_a_id;
    const teamB = b.teamBId ?? m.team_b_id;
    if (teamA === teamB) throw new AppError('VALIDATION', { fields: 'teamBId' });
    await checkTeams(id, [teamA, teamB], trx);
    const row = { team_a_id: teamA, team_b_id: teamB, updated_at: now() };
    if (b.roundLabel !== undefined) row.round_label = b.roundLabel;
    if (b.orderNo !== undefined) row.order_no = b.orderNo;
    if (b.scorerMode !== undefined) row.scorer_mode = b.scorerMode;
    if (b.combineMethod !== undefined) row.combine_method = b.combineMethod;
    if (b.headRefereeId !== undefined) row.head_referee_id = b.headRefereeId;
    if (b.timerLengthMs !== undefined) {
      row.timer_length_ms = b.timerLengthMs;
      row.timer_remaining_ms = b.timerLengthMs;
    }
    // Scores from an earlier show (before hide) no longer fit if teams or mode changed.
    if (teamA !== m.team_a_id || teamB !== m.team_b_id || (b.scorerMode && b.scorerMode !== m.scorer_mode)) {
      const scored = await trx('score_cells').where({ match_id: mid, touched: true }).first();
      if (scored) throw new AppError('IN_USE');
      await trx('score_cells').where({ match_id: mid }).del();
    }
    await trx('matches').where({ id: mid }).update(row);
    return trx('matches').where({ id: mid }).first();
  });
  res.json(matchRow(updated));
});

router.get('/matches/:matchId', requireRole('admin', 'operator', 'referee'), async (req, res) => {
  const state = await loadMatchState(k(), Number(req.params.matchId));
  if (!state) throw new AppError('MATCH_NOT_FOUND');
  if (req.actor.role !== 'admin' && req.actor.eventId !== state.eventId) throw new AppError('FORBIDDEN');
  res.json(state);
});

router.get('/matches/:matchId/history', staffOrAdmin, async (req, res) => {
  const mid = Number(req.params.matchId);
  const m = await k()('matches').where({ id: mid }).first();
  if (!m) throw new AppError('MATCH_NOT_FOUND');
  if (req.actor.role !== 'admin' && req.actor.eventId !== m.event_id) throw new AppError('FORBIDDEN');
  const rows = await k()('score_events').where({ match_id: mid }).orderBy('id', 'desc').limit(500);
  const staff = await k()('staff').where({ event_id: m.event_id }).select('id', 'name');
  const names = Object.fromEntries(staff.map((s) => [s.id, s.name]));
  const reversed = new Set(rows.map((r) => r.reverses_event_id).filter(Boolean));
  res.json(rows.map((r) => ({
    id: r.id, kind: r.kind, actorRole: r.actor_role, actorId: r.actor_id,
    actorName: r.actor_role === 'admin' ? 'admin' : r.actor_role === 'system' ? 'system' : names[r.actor_id] ?? null,
    payload: json(r.payload), reversesEventId: r.reverses_event_id, reversed: reversed.has(r.id),
    matchVersion: r.match_version, createdAt: Number(r.created_at),
  })));
});

// ---- results export (Excel-friendly UTF-8 with BOM)
router.get('/events/:id/results.csv', admin, async (req, res) => {
  const id = eventParam(req);
  const teams = Object.fromEntries((await k()('teams').where({ event_id: id })).map((t) => [t.id, t.name]));
  const matches = await k()('matches').where({ event_id: id }).orderBy(['order_no', 'id']);
  const lines = [['match', 'round', 'team_a', 'team_b', 'total_a', 'total_b', 'status', 'winner', 'method']];
  for (const m of matches) {
    const s = await loadMatchState(k(), m.id);
    lines.push([m.order_no, m.round_label ?? '', teams[m.team_a_id], teams[m.team_b_id], s.totals[0].total ?? '', s.totals[1].total ?? '', m.status, teams[m.winner_team_id] ?? '', m.win_method ?? '']);
  }
  const csv = lines.map((l) => l.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(',')).join('\r\n');
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="results-${id}.csv"`);
  res.send('﻿' + csv);
});

// ---- spin-wheel draw (admin, operator and referees who run fights)
router.get('/events/:id/draw', staffOrAdmin, async (req, res) => {
  res.json(await draw.drawView(eventParam(req)));
});

router.put('/events/:id/draw', staffOrAdmin, async (req, res) => {
  const id = eventParam(req);
  const { teamIds } = S.DrawPool.parse(req.body);
  const view = await draw.setPool(id, teamIds);
  sendDraw(view);
  res.json(view);
});

router.post('/events/:id/draw/spin', staffOrAdmin, async (req, res) => {
  const view = await draw.spin(eventParam(req));
  sendDraw(view);
  res.json(view);
});

router.post('/events/:id/draw/undo', staffOrAdmin, async (req, res) => {
  const view = await draw.undo(eventParam(req));
  sendDraw(view);
  res.json(view);
});

router.post('/events/:id/draw/matches', staffOrAdmin, async (req, res) => {
  const id = eventParam(req);
  const { roundLabel } = S.DrawSave.parse(req.body ?? {});
  const { created, view } = await draw.saveAsMatches(id, roundLabel);
  sendDraw(view);
  await sendEventState(id);
  res.status(201).json({ created, draw: view });
});

export default router;
