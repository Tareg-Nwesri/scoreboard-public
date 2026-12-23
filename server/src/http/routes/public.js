import { Router } from 'express';
import { getKnex } from '../../db/knex.js';
import { AppError } from '../errors.js';
import { eventView, loadMatchState, toPublicState, teamView } from '../../services/matchState.js';
import { matchTotals, cardsOf } from '../../services/totals.js';
import { leaderboard } from '../../services/leaderboard.js';
import { drawView } from '../../services/draw.js';
import { eventBySlug, onAirEvent } from '../../services/onAir.js';
import { bracketView, latestBracket } from '../../services/bracket.js';

const router = Router();
const started = Date.now();

export async function livePayload(slug) {
  const knex = getKnex();
  const e = await eventBySlug(knex, slug);
  const onScreen = e.on_screen_match_id ? toPublicState(await loadMatchState(knex, e.on_screen_match_id)) : null;
  const teams = Object.fromEntries((await knex('teams').where({ event_id: e.id })).map((t) => [t.id, teamView(t)]));
  const matches = await knex('matches').where({ event_id: e.id }).whereNot({ status: 'cancelled' }).orderBy(['order_no', 'id']);
  const upcoming = matches
    .filter((m) => m.status === 'scheduled')
    .slice(0, 8)
    .map((m) => ({ matchId: m.id, orderNo: m.order_no, round: m.round_label, teamA: teams[m.team_a_id], teamB: teams[m.team_b_id] }));
  const finished = matches.filter((m) => m.status === 'finished').slice(-20).reverse();
  const results = [];
  for (const m of finished) {
    const cells = await knex('score_cells').where({ match_id: m.id });
    const totals = matchTotals(m, cells, cardsOf(cells));
    results.push({
      matchId: m.id, orderNo: m.order_no, round: m.round_label,
      teamA: { ...teams[m.team_a_id], total: totals[0].total }, teamB: { ...teams[m.team_b_id], total: totals[1].total },
      winnerTeamId: m.winner_team_id, winMethod: m.win_method,
    });
  }
  const ev = eventView(e);
  return {
    event: { id: ev.id, name: ev.name, slug: ev.slug, logoUrl: ev.logoUrl, language: ev.language, digits: ev.digits, theme: ev.theme, overlayLayout: ev.overlayLayout, fullView: ev.fullView, showViewerCount: ev.showViewerCount },
    onScreen,
    upcoming,
    results,
    serverNow: Date.now(),
  };
}

// Which event is on air (chosen in Admin > Settings). The OBS bridge polls this.
router.get('/live-current', async (_req, res) => {
  const { event, chosen } = await onAirEvent(getKnex());
  if (!event) throw new AppError('NOT_FOUND');
  res.set('Cache-Control', 'no-store');
  res.json({ id: event.id, slug: event.slug, name: event.name, chosen });
});

router.get('/live/:slug/draw', async (req, res) => {
  const e = await eventBySlug(getKnex(), req.params.slug);
  const ev = eventView(e);
  res.set('Cache-Control', 'no-store');
  res.json({ event: { id: ev.id, name: ev.name, slug: ev.slug, logoUrl: ev.logoUrl, language: ev.language, digits: ev.digits, theme: ev.theme }, draw: await drawView(e.id) });
});

// Finals bracket for OBS and the public page.
router.get('/live/:slug/bracket', async (req, res) => {
  const knex = getKnex();
  const e = await eventBySlug(knex, req.params.slug);
  const ev = eventView(e);
  res.set('Cache-Control', 'no-store');
  res.json({ event: { id: ev.id, name: ev.name, slug: ev.slug, logoUrl: ev.logoUrl, language: ev.language, digits: ev.digits, theme: ev.theme }, bracket: await bracketView(knex, await latestBracket(knex, e.id)) });
});

router.get('/live/:slug', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await livePayload(req.params.slug));
});

// Daily leaderboard for public pages and OBS. ?day=<id> shows a saved day.
export async function boardPayload(slug, dayId = null) {
  const knex = getKnex();
  const e = await eventBySlug(knex, slug);
  const ev = eventView(e);
  return {
    event: { id: ev.id, name: ev.name, slug: ev.slug, logoUrl: ev.logoUrl, language: ev.language, digits: ev.digits, theme: ev.theme },
    ...(await leaderboard(knex, e.id, dayId)),
  };
}

router.get('/leaderboard/:slug', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const dayId = req.query.day ? Number(req.query.day) : null;
  if (dayId != null && !Number.isInteger(dayId)) throw new AppError('NOT_FOUND');
  res.json(await boardPayload(req.params.slug, dayId));
});

router.get('/health', async (_req, res) => {
  let db = true;
  try {
    await getKnex().raw('select 1');
  } catch {
    db = false;
  }
  res.status(db ? 200 : 503).json({ ok: db, db, uptimeS: Math.round((Date.now() - started) / 1000) });
});

export default router;
